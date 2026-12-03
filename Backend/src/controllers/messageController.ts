import { Response, NextFunction } from 'express';
import { Trip } from '../models/Trip.js';
import { Message } from '../models/Message.js';
import { Notification } from '../models/Notification.js';
import { UserBlock } from '../models/UserBlock.js';
import { sendSuccess, sendError } from '../utils/response.js';
import { AuthRequest } from '../middleware/auth.js';

export const getThreads = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    // Find all trips where user is leader or member (lightweight projection + single batched message query)
    const userTrips = await Trip.find({
      $or: [{ 'leader.id': req.user.id }, { 'members.id': req.user.id }],
    })
      .select('id name coverImageUrl members.id')
      .lean();

    if (userTrips.length === 0) {
      sendSuccess(res, []);
      return;
    }

    const tripIds = userTrips.map((t) => t.id);
    const currentUserId = req.user.id;

    // Single aggregation replacing N+1 per-trip Message.find() calls while preserving exact thread structure
    const groupedMessages = await Message.aggregate([
      { $match: { tripId: { $in: tripIds } } },
      { $sort: { createdAt: 1 } },
      {
        $group: {
          _id: '$tripId',
          unreadCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: ['$sender.id', currentUserId] },
                    { $not: [{ $in: [currentUserId, { $ifNull: ['$readBy', []] }] }] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          recentMessages: {
            $push: {
              id: '$id',
              senderName: '$sender.name',
              avatarUrl: '$sender.avatarUrl',
              senderId: '$sender.id',
              text: '$text',
              time: '$timestamp',
            },
          },
        },
      },
      {
        $project: {
          unreadCount: 1,
          recentMessages: { $slice: ['$recentMessages', -50] },
        },
      },
    ]);

    const groupedMap = new Map<string, { unreadCount: number; recentMessages: any[] }>();
    for (const row of groupedMessages) {
      groupedMap.set(row._id, row);
    }

    const threads = userTrips.map((trip) => {
      const bucket = groupedMap.get(trip.id);
      const msgs = bucket?.recentMessages || [];
      const lastMsg = msgs[msgs.length - 1];

      return {
        id: `thread_${trip.id}`,
        tripId: trip.id,
        tripName: trip.name,
        coverImage: trip.coverImageUrl,
        lastMessage: lastMsg ? lastMsg.text : 'Welcome to the trip group discussion!',
        time: lastMsg ? lastMsg.time : 'Recently',
        unreadCount: bucket?.unreadCount || 0,
        membersCount: Array.isArray(trip.members) ? trip.members.length : 0,
        messages: msgs.map((m) => ({
          id: m.id,
          senderName: m.senderName,
          avatarUrl: m.avatarUrl,
          isCurrentUser: m.senderId === currentUserId,
          text: m.text,
          time: m.time,
        })),
      };
    });

    sendSuccess(res, threads);
  } catch (error) {
    next(error);
  }
};

export const getMessagesByTrip = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const { tripId } = req.params;
    const trip = await Trip.findOne({ id: tripId }).select('id leader.id members.id').lean();

    if (!trip) {
      sendError(res, 'Trip not found', 404);
      return;
    }

    const isMember =
      trip.leader.id === req.user.id || trip.members.some((m) => m.id === req.user!.id);
    if (!isMember) {
      sendError(res, 'You must be a confirmed member to view group messages', 403);
      return;
    }

    const [messages] = await Promise.all([
      Message.find({ tripId }).select('-__v').sort({ createdAt: 1 }).limit(200).lean(),
      Message.updateMany(
        { tripId, readBy: { $ne: req.user.id } },
        { $addToSet: { readBy: req.user.id } }
      ),
    ]);

    sendSuccess(res, messages);
  } catch (error) {
    next(error);
  }
};

export const sendMessage = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const { tripId } = req.params;
    const { text } = req.body;

    if (!text || !text.trim()) {
      sendError(res, 'Message text cannot be empty', 400);
      return;
    }

    const trip = await Trip.findOne({ id: tripId });
    if (!trip) {
      sendError(res, 'Trip not found', 404);
      return;
    }

    const isMember =
      trip.leader.id === req.user.id || trip.members.some((m) => m.id === req.user!.id);
    if (!isMember) {
      sendError(res, 'Only confirmed members can post messages in this trip', 403);
      return;
    }

    // Safety enforcement: Check if an active block exists between the sender and the trip leader
    if (trip.leader.id !== req.user.id) {
      const activeBlock = await UserBlock.findOne({
        $or: [
          { blockerId: trip.leader.id, blockedUserId: req.user.id },
          { blockerId: req.user.id, blockedUserId: trip.leader.id },
        ],
      });

      if (activeBlock) {
        sendError(
          res,
          'Messaging is restricted because an active block exists between you and the trip organizer.',
          403
        );
        return;
      }
    }

    const newMsg = new Message({
      id: `msg_${Date.now()}`,
      tripId,
      sender: {
        id: req.user.id,
        name: req.user.name,
        avatarUrl: req.user.avatarUrl,
      },
      text: text.trim(),
      timestamp: 'Just now',
      readBy: [req.user.id],
    });

    await newMsg.save();

    // Create notifications for every other confirmed participant (both trip leader and members)
    const recipientIds = Array.from(
      new Set([
        ...(trip.leader?.id ? [trip.leader.id] : []),
        ...(trip.members || []).map((m) => m.id),
      ])
    ).filter((uid) => Boolean(uid) && uid !== req.user!.id);

    const previewText = text.trim();
    const snippet = previewText.length > 120 ? `${previewText.slice(0, 117)}...` : previewText;

    if (recipientIds.length > 0) {
      await Notification.insertMany(
        recipientIds.map((recipientId) => ({
          id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          userId: recipientId,
          type: 'trip_update',
          title: `${req.user!.name} sent a message in ${trip.name}`,
          message: snippet,
          timestamp: 'Just now',
          read: false,
          link: `/app/trips/${trip.id}?tab=chat`,
        }))
      );
    }

    sendSuccess(res, newMsg, 'Message sent', 201);
  } catch (error) {
    next(error);
  }
};

