import { Router } from 'express';
import {
  getDestinations,
  getDestinationBySlug,
  createDestination,
  updateDestinationVisibility,
} from '../controllers/destinationController.js';
import { requireAuth, optionalAuth } from '../middleware/auth.js';

const router = Router();

router.get('/', optionalAuth, getDestinations);
router.get('/:slug', optionalAuth, getDestinationBySlug);
router.post('/', requireAuth, createDestination);
router.patch('/:id/visibility', requireAuth, updateDestinationVisibility);

export default router;

