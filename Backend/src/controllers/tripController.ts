import { Request, Response, NextFunction } from 'express';
import { Trip, ITrip } from '../models/Trip.js';
import { JoinRequest } from '../models/JoinRequest.js';
import { Notification } from '../models/Notification.js';
import { UserBlock } from '../models/UserBlock.js';
import { Message } from '../models/Message.js';
import { User } from '../models/User.js';
import { sendSuccess, sendError } from '../utils/response.js';
import { AuthRequest } from '../middleware/auth.js';
import { sendTripAcceptedEmail } from '../services/emailService.js';
import { escapeRegex } from '../utils/regex.js';
import { mongoInlineProjectExpr, persistDataUriToMediaAsset } from '../utils/inlineMedia.js';

const buildTripListProjection = (includePrivateFields = false) => ({
  _id: 1,
  id: 1,
  name: 1,
  destination: 1,
  startCity: 1,
  startDate: 1,
  endDate: 1,
  durationDays: 1,
  budgetPerPerson: 1,
  tripType: 1,
  preferences: 1,
  description: 1,
  highlights: 1,
  maxMembers: 1,
  spotsLeft: 1,
  difficulty: 1,
  inclusions: 1,
  languages: 1,
  travelStyle: 1,
  status: 1,
  roomType: 1,
  badge: 1,
  tags: 1,
  rating: 1,
  reviewCount: 1,
  organizerName: 1,
  savedBy: 1,
  itinerary: 1,
  createdAt: 1,
  updatedAt: 1,
  ...(includePrivateFields ? { rules: 1, roomCode: 1 } : {}),
  coverImageUrl: mongoInlineProjectExpr('$coverImageUrl', {
    $concat: ['/uploads/inline/trip/', '$id', '.webp'],
  }),
  galleryImages: {
    $map: {
      input: {
        $range: [0, { $min: [4, { $size: { $ifNull: ['$galleryImages', []] } }] }],
      },
      as: 'idx',
      in: {
        $let: {
          vars: { g: { $arrayElemAt: ['$galleryImages', '$$idx'] } },
          in: mongoInlineProjectExpr('$$g', {
            $concat: ['/uploads/inline/trip/', '$id', '.webp?field=gallery&idx=', { $toString: '$$idx' }],
          }),
        },
      },
    },
  },
  leader: {
    id: '$leader.id',
    name: '$leader.name',
    username: '$leader.username',
    city: '$leader.city',
    avatarUrl: mongoInlineProjectExpr('$leader.avatarUrl', {
      $concat: ['/uploads/inline/trip/', '$id', '.webp?field=leader'],
    }),
  },
  members: {
    $map: {
      input: { $ifNull: ['$members', []] },
      as: 'm',
      in: {
        _id: '$$m._id',
        id: '$$m.id',
        name: '$$m.name',
        role: '$$m.role',
        city: '$$m.city',
        avatarUrl: mongoInlineProjectExpr('$$m.avatarUrl', {
          $concat: ['/uploads/inline/user/', '$$m.id', '.webp'],
        }),
      },
    },
  },
});

export const getTrips = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const {
      search,
      q,
      destination,
      startCity,
      departureDate,
      tripType,
      budgetMax,
      durations,
      travelStyles,
      languages,
      groupSizes,
      inclusions,
      difficulties,
      onlyOpenSpots,
      minRating,
      categoryTab,
      sortBy = 'newest',
      page = '1',
      limit = '12',
    } = req.query as Record<string, string>;

    const query: any = {};

    // 1. Visibility: Only show public trips or private trips user belongs to
    if (req.user) {
      query.$or = [
        { roomType: 'public', status: { $ne: 'draft' } },
        { 'leader.id': req.user.id },
        { 'members.id': req.user.id },
      ];
    } else {
      query.roomType = 'public';
      query.status = { $ne: 'draft' };
    }

    // 2. Search / Destination
    const searchTerm = (search || q || destination || '').trim();
    if (searchTerm) {
      const regex = new RegExp(escapeRegex(searchTerm), 'i');
      query.$and = query.$and || [];
      query.$and.push({
        $or: [
          { name: regex },
          { destination: regex },
          { highlights: regex },
          { tags: regex },
        ],
      });
    }

    // 3. Start City
    if (startCity && startCity !== 'All Cities' && startCity !== 'all') {
      query.startCity = new RegExp(escapeRegex(startCity.trim()), 'i');
    }

    // 4. Departure Date
    if (departureDate && departureDate.trim()) {
      const dateRegex = new RegExp(escapeRegex(departureDate.trim()), 'i');
      query.$and = query.$and || [];
      query.$and.push({
        $or: [{ startDate: dateRegex }, { endDate: dateRegex }],
      });
    }

    // 5. Trip Type
    if (tripType && tripType !== 'All' && tripType !== 'all') {
      const typeRegex = new RegExp(escapeRegex(tripType.trim()), 'i');
      query.$and = query.$and || [];
      query.$and.push({
        $or: [
          { tripType: typeRegex },
          { badge: typeRegex },
          { travelStyle: typeRegex },
          { tags: typeRegex },
        ],
      });
    }

    // 6. Budget Max
    if (budgetMax && parseInt(budgetMax, 10) < 10000) {
      query.budgetPerPerson = { $lte: parseInt(budgetMax, 10) };
    }

    // 7. Durations
    if (durations) {
      const durList = Array.isArray(durations) ? durations : durations.split(',');
      const durationConditions: any[] = [];
      for (const d of durList) {
        if (d === '1-2') durationConditions.push({ durationDays: { $gte: 1, $lte: 2 } });
        else if (d === '3-5') durationConditions.push({ durationDays: { $gte: 3, $lte: 5 } });
        else if (d === '6-10') durationConditions.push({ durationDays: { $gte: 6, $lte: 10 } });
        else if (d === '10+') durationConditions.push({ durationDays: { $gte: 10 } });
      }
      if (durationConditions.length > 0) {
        query.$and = query.$and || [];
        query.$and.push({ $or: durationConditions });
      }
    }

    // 8. Travel Styles
    if (travelStyles) {
      const styleList = (Array.isArray(travelStyles) ? travelStyles : travelStyles.split(',')).map(
        (s) => new RegExp(escapeRegex(s.trim()), 'i')
      );
      if (styleList.length > 0) {
        query.$and = query.$and || [];
        query.$and.push({
          $or: [{ preferences: { $in: styleList } }, { tags: { $in: styleList } }],
        });
      }
    }

    // 9. Languages
    if (languages) {
      const langList = (Array.isArray(languages) ? languages : languages.split(',')).map(
        (l) => new RegExp(escapeRegex(l.trim()), 'i')
      );
      if (langList.length > 0) {
        query.languages = { $in: langList };
      }
    }

    // 10. Group Sizes
    if (groupSizes) {
      const sizeList = Array.isArray(groupSizes) ? groupSizes : groupSizes.split(',');
      const sizeConditions: any[] = [];
      for (const s of sizeList) {
        if (s === 'intimate') sizeConditions.push({ maxMembers: { $lte: 4 } });
        else if (s === 'standard') sizeConditions.push({ maxMembers: { $gte: 5, $lte: 8 } });
        else if (s === 'large') sizeConditions.push({ maxMembers: { $gt: 8 } });
      }
      if (sizeConditions.length > 0) {
        query.$and = query.$and || [];
        query.$and.push({ $or: sizeConditions });
      }
    }

    // 11. Inclusions
    if (inclusions) {
      const incList = Array.isArray(inclusions) ? inclusions : inclusions.split(',');
      const incRegexes = incList.map((inc) => {
        if (inc === 'transport') return /transport|suv|volvo|bus|flight|bike|ferry|scooter/i;
        if (inc === 'accommodation') return /stay|accommodation|hostel|hotel|homestay|tent|camp|cottage/i;
        if (inc === 'meals') return /meal|breakfast|dinner|food/i;
        if (inc === 'gear') return /gear|guide|equipment|tour|rafting|support/i;
        return new RegExp(inc, 'i');
      });
      if (incRegexes.length > 0) {
        query.inclusions = { $all: incRegexes };
      }
    }

    // 12. Difficulties
    if (difficulties) {
      const diffList = Array.isArray(difficulties) ? difficulties : difficulties.split(',');
      if (diffList.length > 0) {
        query.difficulty = { $in: diffList };
      }
    }

    // 13. Only Open Spots
    if (onlyOpenSpots === 'true') {
      query.status = 'open';
      query.$expr = { $lt: [{ $size: '$members' }, '$maxMembers'] };
    }

    // 14. Min Rating
    if (minRating && parseFloat(minRating) > 0) {
      query.rating = { $gte: parseFloat(minRating) };
    }

    // 15. Sort Order
    let sortQuery: any = { createdAt: -1 };
    if (sortBy === 'price_asc') sortQuery = { budgetPerPerson: 1 };
    else if (sortBy === 'price_desc') sortQuery = { budgetPerPerson: -1 };
    else if (sortBy === 'rating') sortQuery = { rating: -1 };
    else if (sortBy === 'duration') sortQuery = { durationDays: 1 };

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 12));
    const skip = (pageNum - 1) * limitNum;

    const [trips, total] = await Promise.all([
      Trip.aggregate([
        { $match: query },
        { $sort: sortQuery },
        { $skip: skip },
        { $limit: limitNum },
        { $project: buildTripListProjection(false) },
      ]),
      Trip.countDocuments(query),
    ]);

    if (!req.user) {
      res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=60');
    }

    sendSuccess(
      res,
      trips,
      'Trips retrieved successfully',
      200,
      {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
        hasMore: skip + trips.length < total,
      }
    );
  } catch (error) {
    next(error);
  }
};

export const getMyTrips = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const myTrips = await Trip.aggregate([
      {
        $match: {
          $or: [{ 'leader.id': req.user.id }, { 'members.id': req.user.id }],
        },
      },
      { $sort: { createdAt: -1 } },
      { $project: buildTripListProjection(true) },
    ]);

    sendSuccess(res, myTrips, 'User trips retrieved successfully');
  } catch (error) {
    next(error);
  }
};

export const getSavedTrips = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const saved = await Trip.aggregate([
      { $match: { savedBy: req.user.id } },
      { $project: buildTripListProjection(false) },
    ]);
    const savedIds = saved.map((t) => t.id);

    sendSuccess(res, { savedTripIds: savedIds, trips: saved });
  } catch (error) {
    next(error);
  }
};

export const toggleSaveTrip = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const { id } = req.params;
    const trip = await Trip.findOne({ id });

    if (!trip) {
      sendError(res, 'Trip not found', 404);
      return;
    }

    const isSaved = trip.savedBy.includes(req.user.id);
    if (isSaved) {
      trip.savedBy = trip.savedBy.filter((uid) => uid !== req.user!.id);
    } else {
      trip.savedBy.push(req.user.id);
    }

    await trip.save();

    sendSuccess(
      res,
      { saved: !isSaved, tripId: trip.id },
      !isSaved ? 'Trip bookmarked' : 'Trip removed from bookmarks'
    );
  } catch (error) {
    next(error);
  }
};

export const getTripById = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { id } = req.params;
    const trip = await Trip.findOne({ id });

    if (!trip) {
      sendError(res, 'Trip not found', 404);
      return;
    }

    // Access check for private trips
    if (trip.roomType === 'private') {
      const isAuthorized =
        req.user &&
        (trip.leader.id === req.user.id || trip.members.some((m) => m.id === req.user!.id));
      const roomCodeMatches = req.query.code && req.query.code === trip.roomCode;

      if (!isAuthorized && !roomCodeMatches) {
        sendError(res, 'This trip is private. An invitation or room code is required.', 403);
        return;
      }
    }

    const tripObj: any = trip.toObject();
    if (typeof tripObj.coverImageUrl === 'string' && tripObj.coverImageUrl.toLowerCase().startsWith('data:')) {
      tripObj.coverImageUrl = `/uploads/inline/trip/${tripObj.id}.webp`;
    }
    if (Array.isArray(tripObj.galleryImages)) {
      tripObj.galleryImages = tripObj.galleryImages.map((img: string, idx: number) =>
        typeof img === 'string' && img.toLowerCase().startsWith('data:')
          ? `/uploads/inline/trip/${tripObj.id}.webp?field=gallery&idx=${idx}`
          : img
      );
    }
    if (
      tripObj.leader &&
      typeof tripObj.leader.avatarUrl === 'string' &&
      tripObj.leader.avatarUrl.toLowerCase().startsWith('data:')
    ) {
      tripObj.leader.avatarUrl = `/uploads/inline/trip/${tripObj.id}.webp?field=leader`;
    }
    if (Array.isArray(tripObj.members)) {
      tripObj.members = tripObj.members.map((m: any) => ({
        ...m,
        avatarUrl:
          typeof m.avatarUrl === 'string' && m.avatarUrl.toLowerCase().startsWith('data:')
            ? `/uploads/inline/user/${m.id}.webp`
            : m.avatarUrl,
      }));
    }

    sendSuccess(res, tripObj);
  } catch (error) {
    next(error);
  }
};

export const getTripByRoomCode = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const rawCode = (req.params.code || '').trim();
    if (!rawCode) {
      sendError(res, 'Room code is required', 400);
      return;
    }

    const upperCode = rawCode.toUpperCase();
    const normalized = upperCode.startsWith('ROOM-') ? upperCode : `ROOM-${upperCode}`;
    const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const trip = await Trip.findOne({
      $or: [
        { roomCode: new RegExp(`^${escapeRx(rawCode)}$`, 'i') },
        { roomCode: new RegExp(`^${escapeRx(normalized)}$`, 'i') },
        { roomCode: new RegExp(`^ROOM-${escapeRx(rawCode.replace(/^ROOM-/i, ''))}$`, 'i') },
        { id: rawCode },
      ],
    });

    if (!trip) {
      sendError(res, `No trip room found with code "${rawCode}". Please check the code and try again.`, 404);
      return;
    }

    sendSuccess(res, trip, 'Trip found for room code');
  } catch (error) {
    next(error);
  }
};

export const joinTripByRoomCode = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required to join a trip room', 401);
      return;
    }

    const currentUser = req.user;
    const rawCode = (req.body.code || '').trim();
    if (!rawCode) {
      sendError(res, 'Room code is required', 400);
      return;
    }

    const upperCode = rawCode.toUpperCase();
    const normalized = upperCode.startsWith('ROOM-') ? upperCode : `ROOM-${upperCode}`;
    const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const trip = await Trip.findOne({
      $or: [
        { roomCode: new RegExp(`^${escapeRx(rawCode)}$`, 'i') },
        { roomCode: new RegExp(`^${escapeRx(normalized)}$`, 'i') },
        { roomCode: new RegExp(`^ROOM-${escapeRx(rawCode.replace(/^ROOM-/i, ''))}$`, 'i') },
        { id: rawCode },
      ],
    });

    if (!trip) {
      sendError(res, `No trip room found with code "${rawCode}". Please check and try again.`, 404);
      return;
    }

    const isLeader = trip.leader.id === currentUser.id;
    const isMember = trip.members.some((m) => m.id === currentUser.id);

    if (isLeader || isMember) {
      sendSuccess(res, { trip, alreadyMember: true }, 'You are already a participant in this trip room');
      return;
    }

    if (trip.members.length >= trip.maxMembers) {
      sendError(res, 'This trip room has already reached maximum capacity', 409);
      return;
    }

    const updatedTrip = await Trip.findOneAndUpdate(
      {
        id: trip.id,
        'members.id': { $ne: currentUser.id },
        $expr: { $lt: [{ $size: '$members' }, '$maxMembers'] },
      },
      {
        $push: {
          members: {
            id: currentUser.id,
            name: currentUser.name,
            avatarUrl: currentUser.avatarUrl || '',
            role: 'Member',
            city: currentUser.city || 'Traveler',
          },
        },
      },
      { new: true }
    );

    if (!updatedTrip) {
      sendError(res, 'This trip room has reached maximum capacity', 409);
      return;
    }

    updatedTrip.spotsLeft = Math.max(0, updatedTrip.maxMembers - updatedTrip.members.length);
    if (updatedTrip.members.length >= updatedTrip.maxMembers && updatedTrip.status === 'open') {
      updatedTrip.status = 'full';
    }
    await updatedTrip.save();

    // Announce in room chat
    try {
      await Message.create({
        id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        tripId: trip.id,
        sender: {
          id: currentUser.id,
          name: currentUser.name,
          avatarUrl: currentUser.avatarUrl || '',
        },
        text: `👋 Entered and joined the trip room with Room Code #${trip.roomCode || rawCode}!`,
        timestamp: 'Just now',
      });
    } catch {}

    sendSuccess(res, { trip: updatedTrip, alreadyMember: false }, 'Successfully entered and joined the trip room');
  } catch (error) {
    next(error);
  }
};

const sanitizeItinerary = (raw: unknown) => {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item: any) => ({
      title: typeof item?.title === 'string' ? item.title.trim() : '',
      desc: typeof item?.desc === 'string' ? item.desc.trim() : '',
      ...(typeof item?.icon === 'string' && item.icon.trim() ? { icon: item.icon.trim() } : {}),
    }))
    .filter((item) => Boolean(item.title || item.desc))
    .map((item, idx) => ({
      day: idx + 1,
      title: item.title || `Day ${idx + 1}`,
      desc: item.desc,
      ...(item.icon ? { icon: item.icon } : {}),
    }));
};

export const createTrip = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const body = req.body;
    const roomCode = body.roomCode || `ROOM-${Math.floor(1000 + Math.random() * 9000)}`;
    const tripId =
      body.id && typeof body.id === 'string' && body.id.trim()
        ? body.id.trim()
        : `trip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    const rawCover =
      body.coverImageUrl && typeof body.coverImageUrl === 'string' && body.coverImageUrl.trim()
        ? body.coverImageUrl.trim()
        : 'https://images.unsplash.com/photo-1593693397690-362cb9666fc2?auto=format&fit=crop&w=1200&q=80';
    const coverImageUrl = await persistDataUriToMediaAsset(rawCover, {
      req,
      source: 'upload',
      uploadedBy: req.user.id,
    });
    const rawGallery = Array.isArray(body.galleryImages)
      ? body.galleryImages.map((g: unknown) => (typeof g === 'string' ? g.trim() : '')).filter(Boolean)
      : [];
    const galleryImages = await Promise.all(
      rawGallery.map((g: string) =>
        g === rawCover
          ? Promise.resolve(coverImageUrl)
          : persistDataUriToMediaAsset(g, { req, source: 'upload', uploadedBy: req.user!.id })
      )
    );

    const description =
      body.description && typeof body.description === 'string' && body.description.trim()
        ? body.description.trim()
        : 'An unforgettable journey with fellow travellers.';

    const durationDays =
      typeof body.durationDays === 'number' && body.durationDays >= 1
        ? body.durationDays
        : 1;

    const itinerary = sanitizeItinerary(body.itinerary);

    const newTrip = new Trip({
      ...body,
      id: tripId,
      coverImageUrl,
      galleryImages: coverImageUrl
        ? Array.from(new Set([coverImageUrl, ...galleryImages]))
        : galleryImages,
      description,
      durationDays,
      itinerary,
      leader: {
        id: req.user.id,
        name: req.user.name,
        username: req.user.username,
        avatarUrl: req.user.avatarUrl,
        city: req.user.city,
        email: req.user.email,
        phone: req.user.phone,
      },
      members: [
        {
          id: req.user.id,
          name: req.user.name,
          avatarUrl: req.user.avatarUrl,
          role: 'Trip Leader',
          city: req.user.city,
          email: req.user.email,
        },
      ],
      roomCode,
      status: body.status || 'open',
    });

    await newTrip.save();

    // Increment user's trips stat
    if (!req.user.stats) {
      req.user.stats = { trips: 0, stories: 0, followers: 0, following: 0 };
    }
    req.user.stats.trips = (req.user.stats.trips || 0) + 1;
    await req.user.save();

    sendSuccess(res, newTrip, 'Trip created successfully', 201);
  } catch (error) {
    next(error);
  }
};

export const updateTrip = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const { id } = req.params;
    const trip = await Trip.findOne({ id });

    if (!trip) {
      sendError(res, 'Trip not found', 404);
      return;
    }

    const isAdmin = req.user.role === 'admin' || req.user.role === 'superadmin';
    if (trip.leader.id !== req.user.id && !isAdmin) {
      sendError(res, 'Only the trip leader can update this trip', 403);
      return;
    }

    const body = req.body || {};

    if (typeof body.name === 'string') {
      const cleanName = body.name.trim();
      if (!cleanName) {
        sendError(res, 'Trip name cannot be empty', 400);
        return;
      }
      trip.name = cleanName;
    }

    if (typeof body.destination === 'string') {
      const cleanDest = body.destination.trim();
      if (!cleanDest) {
        sendError(res, 'Destination cannot be empty', 400);
        return;
      }
      trip.destination = cleanDest;
    }

    if (typeof body.startCity === 'string' && body.startCity.trim()) {
      trip.startCity = body.startCity.trim();
    }
    if (typeof body.startDate === 'string' && body.startDate.trim()) {
      trip.startDate = body.startDate.trim();
    }
    if (typeof body.endDate === 'string' && body.endDate.trim()) {
      trip.endDate = body.endDate.trim();
    }
    if (body.durationDays !== undefined) {
      const dur = Number(body.durationDays);
      if (!Number.isNaN(dur) && dur >= 1) {
        trip.durationDays = Math.floor(dur);
      }
    }
    if (body.budgetPerPerson !== undefined) {
      const budget = Number(body.budgetPerPerson);
      if (!Number.isNaN(budget) && budget >= 0) {
        trip.budgetPerPerson = budget;
      }
    }
    if (body.maxMembers !== undefined) {
      const nextMax = Math.floor(Number(body.maxMembers));
      if (Number.isNaN(nextMax) || nextMax < Math.max(2, trip.members.length)) {
        sendError(
          res,
          `Maximum group capacity must be at least ${Math.max(2, trip.members.length)} (current joined members)`,
          400
        );
        return;
      }
      trip.maxMembers = nextMax;
      trip.spotsLeft = Math.max(0, nextMax - trip.members.length);
    }

    if (typeof body.description === 'string' && body.description.trim()) {
      trip.description = body.description.trim();
    }
    if (typeof body.tripType === 'string' && body.tripType.trim()) {
      trip.tripType = body.tripType.trim();
    }
    if (typeof body.travelStyle === 'string' && body.travelStyle.trim()) {
      trip.travelStyle = body.travelStyle.trim();
    }
    if (['easy', 'medium', 'hard'].includes(body.difficulty)) {
      trip.difficulty = body.difficulty;
    }
    if (['public', 'private'].includes(body.roomType)) {
      trip.roomType = body.roomType;
    }
    if (['open', 'full', 'closed', 'draft'].includes(body.status)) {
      trip.status = body.status;
    }

    if (Array.isArray(body.preferences)) {
      trip.preferences = body.preferences.map((p: unknown) => String(p).trim()).filter(Boolean);
      if (!Array.isArray(body.highlights)) {
        trip.highlights = trip.preferences;
      }
    }
    if (Array.isArray(body.highlights)) {
      trip.highlights = body.highlights.map((h: unknown) => String(h).trim()).filter(Boolean);
    }
    if (Array.isArray(body.inclusions)) {
      trip.inclusions = body.inclusions.map((i: unknown) => String(i).trim()).filter(Boolean);
    }
    if (Array.isArray(body.rules)) {
      trip.rules = body.rules.map((r: unknown) => String(r).trim()).filter(Boolean);
    }
    if (Array.isArray(body.languages)) {
      trip.languages = body.languages.map((l: unknown) => String(l).trim()).filter(Boolean);
    }
    if (Array.isArray(body.itinerary)) {
      trip.itinerary = sanitizeItinerary(body.itinerary);
    }
    if (body.contactInformation && typeof body.contactInformation === 'object') {
      (trip as any).contactInformation = {
        email: typeof body.contactInformation.email === 'string' ? body.contactInformation.email.trim() : undefined,
        phone: typeof body.contactInformation.phone === 'string' ? body.contactInformation.phone.trim() : undefined,
      };
    }

    if (Array.isArray(body.galleryImages) || typeof body.coverImageUrl === 'string') {
      const rawGallery: string[] = Array.isArray(body.galleryImages)
        ? Array.from(
            new Set<string>(
              body.galleryImages
                .map((u: unknown) => (typeof u === 'string' ? u.trim() : ''))
                .filter((u: string): u is string => Boolean(u))
            )
          )
        : Array.isArray(trip.galleryImages)
          ? [...trip.galleryImages]
          : [];
      const nextGallery = await Promise.all(
        rawGallery.map((g: string) =>
          persistDataUriToMediaAsset(g, { req, source: 'upload', uploadedBy: req.user!.id })
        )
      );

      const rawIncomingCover =
        typeof body.coverImageUrl === 'string' ? body.coverImageUrl.trim() : trip.coverImageUrl;
      const incomingCover = rawIncomingCover
        ? await persistDataUriToMediaAsset(rawIncomingCover, {
            req,
            source: 'upload',
            uploadedBy: req.user!.id,
          })
        : '';

      const resolvedCover = incomingCover || nextGallery[0] || '';
      trip.coverImageUrl = resolvedCover;
      trip.galleryImages = resolvedCover
        ? Array.from(new Set([resolvedCover, ...nextGallery]))
        : nextGallery;
    }

    await trip.save();

    sendSuccess(res, trip, 'Trip updated successfully');
  } catch (error) {
    next(error);
  }
};

export const deleteTrip = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const { id } = req.params;
    const trip = await Trip.findOne({ id });

    if (!trip) {
      sendError(res, 'Trip not found', 404);
      return;
    }

    if (trip.leader.id !== req.user.id && req.user.role !== 'admin' && req.user.role !== 'superadmin') {
      sendError(res, 'Only the trip leader can delete this trip', 403);
      return;
    }

    const otherMembers = (trip.members || []).filter((m) => m.id !== trip.leader.id);
    if (otherMembers.length > 0) {
      const baseTs = Date.now();
      await Notification.insertMany(
        otherMembers.map((member, idx) => ({
          id: `notif_${baseTs}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
          userId: member.id,
          type: 'trip_invite',
          title: 'Trip Cancelled by Leader',
          message: `The trip "${trip.name}" was cancelled by the trip leader.`,
          timestamp: 'Just now',
          read: false,
          link: '/app/trips',
        }))
      );
    }

    await Promise.all([
      Trip.deleteOne({ id }),
      JoinRequest.deleteMany({ tripId: id }),
      Message.deleteMany({ tripId: id }),
    ]);

    sendSuccess(res, null, 'Trip cancelled and removed');
  } catch (error) {
    next(error);
  }
};

export const transferTripLeadershipHandler = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const { id } = req.params;
    const { newLeaderId } = req.body || {};
    const { transferTripLeadership, AccountDeletionError } = await import(
      '../services/accountDeletionService.js'
    );

    try {
      const updatedTrip = await transferTripLeadership(req.user, id, newLeaderId);
      sendSuccess(
        res,
        { trip: updatedTrip },
        `Trip leadership transferred to ${updatedTrip.leader.name}`
      );
    } catch (err: any) {
      if (err instanceof AccountDeletionError) {
        sendError(res, err.message, err.statusCode);
        return;
      }
      throw err;
    }
  } catch (error) {
    next(error);
  }
};

export const updateRoomType = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const { id } = req.params;
    const { roomType } = req.body;

    if (!['public', 'private'].includes(roomType)) {
      sendError(res, 'Invalid roomType. Must be public or private.', 400);
      return;
    }

    const trip = await Trip.findOne({ id });
    if (!trip) {
      sendError(res, 'Trip not found', 404);
      return;
    }

    if (trip.leader.id !== req.user.id && req.user.role !== 'admin') {
      sendError(res, 'Only the trip leader can alter visibility', 403);
      return;
    }

    trip.roomType = roomType;
    await trip.save();

    sendSuccess(res, { roomType: trip.roomType }, `Trip visibility set to ${roomType}`);
  } catch (error) {
    next(error);
  }
};

export const requestJoinTrip = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const { id } = req.params;
    const { message, budget, travelStyle, languages } = req.body;

    const trip = await Trip.findOne({ id });
    if (!trip) {
      sendError(res, 'Trip not found', 404);
      return;
    }

    if (trip.roomType === 'private') {
      sendError(res, 'This trip is private and requires an invitation to join', 403);
      return;
    }

    if (trip.status !== 'open') {
      sendError(res, 'This trip is no longer open for new joins', 409);
      return;
    }

    // Check if user is the trip leader
    if (trip.leader && trip.leader.id === req.user!.id) {
      sendError(res, 'You are the trip leader and cannot submit a join request to your own trip', 400);
      return;
    }

    // Safety check: prevent join request if an active block exists between applicant and trip leader
    if (trip.leader && trip.leader.id) {
      const activeBlock = await UserBlock.findOne({
        $or: [
          { blockerId: trip.leader.id, blockedUserId: req.user.id },
          { blockerId: req.user.id, blockedUserId: trip.leader.id },
        ],
      });

      if (activeBlock) {
        sendError(res, 'Unable to request to join this trip due to an active user block.', 403);
        return;
      }
    }

    // Check if user is already a member
    if (trip.members.some((m) => m.id === req.user!.id)) {
      sendError(res, 'You are already a member of this trip', 409);
      return;
    }

    // Check if user already has a pending or accepted join request
    const existingReq = await JoinRequest.findOne({
      tripId: id,
      userId: req.user.id,
      status: { $in: ['pending', 'accepted'] },
    });

    if (existingReq) {
      sendError(res, 'You already have an active join request for this trip', 409);
      return;
    }

    // Create join request
    const joinReq = new JoinRequest({
      id: `req_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      tripId: id,
      userId: req.user.id,
      user: {
        id: req.user.id,
        name: req.user.name,
        avatarUrl: req.user.avatarUrl,
        city: req.user.city,
        location: [req.user.city, req.user.country].filter(Boolean).join(', ') || 'Not specified',
        travelStyle: travelStyle || req.user.travelStyle || 'Solo',
        languages: languages || req.user.languages.join(', ') || 'English, Hindi',
        budget: budget || 'Flexible',
      },
      message: message || `Hi! I would love to join your ${trip.name} trip!`,
      status: 'pending',
    });

    await joinReq.save();

    // Create notification for trip leader
    await Notification.create({
      id: `notif_${Date.now()}`,
      userId: trip.leader.id,
      type: 'join_request',
      title: `${req.user.name} wants to join`,
      message: `${trip.name}: ${message || 'Review this request in your Trip Leader Console.'}`,
      timestamp: 'Just now',
      read: false,
      link: `/app/trips/${trip.id}/requests`,
    });

    sendSuccess(res, joinReq, 'Join request submitted to trip leader', 201);
  } catch (error) {
    next(error);
  }
};

export const getTripJoinRequests = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const { id } = req.params;
    const trip = await Trip.findOne({ id });

    if (!trip) {
      sendError(res, 'Trip not found', 404);
      return;
    }

    if (trip.leader.id !== req.user.id && req.user.role !== 'admin') {
      sendError(res, 'Only the trip leader can view join requests', 403);
      return;
    }

    const requests = await JoinRequest.find({ tripId: id }).sort({ createdAt: -1 });
    sendSuccess(res, requests);
  } catch (error) {
    next(error);
  }
};

export const acceptJoinRequest = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const { id, requestId } = req.params;
    const trip = await Trip.findOne({ id });

    if (!trip) {
      sendError(res, 'Trip not found', 404);
      return;
    }

    if (trip.leader.id !== req.user.id && req.user.role !== 'admin' && req.user.role !== 'superadmin') {
      sendError(res, 'Only the trip leader can approve requests', 403);
      return;
    }

    if (trip.status === 'closed') {
      sendError(res, 'This trip is closed and cannot accept new participants', 409);
      return;
    }

    const now = new Date();
    if (trip.endDate) {
      const tripEndDate = new Date(trip.endDate);
      if (!isNaN(tripEndDate.getTime())) {
        const tripEndDeadline = new Date(tripEndDate.getTime() + 24 * 60 * 60 * 1000);
        if (tripEndDeadline <= now) {
          sendError(res, 'Cannot approve request: this trip has already completed', 409);
          return;
        }
      }
    }

    const isObjectId = /^[0-9a-fA-F]{24}$/.test(requestId);
    const joinReq = await JoinRequest.findOne({
      tripId: id,
      $or: [
        { id: requestId },
        ...(isObjectId ? [{ _id: requestId }] : []),
        { userId: requestId, status: 'pending' },
        { 'user.id': requestId, status: 'pending' },
      ],
    });
    if (!joinReq) {
      sendError(res, 'Join request not found', 404);
      return;
    }

    if (joinReq.status === 'accepted' || joinReq.status === 'approved') {
      sendError(res, 'Request has already been accepted', 409);
      return;
    }

    const applicantId = joinReq.userId || joinReq.user.id;
    if (trip.members.some((m) => m.id === applicantId)) {
      sendError(res, 'Applicant is already a confirmed participant in this trip', 409);
      return;
    }

    // Atomic check-and-push to prevent race conditions and overbooking
    const updatedTrip = await Trip.findOneAndUpdate(
      {
        id,
        'members.id': { $ne: applicantId },
        $expr: { $lt: [{ $size: '$members' }, '$maxMembers'] },
      },
      {
        $push: {
          members: {
            id: applicantId,
            name: joinReq.user.name,
            avatarUrl: joinReq.user.avatarUrl || '',
            role: 'Member',
            city: joinReq.user.city || 'Traveler',
          },
        },
      },
      { new: true }
    );

    // If trip was not updated because capacity was full
    if (!updatedTrip) {
      sendError(res, 'This trip has reached maximum capacity', 409);
      return;
    }

    updatedTrip.spotsLeft = Math.max(0, updatedTrip.maxMembers - updatedTrip.members.length);
    if (updatedTrip.members.length >= updatedTrip.maxMembers && updatedTrip.status === 'open') {
      updatedTrip.status = 'full';
    }
    await updatedTrip.save();

    joinReq.status = 'approved';
    await joinReq.save();

    // 1. Create in-app notification for accepted applicant
    await Notification.create({
      id: `notif_${Date.now()}`,
      userId: applicantId,
      type: 'trip_invite',
      title: 'Your join request was accepted! 🎉',
      message: `${trip.leader.name} confirmed your spot in ${trip.name}. Welcome to the trip!`,
      timestamp: 'Just now',
      read: false,
      link: `/app/trips/${trip.id}?tab=chat`,
    });

    // 2. Announce in the Trip Room Chat
    try {
      await Message.create({
        id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        tripId: id,
        sender: {
          id: trip.leader.id,
          name: trip.leader.name,
          avatarUrl: trip.leader.avatarUrl || '',
        },
        text: `👋 Welcome ${joinReq.user.name} to the trip room!`,
        timestamp: 'Just now',
      });
    } catch (msgErr) {
      console.warn('[TripController] Non-fatal chat announcement error:', msgErr);
    }

    // 3. Dispatch transactional email to applicant
    try {
      const applicantUser = await User.findOne({
        $or: [{ id: applicantId }, ...(isObjectId ? [{ _id: applicantId }] : [])],
      });
      const applicantEmail = applicantUser?.email || (joinReq as any).email;
      if (applicantEmail && applicantEmail.includes('@')) {
        sendTripAcceptedEmail(
          applicantEmail,
          joinReq.user.name || applicantUser?.name || 'Traveller',
          trip.name,
          trip.id,
          trip.leader.name
        ).catch((err) => {
          console.warn('[TripController] Failed to send acceptance email:', err);
        });
      }
    } catch (emailErr) {
      console.warn('[TripController] Non-fatal email error:', emailErr);
    }

    sendSuccess(res, { request: joinReq, trip: updatedTrip }, 'Applicant accepted into trip');
  } catch (error) {
    next(error);
  }
};

export const declineJoinRequest = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const { id, requestId } = req.params;
    const trip = await Trip.findOne({ id });

    if (!trip) {
      sendError(res, 'Trip not found', 404);
      return;
    }

    if (trip.leader.id !== req.user.id && req.user.role !== 'admin' && req.user.role !== 'superadmin') {
      sendError(res, 'Only the trip leader can decline requests', 403);
      return;
    }

    const isObjectId = /^[0-9a-fA-F]{24}$/.test(requestId);
    const joinReq = await JoinRequest.findOne({
      tripId: id,
      $or: [
        { id: requestId },
        ...(isObjectId ? [{ _id: requestId }] : []),
        { userId: requestId, status: 'pending' },
        { 'user.id': requestId, status: 'pending' },
      ],
    });
    if (!joinReq) {
      sendError(res, 'Join request not found', 404);
      return;
    }

    joinReq.status = 'rejected';
    await joinReq.save();

    const applicantId = joinReq.userId || joinReq.user.id;

    // Send notification to applicant
    await Notification.create({
      id: `notif_${Date.now()}`,
      userId: applicantId,
      type: 'trip_update',
      title: 'Join request update',
      message: `Your request to join "${trip.name}" was declined by the trip leader.`,
      timestamp: 'Just now',
      read: false,
      link: `/trips`,
    });

    sendSuccess(res, joinReq, 'Join request declined');
  } catch (error) {
    next(error);
  }
};

export const cancelJoinRequest = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthenticated', 401);
      return;
    }

    const { id, requestId } = req.params;
    const joinReq = await JoinRequest.findOne({
      $or: [{ id: requestId }, { _id: requestId.match(/^[0-9a-fA-F]{24}$/) ? requestId : null }],
      tripId: id,
    });

    if (!joinReq) {
      sendError(res, 'Join request not found', 404);
      return;
    }

    const isOwner = joinReq.userId === req.user.id;
    const isAdmin = ['admin', 'superadmin'].includes(req.user.role as any);

    if (!isOwner && !isAdmin) {
      sendError(res, 'You can only cancel or withdraw your own join requests', 403);
      return;
    }

    const previousStatus = joinReq.status;
    joinReq.status = 'withdrawn';
    await joinReq.save();

    // If it was approved, remove applicant from members
    if (previousStatus === 'approved' || previousStatus === 'accepted') {
      const updatedTrip = await Trip.findOneAndUpdate(
        { id },
        { $pull: { members: { id: joinReq.userId } } },
        { new: true }
      );
      if (updatedTrip) {
        updatedTrip.spotsLeft = Math.max(0, updatedTrip.maxMembers - updatedTrip.members.length);
        if (updatedTrip.status === 'full' && updatedTrip.members.length < updatedTrip.maxMembers) {
          updatedTrip.status = 'open';
        }
        await updatedTrip.save();
      }
    }

    sendSuccess(res, joinReq, 'Join request withdrawn');
  } catch (error) {
    next(error);
  }
};

