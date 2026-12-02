import express, { Express, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import path from 'path';
import mongoose from 'mongoose';
import { config } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { sendSuccess, sendError } from './utils/response.js';
import { MediaAsset } from './models/MediaAsset.js';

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
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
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

  // Serve static uploaded files from disk first, falling back to persistent MongoDB storage
  app.use(
    '/uploads',
    express.static(config.uploadDir, {
      setHeaders: (res) => {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('X-Content-Type-Options', 'nosniff');
      },
    })
  );

  app.get('/uploads/:filename', async (req: Request, res: Response, next) => {
    try {
      const filename = (req.params.filename || '').trim();
      if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
        sendError(res, 'Invalid filename format', 400);
        return;
      }

      const asset = await MediaAsset.findOne({ filename }).select('mimetype data size');
      if (!asset || !asset.data) {
        sendError(res, 'Uploaded file not found', 404);
        return;
      }

      res.setHeader('Content-Type', asset.mimetype || 'application/octet-stream');
      res.setHeader('Content-Length', String(asset.size || asset.data.length));
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(asset.data);
    } catch (error) {
      next(error);
    }
  });

  // Root endpoint for platform readiness / Render default health checks
  app.get('/', (req: Request, res: Response) => {
    const dbConnected = mongoose.connection.readyState === 1;
    sendSuccess(
      res,
      {
        service: 'TripzoBox API Server',
        status: dbConnected ? 'healthy' : 'starting',
        database: dbConnected ? 'connected' : 'connecting',
        timestamp: new Date().toISOString(),
      },
      'TripzoBox API Server Running'
    );
  });

  // Health check endpoint (Readiness: requires active database connection)
  app.get('/health', (req: Request, res: Response) => {
    const isDbConnected = mongoose.connection.readyState === 1;
    const dbStatusMap: Record<number, string> = {
      0: 'disconnected',
      1: 'connected',
      2: 'connecting',
      3: 'disconnecting',
    };
    const databaseStatus = dbStatusMap[mongoose.connection.readyState] || 'unknown';

    if (!isDbConnected) {
      res.status(503).json({
        success: false,
        message: 'TripzoBox API Server Degraded - Database not ready',
        data: {
          status: 'degraded',
          database: databaseStatus,
          timestamp: new Date().toISOString(),
        },
      });
      return;
    }

    sendSuccess(
      res,
      {
        status: 'healthy',
        database: 'connected',
        timestamp: new Date().toISOString(),
      },
      'TripzoBox API Server OK'
    );
  });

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
  apiV1.get('/health', (req: Request, res: Response) => {
    sendSuccess(res, { status: 'healthy', version: '1.0.0' }, 'TripzoBox API v1 Operational');
  });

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

