import crypto from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { VaultDocument } from '../src/models/VaultDocument.js';
import { VaultSettings, EmergencyContact } from '../src/models/VaultSettings.js';
import { signToken } from '../src/utils/token.js';

describe('Travel Vault Emergency Dashboard & Document Date API', () => {
  let app: any;
  const createdUserIds: string[] = [];

  const uid = () => `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  const createTestUser = async () => {
    const tag = uid();
    const user = new User({
      id: `user_vault_em_${tag}`,
      name: `Emergency Tester ${tag}`,
      username: `emtest_${tag}`,
      email: `emtest_${tag}@example.com`,
      password: 'Password!123',
      emailVerified: true,
    });
    await user.save();
    createdUserIds.push(user.id);
    const token = signToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      tokenVersion: user.tokenVersion ?? 0,
    });
    return { user, token };
  };

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    await connectDB();
    app = createApp();
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await VaultDocument.deleteMany({ userId: { $in: createdUserIds } });
      await VaultSettings.deleteMany({ userId: { $in: createdUserIds } });
      await EmergencyContact.deleteMany({ userId: { $in: createdUserIds } });
      await User.deleteMany({ id: { $in: createdUserIds } });
    }
    await disconnectDB();
  });

  it('starts with empty emergency defaults, updates with all docs/numbers cleanly, rejects invalid contacts, and clears cleanly', async () => {
    const { token } = await createTestUser();

    const initialRes = await request(app)
      .get('/api/v1/vault/settings')
      .set('Authorization', `Bearer ${token}`);

    expect(initialRes.status).toBe(200);
    expect(initialRes.body.data.emergencyConfig).toMatchObject({
      includedDocTypes: [],
      primaryContact: '',
      secondaryContact: '',
    });
    expect(typeof initialRes.body.data.emergencyConfig.updatedAt).toBe('string');

    // Reject obviously invalid contact string
    const badRes = await request(app)
      .put('/api/v1/vault/emergency-config')
      .set('Authorization', `Bearer ${token}`)
      .send({
        includedDocTypes: ['ID Card'],
        primaryContact: 'not-a-phone',
      });
    expect(badRes.status).toBe(400);

    // Save mobile number with country code + Select All docs
    const allDocs = ['ID Card', 'Passport', 'Flight Tickets', 'Hotel Bookings', 'Travel Insurance'];
    const saveRes = await request(app)
      .put('/api/v1/vault/emergency-config')
      .set('Authorization', `Bearer ${token}`)
      .send({
        includedDocTypes: allDocs,
        primaryContact: '+91 94884 63850',
        secondaryContact: '',
      });

    expect(saveRes.status).toBe(200);
    expect(saveRes.body.data).toMatchObject({
      includedDocTypes: allDocs,
      primaryContact: '+91 94884 63850',
      secondaryContact: '',
    });
    expect(typeof saveRes.body.data.updatedAt).toBe('string');

    const editRes = await request(app)
      .put('/api/v1/vault/emergency-config')
      .set('Authorization', `Bearer ${token}`)
      .send({
        includedDocTypes: ['ID Card', 'Passport'],
        primaryContact: '9876501234',
        secondaryContact: '9123456789',
      });

    expect(editRes.status).toBe(200);
    expect(editRes.body.data).toMatchObject({
      includedDocTypes: ['ID Card', 'Passport'],
      primaryContact: '9876501234',
      secondaryContact: '9123456789',
    });

    const partialClearRes = await request(app)
      .put('/api/v1/vault/emergency-config')
      .set('Authorization', `Bearer ${token}`)
      .send({ secondaryContact: '' });

    expect(partialClearRes.status).toBe(200);
    expect(partialClearRes.body.data).toMatchObject({
      includedDocTypes: ['ID Card', 'Passport'],
      primaryContact: '9876501234',
      secondaryContact: '',
    });

    const deleteAllRes = await request(app)
      .delete('/api/v1/vault/emergency-config')
      .set('Authorization', `Bearer ${token}`);

    expect(deleteAllRes.status).toBe(200);
    expect(deleteAllRes.body.data).toMatchObject({
      includedDocTypes: [],
      primaryContact: '',
      secondaryContact: '',
    });

    const afterDeleteRes = await request(app)
      .get('/api/v1/vault/settings')
      .set('Authorization', `Bearer ${token}`);

    expect(afterDeleteRes.status).toBe(200);
    expect(afterDeleteRes.body.data.emergencyConfig).toMatchObject({
      includedDocTypes: [],
      primaryContact: '',
      secondaryContact: '',
    });
  });

  it('persists Vault document YYYY-MM-DD expiry dates without timezone shift and rejects invalid calendar dates', async () => {
    const { token } = await createTestUser();

    const invalidDateRes = await request(app)
      .post('/api/v1/vault/documents')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'Passport',
        name: 'My Passport',
        referenceNumber: 'P123456',
        validTill: '2026-02-30',
        visibility: 'private',
      });
    expect(invalidDateRes.status).toBe(400);

    const validFutureRes = await request(app)
      .post('/api/v1/vault/documents')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'Passport',
        name: 'Indian Passport',
        referenceNumber: 'Z1234567',
        validTill: '2030-05-17',
        visibility: 'private',
      });
    expect(validFutureRes.status).toBe(201);
    expect(validFutureRes.body.data.validTill).toBe('2030-05-17');

    // Past date & Lifetime support
    const updatePastRes = await request(app)
      .put(`/api/v1/vault/documents/${validFutureRes.body.data.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ validTill: '2020-01-01' });
    expect(updatePastRes.status).toBe(200);
    expect(updatePastRes.body.data.validTill).toBe('2020-01-01');

    const legacyTextNormalizeRes = await request(app)
      .put(`/api/v1/vault/documents/${validFutureRes.body.data.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ validTill: '17 May 2030' });
    expect(legacyTextNormalizeRes.status).toBe(200);
    expect(legacyTextNormalizeRes.body.data.validTill).toBe('2030-05-17');
  });

  it('supports creating, updating, and deleting named emergency contacts', async () => {
    const { token } = await createTestUser();

    const createRes = await request(app)
      .post('/api/v1/vault/emergency-contacts')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Sister Asha',
        relation: 'Sibling',
        phone: '+91 98111 22334',
        isPrimary: true,
      });

    expect(createRes.status).toBe(201);
    const contactId = createRes.body.data.id;

    const updateRes = await request(app)
      .put(`/api/v1/vault/emergency-contacts/${contactId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Sister Asha R',
        phone: '+91 98111 99999',
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.name).toBe('Sister Asha R');
    expect(updateRes.body.data.phone).toBe('+91 98111 99999');

    const delRes = await request(app)
      .delete(`/api/v1/vault/emergency-contacts/${contactId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(delRes.status).toBe(200);

    const listRes = await request(app)
      .get('/api/v1/vault/emergency-contacts')
      .set('Authorization', `Bearer ${token}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toEqual([]);
  });

  it('rejects unsupported doc types, non-string contacts, cross-user document references, and reports 503 on disconnected health check', async () => {
    const userOne = await createTestUser();
    const userTwo = await createTestUser();

    const userTwoDoc = await VaultDocument.create({
      id: `doc_foreign_${Date.now()}`,
      userId: userTwo.user.id,
      type: 'Passport',
      name: 'User Two Passport',
      visibility: 'private',
    });

    const badTypeRes = await request(app)
      .put('/api/v1/vault/emergency-config')
      .set('Authorization', `Bearer ${userOne.token}`)
      .send({ includedDocTypes: ['Unknown Hack Category'] });
    expect(badTypeRes.status).toBe(400);

    const badPrimaryTypeRes = await request(app)
      .put('/api/v1/vault/emergency-config')
      .set('Authorization', `Bearer ${userOne.token}`)
      .send({ primaryContact: 9876543210 });
    expect(badPrimaryTypeRes.status).toBe(400);

    const foreignDocRes = await request(app)
      .put('/api/v1/vault/emergency-config')
      .set('Authorization', `Bearer ${userOne.token}`)
      .send({
        includedDocTypes: ['Passport'],
        includedDocumentIds: [userTwoDoc.id],
      });
    expect(foreignDocRes.status).toBe(403);

    const healthyV1 = await request(app).get('/api/v1/health');
    expect(healthyV1.status).toBe(200);
    expect(healthyV1.body.data.ready).toBe(true);
    expect(healthyV1.body.data.database).toBe('connected');

    await disconnectDB();
    const degradedRoot = await request(app).get('/health');
    const degradedV1 = await request(app).get('/api/v1/health');
    expect(degradedRoot.status).toBe(503);
    expect(degradedV1.status).toBe(503);
    expect(degradedV1.body.data.ready).toBe(false);
    await connectDB();
  });
});
