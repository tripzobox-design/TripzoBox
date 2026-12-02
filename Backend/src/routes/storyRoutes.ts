import { Router } from 'express';
import {
  getStories,
  getStoryBySlug,
  createStory,
  updateStory,
  deleteStory,
  likeStory,
  getStoryComments,
  addStoryComment,
  deleteStoryComment,
} from '../controllers/storyController.js';
import { requireAuth, optionalAuth } from '../middleware/auth.js';

const router = Router();

router.get('/', optionalAuth, getStories);
router.get('/:slug', optionalAuth, getStoryBySlug);
router.post('/', requireAuth, createStory);
router.put('/:id', requireAuth, updateStory);
router.delete('/:id', requireAuth, deleteStory);
router.post('/:id/like', requireAuth, likeStory);
router.get('/:id/comments', optionalAuth, getStoryComments);
router.post('/:id/comments', requireAuth, addStoryComment);
router.delete('/:id/comments/:commentId', requireAuth, deleteStoryComment);

export default router;

