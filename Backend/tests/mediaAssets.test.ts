import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import fs from 'fs';
import path from 'path';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { config } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { MediaAsset } from '../src/models/MediaAsset.js';

const app = createApp();

// Valid 1x1 transparent PNG (68 bytes)
const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64'
);

describe('TripzoBox Persistent Media Storage & Image Serving Tests', () => {
  let userToken = '';
  let adminToken = '';
  const createdUserIds: string[] = [];
  const createdFilenames: string[] = [];

  beforeAll(async () => {
    await connectDB();

    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const regularUser = await User.create({
      id: `user_media_${suffix}`,
      name: 'Media Tester',
      username: `mediatest_${suffix}`,
      email: `media_${suffix}@example.com`,
      password: 'Password123!',
      role: 'user',
      city: 'Kochi',
      languages: ['English'],
      bio: 'Testing image persistence',
    });
    createdUserIds.push(regularUser.id);

    const userLogin = await request(app).post('/api/v1/auth/login').send({
      emailOrPhone: regularUser.email,
      password: 'Password123!',
    });
    userToken = userLogin.body.data.token;

    const adminUser = await User.create({
      id: `admin_media_${suffix}`,
      name: 'Media Admin',
      username: `mediaadmin_${suffix}`,
      email: `mediaadmin_${suffix}@tripzobox.com`,
      password: 'AdminPassword123!',
      role: 'superadmin',
      city: 'Bengaluru',
      languages: ['English'],
      bio: 'Admin media verifier',
    });
    createdUserIds.push(adminUser.id);

    const adminLogin = await request(app).post('/api/v1/admin/auth/login').send({
      email: adminUser.email,
      password: 'AdminPassword123!',
    });
    adminToken = adminLogin.body.data.token;
  });

  afterAll(async () => {
    for (const filename of createdFilenames) {
      await MediaAsset.deleteOne({ filename });
      const diskPath = path.join(config.uploadDir, filename);
      if (fs.existsSync(diskPath)) {
        await fs.promises.unlink(diskPath).catch(() => undefined);
      }
    }
    if (createdUserIds.length > 0) {
      await User.deleteMany({ id: { $in: createdUserIds } });
    }
    await disconnectDB();
  });

  it('persists uploaded images in MongoDB MediaAsset and serves them even after local disk wipe', async () => {
    const uploadRes = await request(app)
      .post('/api/v1/upload')
      .set('Authorization', `Bearer ${userToken}`)
      .set('x-forwarded-proto', 'https')
      .set('x-forwarded-host', 'tripzobox.com')
      .attach('file', SAMPLE_PNG, { filename: 'trip-photo.png', contentType: 'image/png' });

    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.success).toBe(true);
    const filename = uploadRes.body.data.filename as string;
    expect(filename).toMatch(/\.png$/);
    createdFilenames.push(filename);

    expect(uploadRes.body.data.url).toBe(`https://tripzobox.com/uploads/${filename}`);

    const savedAsset = await MediaAsset.findOne({ filename }).lean();
    expect(savedAsset).toBeTruthy();
    expect(savedAsset?.source).toBe('upload');
    expect(savedAsset?.mimetype).toBe('image/png');

    // Simulate ephemeral disk loss (as happens on Render restart/redeploy)
    const diskPath = path.join(config.uploadDir, filename);
    if (fs.existsSync(diskPath)) {
      await fs.promises.unlink(diskPath);
    }
    expect(fs.existsSync(diskPath)).toBe(false);

    // Asset must still be served reliably from MongoDB fallback
    const getRes = await request(app).get(`/uploads/${filename}`);
    expect(getRes.status).toBe(200);
    expect(getRes.headers['content-type']).toMatch(/^image\/png/);
    expect(getRes.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(getRes.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(Buffer.from(getRes.body), SAMPLE_PNG)).toBe(0);
  });

  it('isolates Travel Vault uploads from Admin Media listing', async () => {
    const vaultRes = await request(app)
      .post('/api/v1/upload?scope=vault')
      .set('Authorization', `Bearer ${userToken}`)
      .attach('file', SAMPLE_PNG, { filename: 'passport-scan.png', contentType: 'image/png' });

    expect(vaultRes.status).toBe(201);
    const vaultFilename = vaultRes.body.data.filename as string;
    createdFilenames.push(vaultFilename);

    const vaultAsset = await MediaAsset.findOne({ filename: vaultFilename }).lean();
    expect(vaultAsset?.source).toBe('vault');

    // Public admin upload/media should appear in /admin/media, while vault files must stay private
    const mediaListRes = await request(app)
      .get('/api/v1/admin/media')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(mediaListRes.status).toBe(200);
    const returnedNames = (mediaListRes.body.data?.files || []).map((item: any) => item.filename);
    expect(returnedNames).not.toContain(vaultFilename);
  });

  it('returns 404 JSON instead of HTML for unknown /uploads paths and removes asset on admin delete', async () => {
    const missingRes = await request(app).get('/uploads/definitely-missing-asset-999.jpg');
    expect(missingRes.status).toBe(404);
    expect(missingRes.headers['content-type']).toMatch(/application\/json/);
    expect(missingRes.body.success).toBe(false);

    const adminUploadRes = await request(app)
      .post('/api/v1/admin/media')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', SAMPLE_PNG, { filename: 'cms-banner.png', contentType: 'image/png' });

    expect(adminUploadRes.status).toBe(201);
    const adminFilename = adminUploadRes.body.data.filename as string;
    createdFilenames.push(adminFilename);

    const adminListBefore = await request(app)
      .get('/api/v1/admin/media')
      .set('Authorization', `Bearer ${adminToken}`);
    expect((adminListBefore.body.data?.files || []).some((m: any) => m.filename === adminFilename)).toBe(true);

    const deleteRes = await request(app)
      .delete(`/api/v1/admin/media/${adminFilename}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteRes.status).toBe(200);

    const deletedAsset = await MediaAsset.findOne({ filename: adminFilename });
    expect(deletedAsset).toBeNull();

    const afterDeleteRes = await request(app).get(`/uploads/${adminFilename}`);
    expect(afterDeleteRes.status).toBe(404);
  });
});
