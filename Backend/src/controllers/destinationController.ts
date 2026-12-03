import { Request, Response, NextFunction } from 'express';
import { Destination } from '../models/Destination.js';
import { sendSuccess, sendError } from '../utils/response.js';
import { AuthRequest } from '../middleware/auth.js';
import { escapeRegex } from '../utils/regex.js';

export const getDestinations = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { category, search, q, sortBy = 'popular', page = '1', limit = '12' } =
      req.query as Record<string, string>;

    const query: any = req.user
      ? { $or: [{ isPublic: true }, { 'createdBy.id': req.user.id }] }
      : { isPublic: true };

    if (category && category !== 'All') {
      query.$and = query.$and || [];
      if (category === 'Hidden Spots') {
        query.$and.push({ $or: [{ isHiddenSpot: true }, { category: 'Hidden Spots' }] });
      } else {
        query.$and.push({ category });
      }
    }

    const searchTerm = (search || q || '').trim();
    if (searchTerm) {
      const regex = new RegExp(escapeRegex(searchTerm), 'i');
      query.$and = query.$and || [];
      query.$and.push({
        $or: [
          { name: regex },
          { state: regex },
          { shortDescription: regex },
          { tags: regex },
        ],
      });
    }

    let sort: any = { rating: -1, createdAt: -1 };
    if (sortBy === 'newest') sort = { createdAt: -1 };
    else if (sortBy === 'rating') sort = { rating: -1 };

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 12));
    const skip = (pageNum - 1) * limitNum;

    const [destinations, total] = await Promise.all([
      Destination.find(query)
        .select('-__v -longDescription -galleryImages')
        .sort(sort)
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Destination.countDocuments(query),
    ]);

    if (!req.user) {
      res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=120, stale-while-revalidate=300');
    }

    sendSuccess(res, destinations, 'Destinations retrieved successfully', 200, {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.ceil(total / limitNum),
      hasMore: skip + destinations.length < total,
    });
  } catch (error) {
    next(error);
  }
};

export const getDestinationBySlug = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { slug } = req.params;
    const destination = await Destination.findOne({
      $or: [{ slug }, { id: slug }],
    });

    if (!destination) {
      sendError(res, 'Destination not found', 404);
      return;
    }

    if (destination.isPublic === false && (!req.user || destination.createdBy?.id !== req.user.id)) {
      sendError(res, 'This place is currently private', 403);
      return;
    }

    sendSuccess(res, destination);
  } catch (error) {
    next(error);
  }
};

export const createDestination = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const shortDescription =
      typeof body.shortDescription === 'string' ? body.shortDescription.trim() : '';
    const state =
      typeof body.state === 'string' && body.state.trim() ? body.state.trim() : 'India';

    if (!name) {
      sendError(res, 'Place name is required', 400);
      return;
    }
    if (!shortDescription) {
      sendError(res, 'Short description is required', 400);
      return;
    }

    const timestamp = Date.now();
    const cleanName =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '') || `spot-${timestamp}`;
    const slug = `${cleanName}-${timestamp.toString().slice(-4)}`;

    const gallery = Array.isArray(body.galleryImages)
      ? body.galleryImages.filter((u: unknown) => typeof u === 'string' && u.trim().length > 0)
      : [];
    const primaryImage =
      (typeof body.imageUrl === 'string' && body.imageUrl.trim()) || gallery[0] || '';

    const category = body.category || 'Hidden Spots';
    const newDest = new Destination({
      ...body,
      name,
      state,
      shortDescription,
      longDescription:
        (typeof body.longDescription === 'string' && body.longDescription.trim()) ||
        shortDescription,
      category,
      imageUrl: primaryImage,
      galleryImages: primaryImage ? Array.from(new Set([primaryImage, ...gallery])) : gallery,
      isHiddenSpot: Boolean(body.isHiddenSpot || category === 'Hidden Spots'),
      id: `dest_${timestamp}`,
      slug,
      isPublic: body.isPublic !== false,
      createdBy: {
        id: req.user.id,
        name: req.user.name,
        avatarUrl: req.user.avatarUrl,
      },
    });

    await newDest.save();
    sendSuccess(res, newDest, 'Destination added successfully', 201);
  } catch (error) {
    next(error);
  }
};

export const updateDestinationVisibility = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const { id } = req.params;
    const destination = await Destination.findOne({ $or: [{ id }, { slug: id }] });
    if (!destination) {
      sendError(res, 'Destination not found', 404);
      return;
    }

    const isAdmin = req.user.role === 'admin' || req.user.role === 'superadmin';
    if (destination.createdBy?.id !== req.user.id && !isAdmin) {
      sendError(res, 'Only the creator can update visibility for this place', 403);
      return;
    }

    destination.isPublic = req.body?.isPublic !== false;
    await destination.save();
    sendSuccess(
      res,
      destination,
      destination.isPublic ? 'Location published publicly!' : 'Location set to private'
    );
  } catch (error) {
    next(error);
  }
};

