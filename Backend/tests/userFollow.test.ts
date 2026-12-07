import crypto from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { UserFollow } from '../src/models/UserFollow.js';
import { Notification } from '../src/models/Notification.js';
import { signToken } from '../src/utils/token.js';

describe('User Follow & Follower Graph API', () => {
  let app: any;
  const createdUserIds: string[] = [];

  const uid = () => `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  const createTestUser = async (name: string) => {
    const tag = uid();
    const user = new User({
      id: `user_follow_${tag}`,
      name,
      username: `ftrav_${tag}`,
      email: `ftrav_${tag}@example.com`,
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
      await UserFollow.deleteMany({
        $or: [
          { followerId: { $in: createdUserIds } },
          { followingId: { $in: createdUserIds } },
        ],
      });
      await Notification.deleteMany({ userId: { $in: createdUserIds } });
      await User.deleteMany({ id: { $in: createdUserIds } });
    }
    await disconnectDB();
  });

  it('enforces auth, prevents self-follow & duplicates, supports mutual follow, and reconciles follower/following counts', async () => {
    const { user: userA, token: tokenA } = await createTestUser('Aarav Traveller');
    const { user: userB, token: tokenB } = await createTestUser('Meera Explorer');

    // 1. Unauthenticated follow fails with 401
    const unauthRes = await request(app).post(`/api/v1/users/${userB.id}/follow`);
    expect(unauthRes.status).toBe(401);

    // 2. Self-follow is rejected with 400
    const selfRes = await request(app)
      .post(`/api/v1/users/${userA.id}/follow`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(selfRes.status).toBe(400);

    // 3. User A follows User B
    const followAB = await request(app)
      .post(`/api/v1/users/${userB.id}/follow`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(followAB.status).toBe(200);
    expect(followAB.body.data).toMatchObject({
      userId: userB.id,
      isFollowing: true,
      followersCount: 1,
      viewerFollowingCount: 1,
    });

    // 4. Duplicate follow does not create duplicate row or inflate counts
    const dupAB = await request(app)
      .post(`/api/v1/users/${userB.id}/follow`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(dupAB.status).toBe(200);
    expect(dupAB.body.data.followersCount).toBe(1);
    expect(dupAB.body.data.viewerFollowingCount).toBe(1);

    const rowCount = await UserFollow.countDocuments({ followerId: userA.id, followingId: userB.id });
    expect(rowCount).toBe(1);

    // 5. Mutual follow: User B follows User A
    const followBA = await request(app)
      .post(`/api/v1/users/${userA.id}/follow`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(followBA.status).toBe(200);
    expect(followBA.body.data).toMatchObject({
      isFollowing: true,
      followersCount: 1,
      viewerFollowingCount: 1,
    });

    // 6. Status & /auth/me reflect accurate DB counts
    const meA = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(meA.status).toBe(200);
    expect(meA.body.data.user.stats.followers).toBe(1);
    expect(meA.body.data.user.stats.following).toBe(1);

    const statusAB = await request(app)
      .get(`/api/v1/users/${userB.id}/follow-status`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(statusAB.status).toBe(200);
    expect(statusAB.body.data.isFollowing).toBe(true);
    expect(statusAB.body.data.followsYou).toBe(true);

    // 7. Followers / Following lists return proper users
    const followersB = await request(app)
      .get(`/api/v1/users/${userB.id}/followers`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(followersB.status).toBe(200);
    expect(followersB.body.data.users.map((u: any) => u.id)).toEqual([userA.id]);
    expect(followersB.body.data.users[0].isFollowing).toBe(true);

    // 8. Unfollow works cleanly and reconciles counts back to 0
    const unfollowAB = await request(app)
      .delete(`/api/v1/users/${userB.id}/follow`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(unfollowAB.status).toBe(200);
    expect(unfollowAB.body.data).toMatchObject({
      isFollowing: false,
      followersCount: 0,
      viewerFollowingCount: 0,
    });

    const statusAfter = await request(app)
      .get(`/api/v1/users/${userB.id}/follow-status`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(statusAfter.body.data.isFollowing).toBe(false);
    expect(statusAfter.body.data.followersCount).toBe(0);
  });
});
