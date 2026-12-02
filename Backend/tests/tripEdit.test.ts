import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Trip } from '../src/models/Trip.js';

const app = createApp();

describe('TripzoBox Trip Editing & Photo Management Tests', () => {
  let leaderToken = '';
  let otherToken = '';
  let leaderId = '';
  let tripId = '';

  const createdUserIds: string[] = [];
  const createdTripIds: string[] = [];

  beforeAll(async () => {
    await connectDB();

    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const leader = await User.create({
      id: `trip_leader_${suffix}`,
      name: 'Trip Leader',
      username: `tripleader_${suffix}`,
      email: `tripleader_${suffix}@example.com`,
      password: 'Password123!',
      role: 'user',
      city: 'Bengaluru',
      languages: ['English'],
      bio: 'Leader',
    });
    const other = await User.create({
      id: `trip_other_${suffix}`,
      name: 'Other User',
      username: `tripother_${suffix}`,
      email: `tripother_${suffix}@example.com`,
      password: 'Password123!',
      role: 'user',
      city: 'Kochi',
      languages: ['English'],
      bio: 'Other',
    });

    leaderId = leader.id;
    createdUserIds.push(leader.id, other.id);

    const [lLogin, oLogin] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ emailOrPhone: leader.email, password: 'Password123!' }),
      request(app).post('/api/v1/auth/login').send({ emailOrPhone: other.email, password: 'Password123!' }),
    ]);
    leaderToken = lLogin.body.data.token;
    otherToken = oLogin.body.data.token;

    const createRes = await request(app)
      .post('/api/v1/trips')
      .set('Authorization', `Bearer ${leaderToken}`)
      .send({
        name: 'Wayanad Explore',
        destination: 'Wayanad, Kerala',
        startCity: 'Bengaluru',
        startDate: '19 Dec 2026',
        endDate: '22 Dec 2026',
        durationDays: 4,
        budgetPerPerson: 7500,
        tripType: 'group',
        preferences: ['Adventure', 'Nature'],
        maxMembers: 4,
        description: 'Initial Wayanad trip.',
        coverImageUrl: 'https://tripzobox.com/uploads/old-missing.jpg',
        galleryImages: ['https://tripzobox.com/uploads/old-missing.jpg'],
      });
    expect(createRes.status).toBe(201);
    tripId = createRes.body.data.id;
    createdTripIds.push(tripId);
  });

  afterAll(async () => {
    if (createdTripIds.length > 0) {
      await Trip.deleteMany({ id: { $in: createdTripIds } });
    }
    if (createdUserIds.length > 0) {
      await User.deleteMany({ id: { $in: createdUserIds } });
    }
    await disconnectDB();
  });

  it('allows trip leader to edit trip details, replace coverImageUrl and galleryImages cleanly', async () => {
    const forbidden = await request(app)
      .put(`/api/v1/trips/${tripId}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ name: 'Unauthorized Rename' });
    expect(forbidden.status).toBe(403);

    const updateRes = await request(app)
      .put(`/api/v1/trips/${tripId}`)
      .set('Authorization', `Bearer ${leaderToken}`)
      .send({
        name: 'Wayanad Mist & Waterfalls',
        budgetPerPerson: 8200,
        maxMembers: 6,
        description: 'Updated scenic waterfalls & coffee estates itinerary.',
        coverImageUrl: 'https://tripzobox.com/uploads/new-cover.png',
        galleryImages: [
          'https://tripzobox.com/uploads/new-cover.png',
          'https://tripzobox.com/uploads/gallery-2.png',
        ],
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.success).toBe(true);
    expect(updateRes.body.data.name).toBe('Wayanad Mist & Waterfalls');
    expect(updateRes.body.data.budgetPerPerson).toBe(8200);
    expect(updateRes.body.data.maxMembers).toBe(6);
    expect(updateRes.body.data.coverImageUrl).toBe('https://tripzobox.com/uploads/new-cover.png');
    expect(updateRes.body.data.galleryImages).toEqual([
      'https://tripzobox.com/uploads/new-cover.png',
      'https://tripzobox.com/uploads/gallery-2.png',
    ]);

    const getRes = await request(app).get(`/api/v1/trips/${tripId}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.name).toBe('Wayanad Mist & Waterfalls');
    expect(getRes.body.data.coverImageUrl).toBe('https://tripzobox.com/uploads/new-cover.png');
    expect(getRes.body.data.leader.id).toBe(leaderId);
  });

  it('promotes galleryImages[0] to coverImageUrl if coverImageUrl is cleared and rejects empty trip name', async () => {
    const emptyName = await request(app)
      .put(`/api/v1/trips/${tripId}`)
      .set('Authorization', `Bearer ${leaderToken}`)
      .send({ name: '   ' });
    expect(emptyName.status).toBe(400);

    const promoteRes = await request(app)
      .put(`/api/v1/trips/${tripId}`)
      .set('Authorization', `Bearer ${leaderToken}`)
      .send({
        coverImageUrl: '',
        galleryImages: ['https://tripzobox.com/uploads/gallery-2.png'],
      });
    expect(promoteRes.status).toBe(200);
    expect(promoteRes.body.data.coverImageUrl).toBe('https://tripzobox.com/uploads/gallery-2.png');
  });

  it('blocks non-leaders from deleting a trip and lets the trip leader delete it permanently', async () => {
    const forbiddenDel = await request(app)
      .delete(`/api/v1/trips/${tripId}`)
      .set('Authorization', `Bearer ${otherToken}`);
    expect(forbiddenDel.status).toBe(403);

    const leaderDel = await request(app)
      .delete(`/api/v1/trips/${tripId}`)
      .set('Authorization', `Bearer ${leaderToken}`);
    expect(leaderDel.status).toBe(200);
    expect(leaderDel.body.success).toBe(true);

    const afterDelGet = await request(app).get(`/api/v1/trips/${tripId}`);
    expect(afterDelGet.status).toBe(404);
  });
});
