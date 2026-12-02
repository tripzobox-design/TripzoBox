import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Destination } from '../src/models/Destination.js';

const app = createApp();

describe('TripzoBox Destinations & Hidden Places Public Publishing Tests', () => {
  let creatorToken = '';
  let otherToken = '';
  let creatorId = '';
  let otherId = '';

  const createdUserIds: string[] = [];
  const createdDestIds: string[] = [];

  beforeAll(async () => {
    await connectDB();

    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const creator = await User.create({
      id: `dest_creator_${suffix}`,
      name: 'Hidden Spot Explorer',
      username: `spotcreator_${suffix}`,
      email: `spotcreator_${suffix}@example.com`,
      password: 'Password123!',
      role: 'user',
      city: 'Kochi',
      languages: ['English'],
      bio: 'Explorer',
    });
    const other = await User.create({
      id: `dest_other_${suffix}`,
      name: 'Other Traveller',
      username: `spotother_${suffix}`,
      email: `spotother_${suffix}@example.com`,
      password: 'Password123!',
      role: 'user',
      city: 'Bengaluru',
      languages: ['English'],
      bio: 'Other',
    });

    creatorId = creator.id;
    otherId = other.id;
    createdUserIds.push(creatorId, otherId);

    const [cLogin, oLogin] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ emailOrPhone: creator.email, password: 'Password123!' }),
      request(app).post('/api/v1/auth/login').send({ emailOrPhone: other.email, password: 'Password123!' }),
    ]);

    creatorToken = cLogin.body.data.token;
    otherToken = oLogin.body.data.token;
  });

  afterAll(async () => {
    if (createdDestIds.length > 0) {
      await Destination.deleteMany({ id: { $in: createdDestIds } });
    }
    if (createdUserIds.length > 0) {
      await User.deleteMany({ id: { $in: createdUserIds } });
    }
    await disconnectDB();
  });

  it('creates a public Hidden Spot cleanly even without explicit coverPhoto and exposes it in Explore', async () => {
    const res = await request(app)
      .post('/api/v1/destinations')
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({
        name: 'Kappil Secret Lagoon',
        state: 'Kerala',
        category: 'Hidden Spots',
        shortDescription: 'Quiet backwater cliff point away from crowds.',
        isHiddenSpot: true,
        isPublic: true,
        imageUrl: '',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.isPublic).toBe(true);
    expect(res.body.data.isHiddenSpot).toBe(true);
    createdDestIds.push(res.body.data.id);

    const publicList = await request(app).get('/api/v1/destinations?category=Hidden%20Spots');
    expect(publicList.status).toBe(200);
    expect(publicList.body.data.some((d: any) => d.id === res.body.data.id)).toBe(true);
  });

  it('keeps private spots hidden from public users until creator publishes them publicly', async () => {
    const privRes = await request(app)
      .post('/api/v1/destinations')
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({
        name: 'Draft Emerald Ridge',
        state: 'Karnataka',
        category: 'Hidden Spots',
        shortDescription: 'Unpublished viewpoint draft.',
        isPublic: false,
      });

    expect(privRes.status).toBe(201);
    const destId = privRes.body.data.id as string;
    const destSlug = privRes.body.data.slug as string;
    createdDestIds.push(destId);

    // Other user cannot see private draft
    const guestList = await request(app).get('/api/v1/destinations');
    expect(guestList.body.data.some((d: any) => d.id === destId)).toBe(false);

    const otherGet = await request(app)
      .get(`/api/v1/destinations/${destSlug}`)
      .set('Authorization', `Bearer ${otherToken}`);
    expect(otherGet.status).toBe(403);

    // Non-creator cannot make someone else's place public
    const otherPublish = await request(app)
      .patch(`/api/v1/destinations/${destId}/visibility`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ isPublic: true });
    expect(otherPublish.status).toBe(403);

    // Creator publishes the private hidden spot publicly
    const pubRes = await request(app)
      .patch(`/api/v1/destinations/${destId}/visibility`)
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({ isPublic: true });
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.isPublic).toBe(true);

    // Now visible publicly
    const afterList = await request(app).get('/api/v1/destinations');
    expect(afterList.body.data.some((d: any) => d.id === destId)).toBe(true);
  });
});
