import express, { Express, Request, Response } from 'express';
import compression from 'compression';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { config } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { sendSuccess, sendError } from './utils/response.js';
import { MediaAsset } from './models/MediaAsset.js';
import { Destination } from './models/Destination.js';
import { Trip } from './models/Trip.js';
import { User } from './models/User.js';
import { serveInlineDataUriImage } from './utils/inlineMedia.js';
import {
  buildImageVariant,
  getVariantCachePath,
  parseVariantQuery,
  readCachedVariant,
} from './utils/imageOptimizer.js';

// Route imports
import authRoutes from './routes/authRoutes.js';
import tripRoutes from './routes/tripRoutes.js';
import destinationRoutes from './routes/destinationRoutes.js';
import diaryRoutes from './routes/diaryRoutes.js';
import storyRoutes from './routes/storyRoutes.js';
import messageRoutes from './routes/messageRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import userRoutes from './routes/userRoutes.js';
import vaultRoutes from './routes/vaultRoutes.js';
import uploadRoutes from './routes/uploadRoutes.js';
import safetyRoutes from './routes/safetyRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import contentRoutes from './routes/contentRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import reviewRoutes from './routes/reviewRoutes.js';
import googleAuthRoutes from './routes/googleAuthRoutes.js';
import configRoutes from './routes/configRoutes.js';

export const createApp = (): Express => {
  const app = express();

  // Trust proxy for rate limiting behind reverse proxies (Nginx, Render, etc.)
  app.set('trust proxy', 1);

  // Security headers (Allow cross-origin resource sharing for static files / uploads)
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  // CORS configuration (Supporting Frontend, Admin Panel, Cloudflare Workers/Pages, and Production domains)
  const allowedOrigins = [
    config.frontendUrl,
    config.adminUrl,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5174',
    'https://tripzobox.com',
    'https://admin.tripzobox.com',
    'https://tripzobox.tripzobox.workers.dev',
  ].filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (mobile apps, curl, server-to-server)
        if (!origin) return callback(null, true);
        if (
          allowedOrigins.includes(origin) ||
          origin.includes('tripzobox') ||
          origin.endsWith('.tripzobox.com') ||
          origin.endsWith('.workers.dev') ||
          origin.endsWith('.pages.dev') ||
          origin.endsWith('.vercel.app') ||
          origin.endsWith('.netlify.app') ||
          origin.startsWith('http://localhost:') ||
          origin.startsWith('http://127.0.0.1:')
        ) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      maxAge: 86400,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
    })
  );

  // Compress API JSON, SVG, and text responses (skip already-compressed binary uploads)
  app.use(
    compression({
      level: 6,
      threshold: 1024,
      filter: (req, res) => {
        if (req.path.startsWith('/uploads/')) return false;
        return compression.filter(req, res);
      },
    })
  );

  // Request logging
  if (config.nodeEnv !== 'test') {
    app.use(morgan(config.nodeEnv === 'development' ? 'dev' : 'combined'));
  }

  // Parsers
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.use(cookieParser(config.cookieSecret));

  const MIME_BY_EXT: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.pdf': 'application/pdf',
  };

  const stripImgExt = (raw: string) => raw.trim().replace(/\.(?:webp|jpg|jpeg|png)$/i, '');

  // Serve compressed cached image variants for legacy inline Base64 data URIs stored on existing Atlas docs
  app.get('/uploads/inline/destination/:id', async (req: Request, res: Response, next) => {
    try {
      const destId = stripImgExt(req.params.id || '');
      if (!destId) {
        sendError(res, 'Destination ID required', 400);
        return;
      }
      const dest = await Destination.findOne({ $or: [{ id: destId }, { slug: destId }] })
        .select('imageUrl galleryImages createdBy.avatarUrl isPublic')
        .lean();
      if (!dest || dest.isPublic === false) {
        sendError(res, 'Image not found', 404);
        return;
      }
      const field = String(req.query.field || 'image');
      let targetVal: unknown = dest.imageUrl;
      if (field === 'avatar') {
        targetVal = dest.createdBy?.avatarUrl;
      } else if (field === 'gallery') {
        const idx = Math.max(0, parseInt(String(req.query.idx || '0'), 10) || 0);
        targetVal = dest.galleryImages?.[idx];
      }
      if (await serveInlineDataUriImage(req, res, `dest_${destId}_${field}`, targetVal, 800)) {
        return;
      }
      if (typeof targetVal === 'string' && targetVal.trim() && !targetVal.trim().startsWith('data:')) {
        res.redirect(302, targetVal.trim());
        return;
      }
      sendError(res, 'Image not found', 404);
    } catch (error) {
      next(error);
    }
  });

  app.get('/uploads/inline/trip/:id', async (req: Request, res: Response, next) => {
    try {
      const tripId = stripImgExt(req.params.id || '');
      if (!tripId) {
        sendError(res, 'Trip ID required', 400);
        return;
      }
      const trip = await Trip.findOne({ id: tripId })
        .select('coverImageUrl galleryImages leader.avatarUrl roomType')
        .lean();
      if (!trip) {
        sendError(res, 'Image not found', 404);
        return;
      }
      const field = String(req.query.field || 'cover');
      const idx = Math.max(0, parseInt(String(req.query.idx || '0'), 10) || 0);
      let targetVal: unknown = trip.coverImageUrl || trip.galleryImages?.[0];
      if (field === 'leader') {
        targetVal = trip.leader?.avatarUrl;
      } else if (field === 'gallery') {
        targetVal = trip.galleryImages?.[idx] || trip.coverImageUrl;
      }
      const defaultW = field === 'leader' ? 240 : 800;
      if (await serveInlineDataUriImage(req, res, `trip_${tripId}_${field}_${idx}`, targetVal, defaultW)) {
        return;
      }
      if (typeof targetVal === 'string' && targetVal.trim() && !targetVal.trim().startsWith('data:')) {
        res.redirect(302, targetVal.trim());
        return;
      }
      sendError(res, 'Image not found', 404);
    } catch (error) {
      next(error);
    }
  });

  app.get('/uploads/inline/user/:id', async (req: Request, res: Response, next) => {
    try {
      const userId = stripImgExt(req.params.id || '');
      if (!userId) {
        sendError(res, 'User ID required', 400);
        return;
      }
      const u = await User.findOne({ id: userId, isDeleted: { $ne: true } })
        .select('avatarUrl')
        .lean();
      if (!u || !u.avatarUrl) {
        sendError(res, 'Avatar not found', 404);
        return;
      }
      if (await serveInlineDataUriImage(req, res, `user_${userId}`, u.avatarUrl, 240)) {
        return;
      }
      if (!u.avatarUrl.startsWith('data:')) {
        res.redirect(302, u.avatarUrl);
        return;
      }
      sendError(res, 'Avatar not found', 404);
    } catch (error) {
      next(error);
    }
  });

  const applyPdfViewingHeaders = (res: Response) => {
    res.removeHeader('X-Frame-Options');
    res.setHeader(
      'Content-Security-Policy',
      "frame-ancestors 'self' https://tripzobox.com https://www.tripzobox.com https://*.tripzobox.com https://*.workers.dev http://localhost:* http://127.0.0.1:*"
    );
    res.setHeader('Content-Disposition', 'inline');
  };

  // Serve responsive/compressed image variants on demand (?w=400&fmt=webp&q=78) or disk static assets
  const staticUploadsMiddleware = express.static(config.uploadDir, {
    maxAge: '365d',
    immutable: true,
    setHeaders: (res, filePath) => {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (path.extname(filePath || '').toLowerCase() === '.pdf') {
        applyPdfViewingHeaders(res);
      }
    },
  });

  app.use('/uploads', (req: Request, res: Response, next) => {
    const ext = path.extname(req.path || '').toLowerCase();
    if (ext === '.pdf' || ext === '.gif') {
      staticUploadsMiddleware(req, res, next);
      return;
    }
    const { width, format } = parseVariantQuery(req.query, String(req.headers.accept || ''));
    if (width > 0 || format) {
      next();
      return;
    }
    staticUploadsMiddleware(req, res, next);
  });

  app.get('/uploads/:filename', async (req: Request, res: Response, next) => {
    try {
      const filename = (req.params.filename || '').trim();
      if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
        sendError(res, 'Invalid filename format', 400);
        return;
      }

      const ext = path.extname(filename).toLowerCase();
      const supportsTransforms = ext !== '.pdf' && ext !== '.gif';
      const { width, quality, format } = supportsTransforms
        ? parseVariantQuery(req.query, String(req.headers.accept || ''))
        : { width: 0, quality: 78, format: null };
      const isVariantRequest = supportsTransforms && (width > 0 || format !== null);
      const diskPath = path.join(config.uploadDir, filename);

      // 1. Serve cached resized/transcoded variant directly from disk if available
      if (isVariantRequest) {
        const inferredMime = MIME_BY_EXT[ext] || '';
        const cacheFmt =
          format ||
          (inferredMime === 'image/webp'
            ? 'webp'
            : inferredMime === 'image/png'
              ? 'png'
              : inferredMime === 'image/jpeg'
                ? 'jpeg'
                : 'webp');
        const cachePath = getVariantCachePath(config.uploadDir, filename, width, quality, cacheFmt);
        const cached = await readCachedVariant(cachePath);
        if (cached) {
          const variantEtag = `W/"tbv-${filename}-${width}-${quality}-${cacheFmt}-${cached.buffer.length}"`;
          if (req.headers['if-none-match'] === variantEtag) {
            res.status(304).end();
            return;
          }
          if (String(req.query.fmt || '').toLowerCase() === 'auto') {
            res.setHeader('Vary', 'Accept');
          }
          res.setHeader('Content-Type', `image/${cacheFmt}`);
          res.setHeader('Content-Length', String(cached.buffer.length));
          res.setHeader('ETag', variantEtag);
          res.setHeader('Last-Modified', cached.mtime.toUTCString());
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.status(200).send(cached.buffer);
          return;
        }
      }

      // 2. For variant requests with an existing local file, avoid MongoDB round-trip completely
      if (isVariantRequest) {
        try {
          const diskStat = await fs.promises.stat(diskPath);
          if (diskStat.isFile()) {
            const ext = path.extname(filename).toLowerCase();
            const sourceMime = MIME_BY_EXT[ext] || 'application/octet-stream';
            const sourceBuffer = await fs.promises.readFile(diskPath);
            const targetFmt =
              format ||
              (sourceMime === 'image/webp'
                ? 'webp'
                : sourceMime === 'image/png'
                  ? 'png'
                  : 'jpeg');
            const cachePath = getVariantCachePath(config.uploadDir, filename, width, quality, targetFmt);
            const variant = await buildImageVariant(sourceBuffer, sourceMime, {
              width,
              quality,
              format,
              cachePath,
              allowDiskCache: true,
            });
            const variantEtag = `W/"tbv-${filename}-${width}-${quality}-${targetFmt}-${variant.buffer.length}"`;
            if (String(req.query.fmt || '').toLowerCase() === 'auto') {
              res.setHeader('Vary', 'Accept');
            }
            res.setHeader('Content-Type', variant.mimetype);
            res.setHeader('Content-Length', String(variant.buffer.length));
            res.setHeader('ETag', variantEtag);
            res.setHeader('Last-Modified', diskStat.mtime.toUTCString());
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.status(200).send(variant.buffer);
            return;
          }
        } catch {
          // Fall through to MongoDB lookup if disk copy is missing (e.g., Render restart or vault asset)
        }
      }

      // 3. Conditional check using light metadata projection before transferring multi-MB Buffer from Atlas
      const meta = await MediaAsset.findOne({ filename })
        .select('mimetype size source updatedAt createdAt')
        .lean();
      if (!meta) {
        sendError(res, 'Uploaded file not found', 404);
        return;
      }

      const rawEtag = `W/"tb-${filename}-${meta.size || 0}"`;
      if (!isVariantRequest && req.headers['if-none-match'] === rawEtag) {
        res.status(304).end();
        return;
      }

      const asset = await MediaAsset.findOne({ filename }).select('mimetype data size source updatedAt createdAt').lean();
      if (!asset || !asset.data) {
        sendError(res, 'Uploaded file not found', 404);
        return;
      }

      const rawBuffer = Buffer.isBuffer(asset.data) ? asset.data : Buffer.from((asset.data as any).buffer || asset.data);
      const lastModified = new Date(asset.updatedAt || asset.createdAt || Date.now()).toUTCString();

      // Re-warm local disk cache in background for non-vault assets after container restarts
      if (asset.source !== 'vault') {
        fs.promises
          .mkdir(config.uploadDir, { recursive: true })
          .then(() => fs.promises.writeFile(diskPath, rawBuffer))
          .catch(() => {});
      }

      const cacheHeader =
        asset.source === 'vault'
          ? 'private, max-age=3600'
          : 'public, max-age=31536000, immutable';

      if (isVariantRequest) {
        const targetFmt =
          format ||
          (asset.mimetype === 'image/webp'
            ? 'webp'
            : asset.mimetype === 'image/png'
              ? 'png'
              : 'jpeg');
        const cachePath = getVariantCachePath(config.uploadDir, filename, width, quality, targetFmt);
        const variant = await buildImageVariant(rawBuffer, asset.mimetype || 'application/octet-stream', {
          width,
          quality,
          format,
          cachePath,
          allowDiskCache: asset.source !== 'vault',
        });
        const variantEtag = `W/"tbv-${filename}-${width}-${quality}-${targetFmt}-${variant.buffer.length}"`;
        if (String(req.query.fmt || '').toLowerCase() === 'auto') {
          res.setHeader('Vary', 'Accept');
        }
        res.setHeader('Content-Type', variant.mimetype);
        res.setHeader('Content-Length', String(variant.buffer.length));
        res.setHeader('ETag', variantEtag);
        res.setHeader('Last-Modified', lastModified);
        res.setHeader('Cache-Control', cacheHeader);
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.status(200).send(variant.buffer);
        return;
      }

      res.setHeader('Content-Type', asset.mimetype || 'application/octet-stream');
      res.setHeader('Content-Length', String(asset.size || rawBuffer.length));
      res.setHeader('ETag', rawEtag);
      res.setHeader('Last-Modified', lastModified);
      res.setHeader('Cache-Control', cacheHeader);
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (asset.mimetype === 'application/pdf' || ext === '.pdf') {
        applyPdfViewingHeaders(res);
      }
      res.status(200).send(rawBuffer);
    } catch (error) {
      next(error);
    }
  });

  const buildHealthSnapshot = () => {
    const isDbConnected = mongoose.connection.readyState === 1;
    const dbStatusMap: Record<number, string> = {
      0: 'disconnected',
      1: 'connected',
      2: 'connecting',
      3: 'disconnecting',
    };
    const databaseStatus = dbStatusMap[mongoose.connection.readyState] || 'unknown';
    return {
      isDbConnected,
      databaseStatus,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  };

  // Root endpoint for platform readiness / Render default health checks
  app.get('/', (req: Request, res: Response) => {
    const { isDbConnected, databaseStatus, uptimeSeconds, timestamp } = buildHealthSnapshot();
    sendSuccess(
      res,
      {
        service: 'TripzoBox API Server',
        ready: isDbConnected,
        status: isDbConnected ? 'healthy' : 'starting',
        database: databaseStatus,
        uptimeSeconds,
        timestamp,
      },
      'TripzoBox API Server Running'
    );
  });

  // Health check endpoint (Readiness: verifies active MongoDB connection and ping)
  const respondHealth = async (req: Request, res: Response) => {
    const { isDbConnected, databaseStatus, uptimeSeconds, timestamp } = buildHealthSnapshot();

    if (!isDbConnected) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(503).json({
        success: false,
        message: 'TripzoBox API Server Degraded - Database not ready',
        data: {
          ready: false,
          status: 'degraded',
          database: databaseStatus,
          uptimeSeconds,
          version: '1.0.0',
          timestamp,
        },
      });
      return;
    }

    // Verify actual MongoDB responsiveness (bounded so health probes never hang)
    if (typeof mongoose.connection.db?.admin === 'function') {
      let pingTimer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          mongoose.connection.db.admin().ping(),
          new Promise((_, reject) => {
            pingTimer = setTimeout(() => reject(new Error('Database ping timeout')), 2500);
          }),
        ]);
      } catch {
        res.setHeader('Cache-Control', 'no-store');
        res.status(503).json({
          success: false,
          message: 'TripzoBox API Server Degraded - Database ping failed',
          data: {
            ready: false,
            status: 'degraded',
            database: 'unreachable',
            uptimeSeconds,
            version: '1.0.0',
            timestamp: new Date().toISOString(),
          },
        });
        return;
      } finally {
        if (pingTimer !== undefined) clearTimeout(pingTimer);
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(
      res,
      {
        ready: true,
        status: 'healthy',
        database: 'connected',
        uptimeSeconds,
        version: '1.0.0',
        timestamp,
      },
      'TripzoBox API Server OK'
    );
  };

  app.get('/health', respondHealth);

  // SEO Endpoints for crawlers querying API root
  app.get('/robots.txt', (req: Request, res: Response) => {
    res.type('text/plain');
    res.send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /admin/\nDisallow: /api/\nSitemap: https://tripzobox.com/sitemap.xml\n`);
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    res.type('application/xml');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://tripzobox.com/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>
  <url><loc>https://tripzobox.com/explore</loc><changefreq>daily</changefreq><priority>0.9</priority></url>
  <url><loc>https://tripzobox.com/trips</loc><changefreq>daily</changefreq><priority>0.9</priority></url>
  <url><loc>https://tripzobox.com/how-it-works</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>
  <url><loc>https://tripzobox.com/safety</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>
  <url><loc>https://tripzobox.com/about</loc><changefreq>monthly</changefreq><priority>0.7</priority></url>
  <url><loc>https://tripzobox.com/contact</loc><changefreq>monthly</changefreq><priority>0.7</priority></url>
  <url><loc>https://tripzobox.com/terms</loc><changefreq>monthly</changefreq><priority>0.5</priority></url>
  <url><loc>https://tripzobox.com/privacy</loc><changefreq>monthly</changefreq><priority>0.5</priority></url>
</urlset>`);
  });

  // Mount API v1 routes
  const apiV1 = express.Router();
  apiV1.get('/health', respondHealth);

  apiV1.use('/auth', authRoutes);
  apiV1.use('/trips', tripRoutes);
  apiV1.use('/destinations', destinationRoutes);
  apiV1.use('/diary', diaryRoutes);
  apiV1.use('/stories', storyRoutes);
  apiV1.use('/messages', messageRoutes);
  apiV1.use('/notifications', notificationRoutes);
  apiV1.use('/vault', vaultRoutes);
  apiV1.use('/upload', uploadRoutes);
  apiV1.use('/safety', safetyRoutes);
  apiV1.use('/admin', adminRoutes);
  apiV1.use('/content', contentRoutes);
  apiV1.use('/settings', settingsRoutes);
  apiV1.use('/config', configRoutes);
  apiV1.use('/reviews', reviewRoutes);
  apiV1.use('/users', userRoutes);

  app.use('/api/v1', apiV1);
  app.use('/api/auth', googleAuthRoutes);
  app.use('/api/config', configRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/reviews', reviewRoutes);
  app.use('/api/users', userRoutes);

  // 404 Route Not Found
  app.use('*', (req: Request, res: Response) => {
    sendError(res, `Cannot ${req.method} ${req.originalUrl} - Route not found`, 404);
  });

  // Global Centralized Error Handler
  app.use(errorHandler);

  return app;
};

