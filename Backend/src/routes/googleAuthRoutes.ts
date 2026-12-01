import { Router, Request, Response, NextFunction } from 'express';
import {
  googleOAuthInit,
  googleOAuthCallback,
  exchangeGoogleOAuthCode,
  handleOAuthRouteError,
} from '../controllers/authController.js';
import { rateLimiter } from '../middleware/rateLimiter.js';

const router = Router();

const googleOAuthBrowserLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many authentication attempts. Please try again after 15 minutes.',
  onLimitExceeded: (req, res, _retryAfter, message) => {
    handleOAuthRouteError(req, res, {
      code: 'rate_limited',
      message,
      statusCode: 429,
      mode: req.query.mode === 'reauth' ? 'reauth' : 'login',
      redirectPath: typeof req.query.redirect === 'string' ? req.query.redirect : undefined,
    });
  },
});

const googleOAuthApiLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many authentication attempts. Please try again after 15 minutes.',
});

router.get('/google', googleOAuthBrowserLimiter, googleOAuthInit);
router.get('/google/callback', googleOAuthBrowserLimiter, googleOAuthCallback);
router.post('/google/exchange', googleOAuthApiLimiter, exchangeGoogleOAuthCode);

// Ensure browser GET navigations to malformed /api/auth/google/* paths redirect to frontend login error UI
router.get('/google/*', (req: Request, res: Response) => {
  handleOAuthRouteError(req, res, {
    code: 'auth_failed',
    message: 'Invalid Google authentication endpoint. Please sign in again.',
    statusCode: 404,
  });
});

// Ensure unexpected errors on Google OAuth browser GET routes redirect to frontend instead of exposing backend errors
router.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    return next(err);
  }
  if (req.method === 'GET' && req.path.startsWith('/google')) {
    handleOAuthRouteError(req, res, {
      code: 'auth_failed',
      message: 'Unable to complete Google authentication. Please try again.',
      statusCode: 500,
    });
    return;
  }
  return next(err);
});

export default router;

