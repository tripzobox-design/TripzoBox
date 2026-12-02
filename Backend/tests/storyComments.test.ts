import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Story } from '../src/models/Story.js';

const app = createApp();

describe('TripzoBox Story Comments & Interactions API Tests', () => {
  let authorToken = '';
  let readerToken = '';
  let thirdUserToken = '';
  let authorId = '';
  let readerId = '';
  let thirdUserId = '';
  let publicStoryId = '';
  let publicStorySlug = '';
  let privateStoryId = '';

  const createdUserIds: string[] = [];
  const createdStoryIds: string[] = [];

  beforeAll(async () => {
    await connectDB();

    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const author = await User.create({
      id: `story_author_${suffix}`,
      name: 'Wayanad Author',
      username: `author_${suffix}`,
      email: `author_${suffix}@example.com`,
      password: 'Password123!',
      role: 'user',
      city: 'Kochi',
      languages: ['English'],
      bio: 'Story author',
    });
    const reader = await User.create({
      id: `story_reader_${suffix}`,
      name: 'Fellow Traveller',
      username: `reader_${suffix}`,
      email: `reader_${suffix}@example.com`,
      password: 'Password123!',
      role: 'user',
      city: 'Bengaluru',
      languages: ['English'],
      bio: 'Story reader',
    });
    const thirdUser = await User.create({
      id: `story_third_${suffix}`,
      name: 'Another Traveller',
      username: `third_${suffix}`,
      email: `third_${suffix}@example.com`,
      password: 'Password123!',
      role: 'user',
      city: 'Chennai',
      languages: ['English'],
      bio: 'Third user',
    });

    authorId = author.id;
    readerId = reader.id;
    thirdUserId = thirdUser.id;
    createdUserIds.push(authorId, readerId, thirdUserId);

    const [aLogin, rLogin, tLogin] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ emailOrPhone: author.email, password: 'Password123!' }),
      request(app).post('/api/v1/auth/login').send({ emailOrPhone: reader.email, password: 'Password123!' }),
      request(app).post('/api/v1/auth/login').send({ emailOrPhone: thirdUser.email, password: 'Password123!' }),
    ]);

    authorToken = aLogin.body.data.token;
    readerToken = rLogin.body.data.token;
    thirdUserToken = tLogin.body.data.token;

    const pubStory = await Story.create({
      id: `story_pub_${suffix}`,
      slug: `wayanad-experience-${suffix}`,
      title: 'Wayanad 2.5-Day Trip',
      destination: 'Wayanad, Kerala',
      dates: '10 Nov - 12 Nov 2026',
      summary: 'Complete caves, lakes and waterfalls guide.',
      coverImageUrl: 'https://images.unsplash.com/photo-1593693397690-362cb9666fc2?auto=format&fit=crop&w=800&q=80',
      author: {
        id: author.id,
        name: author.name,
        avatarUrl: '',
        city: author.city,
      },
      visibility: 'public',
      status: 'published',
    });
    publicStoryId = pubStory.id;
    publicStorySlug = pubStory.slug;
    createdStoryIds.push(publicStoryId);

    const privStory = await Story.create({
      id: `story_priv_${suffix}`,
      slug: `private-notes-${suffix}`,
      title: 'Private Trail Notes',
      destination: 'Coorg, Karnataka',
      dates: '15 Nov 2026',
      summary: 'Private notes only for author.',
      coverImageUrl: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=800&q=80',
      author: {
        id: author.id,
        name: author.name,
        avatarUrl: '',
        city: author.city,
      },
      visibility: 'private',
      status: 'published',
    });
    privateStoryId = privStory.id;
    createdStoryIds.push(privateStoryId);
  });

  afterAll(async () => {
    if (createdStoryIds.length > 0) {
      await Story.deleteMany({ id: { $in: createdStoryIds } });
    }
    if (createdUserIds.length > 0) {
      await User.deleteMany({ id: { $in: createdUserIds } });
    }
    await disconnectDB();
  });

  it('allows authenticated users to post comments by story id or slug and updates counts persistently', async () => {
    const unauthRes = await request(app)
      .post(`/api/v1/stories/${publicStoryId}/comments`)
      .send({ text: 'Unauthenticated attempt' });
    expect(unauthRes.status).toBe(401);

    const emptyRes = await request(app)
      .post(`/api/v1/stories/${publicStoryId}/comments`)
      .set('Authorization', `Bearer ${readerToken}`)
      .send({ text: '   ' });
    expect(emptyRes.status).toBe(400);

    const postRes = await request(app)
      .post(`/api/v1/stories/${publicStorySlug}/comments`)
      .set('Authorization', `Bearer ${readerToken}`)
      .send({ text: 'Helpful Wayanad itinerary! Loved the Zostel tip.' });

    expect(postRes.status).toBe(201);
    expect(postRes.body.success).toBe(true);
    expect(postRes.body.data.comment.text).toBe('Helpful Wayanad itinerary! Loved the Zostel tip.');
    expect(postRes.body.data.comment.author.id).toBe(readerId);
    expect(postRes.body.data.commentsCount).toBe(1);

    const listRes = await request(app).get(`/api/v1/stories/${publicStoryId}/comments`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.total).toBe(1);
    expect(listRes.body.data.comments[0].text).toBe('Helpful Wayanad itinerary! Loved the Zostel tip.');

    const storyDetailRes = await request(app).get(`/api/v1/stories/${publicStorySlug}`);
    expect(storyDetailRes.status).toBe(200);
    expect(storyDetailRes.body.data.comments).toBe(1);
    expect(storyDetailRes.body.data.commentsList).toHaveLength(1);
  });

  it('enforces comment permissions for private stories and comment deletion', async () => {
    const privRes = await request(app)
      .post(`/api/v1/stories/${privateStoryId}/comments`)
      .set('Authorization', `Bearer ${readerToken}`)
      .send({ text: 'Trying to comment on a private story' });
    expect(privRes.status).toBe(403);

    const commentRes = await request(app)
      .post(`/api/v1/stories/${publicStoryId}/comments`)
      .set('Authorization', `Bearer ${readerToken}`)
      .send({ text: 'Second comment for deletion check' });
    expect(commentRes.status).toBe(201);
    const commentId = commentRes.body.data.comment.id as string;

    // Unrelated third user cannot delete someone else's comment
    const forbiddenDel = await request(app)
      .delete(`/api/v1/stories/${publicStoryId}/comments/${commentId}`)
      .set('Authorization', `Bearer ${thirdUserToken}`);
    expect(forbiddenDel.status).toBe(403);

    // Comment author can delete their own comment
    const okDel = await request(app)
      .delete(`/api/v1/stories/${publicStoryId}/comments/${commentId}`)
      .set('Authorization', `Bearer ${readerToken}`);
    expect(okDel.status).toBe(200);
    expect(okDel.body.data.commentsCount).toBe(1);

    // Story author can moderate/delete remaining comment on their story
    const remainingId = okDel.body.data.comments[0].id as string;
    const modDel = await request(app)
      .delete(`/api/v1/stories/${publicStorySlug}/comments/${remainingId}`)
      .set('Authorization', `Bearer ${authorToken}`);
    expect(modDel.status).toBe(200);
    expect(modDel.body.data.commentsCount).toBe(0);
  });

  it('toggles story likes reliably using story id or slug', async () => {
    const likeRes = await request(app)
      .post(`/api/v1/stories/${publicStorySlug}/like`)
      .set('Authorization', `Bearer ${readerToken}`);
    expect(likeRes.status).toBe(200);
    expect(likeRes.body.data.liked).toBe(true);
    expect(likeRes.body.data.likes).toBe(1);

    const unlikeRes = await request(app)
      .post(`/api/v1/stories/${publicStoryId}/like`)
      .set('Authorization', `Bearer ${readerToken}`);
    expect(unlikeRes.status).toBe(200);
    expect(unlikeRes.body.data.liked).toBe(false);
    expect(unlikeRes.body.data.likes).toBe(0);
  });

  it('atomically increments view count when public stories are viewed and leaves private blocked views untouched', async () => {
    await Story.updateOne({ id: publicStoryId }, { $set: { views: 0 } });
    await Story.updateOne({ id: privateStoryId }, { $set: { views: 0 } });

    const firstView = await request(app).get(`/api/v1/stories/${publicStorySlug}`);
    expect(firstView.status).toBe(200);
    expect(firstView.headers['cache-control']).toBe('no-store');
    expect(firstView.body.data.views).toBe(1);

    const secondView = await request(app).get(`/api/v1/stories/${publicStoryId}`);
    expect(secondView.status).toBe(200);
    expect(secondView.body.data.views).toBe(2);

    const blockedPrivateView = await request(app)
      .get(`/api/v1/stories/${privateStoryId}`)
      .set('Authorization', `Bearer ${readerToken}`);
    expect(blockedPrivateView.status).toBe(403);

    const storedPrivate = await Story.findOne({ id: privateStoryId });
    expect(storedPrivate?.views).toBe(0);
  });
});
