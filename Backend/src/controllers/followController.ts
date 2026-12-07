import { Response, NextFunction } from 'express';
import { User, IUser } from '../models/User.js';
import { UserFollow } from '../models/UserFollow.js';
import { UserBlock } from '../models/UserBlock.js';
import { Notification } from '../models/Notification.js';
import { sendSuccess, sendError } from '../utils/response.js';
import { AuthRequest } from '../middleware/auth.js';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

/**
 * Resolves a user document by public string `id`, Mongo `_id`, or `username`
 * while excluding deleted accounts.
 */
async function resolveTargetUser(identifier: string): Promise<IUser | null> {
  const clean = (identifier || '').trim();
  if (!clean) return null;

  const orConditions: Record<string, any>[] = [{ id: clean }, { username: clean.toLowerCase() }];
  if (OBJECT_ID_REGEX.test(clean)) {
    orConditions.push({ _id: clean });
  }

  return User.findOne({ $or: orConditions, isDeleted: { $ne: true } }).select('-internalNotes');
}

/**
 * Recomputes exact follower and following counts from UserFollow and syncs User.stats.
 */
export async function syncFollowCounts(userId: string): Promise<{ followers: number; following: number }> {
  const [followers, following] = await Promise.all([
    UserFollow.countDocuments({ followingId: userId }),
    UserFollow.countDocuments({ followerId: userId }),
  ]);

  await User.updateOne(
    { id: userId },
    {
      $set: {
        'stats.followers': followers,
        'stats.following': following,
      },
    }
  ).catch(() => {});

  return { followers, following };
}

function serializePublicUserSummary(user: IUser, isFollowing: boolean, followsViewer: boolean) {
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    avatarUrl: user.avatarUrl || '',
    coverUrl: user.coverUrl || '',
    city: user.city || '',
    country: user.country || '',
    bio: user.bio || '',
    travelInterests: Array.isArray(user.travelInterests) ? user.travelInterests : [],
    budgetStyle: user.budgetStyle || 'comfort',
    travelPace: user.travelPace || '',
    languages: Array.isArray(user.languages) ? user.languages : [],
    emailVerified: Boolean(user.emailVerified),
    phoneVerified: Boolean(user.phoneVerified),
    identityVerificationStatus: user.identityVerificationStatus || 'NOT_STARTED',
    reputation: user.reputation,
    stats: user.stats || { trips: 0, stories: 0, followers: 0, following: 0 },
    isFollowing,
    followsYou: followsViewer,
  };
}

export const followUser = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required. Please log in.', 401);
      return;
    }

    const rawTarget = String(req.params.userId || '').trim();
    const targetUser = await resolveTargetUser(rawTarget);
    if (!targetUser) {
      sendError(res, 'User not found.', 404);
      return;
    }

    if (targetUser.isSuspended) {
      sendError(res, 'Cannot follow a suspended account.', 403);
      return;
    }

    if (targetUser.id === req.user.id) {
      sendError(res, 'You cannot follow yourself.', 400);
      return;
    }

    const blockExists = await UserBlock.findOne({
      $or: [
        { blockerId: req.user.id, blockedUserId: targetUser.id },
        { blockerId: targetUser.id, blockedUserId: req.user.id },
      ],
    });
    if (blockExists) {
      sendError(res, 'Follow action is unavailable due to a block setting.', 403);
      return;
    }

    let createdNew = false;
    const existing = await UserFollow.findOne({
      followerId: req.user.id,
      followingId: targetUser.id,
    });

    if (!existing) {
      try {
        await UserFollow.create({
          followerId: req.user.id,
          followingId: targetUser.id,
        });
        createdNew = true;
      } catch (err: any) {
        if (err?.code !== 11000) {
          throw err;
        }
      }
    }

    const [targetCounts, viewerCounts] = await Promise.all([
      syncFollowCounts(targetUser.id),
      syncFollowCounts(req.user.id),
    ]);

    if (createdNew) {
      await Notification.create({
        userId: targetUser.id,
        type: 'system',
        title: `${req.user.name || 'A traveller'} started following you`,
        message: `@${req.user.username || 'traveller'} is now following your travel updates on TripzoBox.`,
        read: false,
        link: `/app/users/${req.user.id}`,
      }).catch(() => {});
    }

    sendSuccess(
      res,
      {
        userId: targetUser.id,
        isFollowing: true,
        followersCount: targetCounts.followers,
        followingCount: targetCounts.following,
        viewerFollowingCount: viewerCounts.following,
        viewerFollowersCount: viewerCounts.followers,
      },
      createdNew ? `You are now following ${targetUser.name}.` : `Already following ${targetUser.name}.`
    );
  } catch (error) {
    next(error);
  }
};

export const unfollowUser = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required. Please log in.', 401);
      return;
    }

    const rawTarget = String(req.params.userId || '').trim();
    const targetUser = await resolveTargetUser(rawTarget);
    if (!targetUser) {
      sendError(res, 'User not found.', 404);
      return;
    }

    if (targetUser.id === req.user.id) {
      sendError(res, 'You cannot unfollow yourself.', 400);
      return;
    }

    await UserFollow.deleteOne({
      followerId: req.user.id,
      followingId: targetUser.id,
    });

    const [targetCounts, viewerCounts] = await Promise.all([
      syncFollowCounts(targetUser.id),
      syncFollowCounts(req.user.id),
    ]);

    sendSuccess(
      res,
      {
        userId: targetUser.id,
        isFollowing: false,
        followersCount: targetCounts.followers,
        followingCount: targetCounts.following,
        viewerFollowingCount: viewerCounts.following,
        viewerFollowersCount: viewerCounts.followers,
      },
      `Unfollowed ${targetUser.name}.`
    );
  } catch (error) {
    next(error);
  }
};

export const getFollowStatus = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const rawTarget = String(req.params.userId || '').trim();
    const targetUser = await resolveTargetUser(rawTarget);
    if (!targetUser) {
      sendError(res, 'User not found.', 404);
      return;
    }

    const [counts, rel, reverseRel] = await Promise.all([
      syncFollowCounts(targetUser.id),
      req.user?.id && req.user.id !== targetUser.id
        ? UserFollow.exists({ followerId: req.user.id, followingId: targetUser.id })
        : Promise.resolve(null),
      req.user?.id && req.user.id !== targetUser.id
        ? UserFollow.exists({ followerId: targetUser.id, followingId: req.user.id })
        : Promise.resolve(null),
    ]);

    sendSuccess(res, {
      userId: targetUser.id,
      isFollowing: Boolean(rel),
      followsYou: Boolean(reverseRel),
      followersCount: counts.followers,
      followingCount: counts.following,
    });
  } catch (error) {
    next(error);
  }
};

export const getPublicUserProfile = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const rawTarget = String(req.params.userId || '').trim();
    const targetUser = await resolveTargetUser(rawTarget);
    if (!targetUser || targetUser.isSuspended) {
      sendError(res, 'User not found.', 404);
      return;
    }

    const [counts, rel, reverseRel] = await Promise.all([
      syncFollowCounts(targetUser.id),
      req.user?.id && req.user.id !== targetUser.id
        ? UserFollow.exists({ followerId: req.user.id, followingId: targetUser.id })
        : Promise.resolve(null),
      req.user?.id && req.user.id !== targetUser.id
        ? UserFollow.exists({ followerId: targetUser.id, followingId: req.user.id })
        : Promise.resolve(null),
    ]);

    targetUser.stats = {
      ...(targetUser.stats || { trips: 0, stories: 0, followers: 0, following: 0 }),
      followers: counts.followers,
      following: counts.following,
    };

    sendSuccess(
      res,
      serializePublicUserSummary(targetUser, Boolean(rel), Boolean(reverseRel))
    );
  } catch (error) {
    next(error);
  }
};

export const getFollowersList = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const rawTarget = String(req.params.userId || '').trim();
    const targetUser = await resolveTargetUser(rawTarget);
    if (!targetUser) {
      sendError(res, 'User not found.', 404);
      return;
    }

    const links = await UserFollow.find({ followingId: targetUser.id })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    const followerIds = links.map((l) => l.followerId);
    const users = await User.find({
      id: { $in: followerIds },
      isDeleted: { $ne: true },
      isSuspended: { $ne: true },
    })
      .select('-internalNotes -password -securityAnswer -recoveryCodes')
      .lean();

    const viewerFollowingSet = new Set<string>();
    if (req.user?.id && followerIds.length > 0) {
      const viewerLinks = await UserFollow.find({
        followerId: req.user.id,
        followingId: { $in: followerIds },
      }).lean();
      viewerLinks.forEach((l) => viewerFollowingSet.add(l.followingId));
    }

    const usersById = new Map(users.map((u) => [u.id, u]));
    const ordered = followerIds
      .map((id) => usersById.get(id))
      .filter((u): u is NonNullable<typeof u> => Boolean(u))
      .map((u) => ({
        id: u.id,
        name: u.name,
        username: u.username,
        avatarUrl: u.avatarUrl || '',
        city: u.city || '',
        bio: u.bio || '',
        stats: u.stats || { trips: 0, stories: 0, followers: 0, following: 0 },
        isFollowing: viewerFollowingSet.has(u.id),
      }));

    sendSuccess(res, { users: ordered, total: ordered.length });
  } catch (error) {
    next(error);
  }
};

export const getFollowingList = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const rawTarget = String(req.params.userId || '').trim();
    const targetUser = await resolveTargetUser(rawTarget);
    if (!targetUser) {
      sendError(res, 'User not found.', 404);
      return;
    }

    const links = await UserFollow.find({ followerId: targetUser.id })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    const followingIds = links.map((l) => l.followingId);
    const users = await User.find({
      id: { $in: followingIds },
      isDeleted: { $ne: true },
      isSuspended: { $ne: true },
    })
      .select('-internalNotes -password -securityAnswer -recoveryCodes')
      .lean();

    const viewerFollowingSet = new Set<string>();
    if (req.user?.id && followingIds.length > 0) {
      const viewerLinks = await UserFollow.find({
        followerId: req.user.id,
        followingId: { $in: followingIds },
      }).lean();
      viewerLinks.forEach((l) => viewerFollowingSet.add(l.followingId));
    }

    const usersById = new Map(users.map((u) => [u.id, u]));
    const ordered = followingIds
      .map((id) => usersById.get(id))
      .filter((u): u is NonNullable<typeof u> => Boolean(u))
      .map((u) => ({
        id: u.id,
        name: u.name,
        username: u.username,
        avatarUrl: u.avatarUrl || '',
        city: u.city || '',
        bio: u.bio || '',
        stats: u.stats || { trips: 0, stories: 0, followers: 0, following: 0 },
        isFollowing: viewerFollowingSet.has(u.id),
      }));

    sendSuccess(res, { users: ordered, total: ordered.length });
  } catch (error) {
    next(error);
  }
};
