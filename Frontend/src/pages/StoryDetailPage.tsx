import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Heart,
  MessageSquare,
  Eye,
  Share2,
  Clock,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Camera,
  Send,
  Trash2,
  Loader2,
} from 'lucide-react';
import { useDiary } from '../context/DiaryContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { storiesApi, usersApi } from '../lib/api';
import { confirmAction } from '../lib/confirmAction';
import { Story, StoryComment } from '../types';
import { Button } from '../components/ui/Button';
import { Avatar } from '../components/ui/Avatar';
import { StoryCard } from '../components/feature/StoryCard';
import { SafeImage } from '../components/common/SafeImage';
import { StoryRichContent } from '../components/feature/StoryRichContent';

const formatViewsCount = (count?: number): string => {
  const views = Math.max(0, Math.floor(count ?? 0));
  if (views < 1000) return String(views);
  if (views < 1_000_000) {
    return `${(views / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return `${(views / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
};

const formatCommentTime = (iso?: string): string => {
  if (!iso) return 'Just now';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Just now';
  const diffMins = Math.floor((Date.now() - parsed.getTime()) / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHrs = Math.floor(diffMins / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  return parsed.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const StoryDetailPage: React.FC = () => {
  const { storySlug } = useParams<{ storySlug: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { stories, getStoryBySlug, updateStoryLocal } = useDiary();
  const { user, isLoggedIn, refreshUser } = useAuth();
  const { success, error: toastError } = useToast();

  const cachedStory = getStoryBySlug(storySlug || '');
  const [fetchedStory, setFetchedStory] = useState<Story | null>(null);
  const [isLoadingStory, setIsLoadingStory] = useState(!cachedStory);
  const story = fetchedStory || cachedStory;

  const [isFollowing, setIsFollowing] = useState(false);
  const [authorFollowerCount, setAuthorFollowerCount] = useState<number | null>(null);
  const [isFollowBusy, setIsFollowBusy] = useState(false);
  const [likesCount, setLikesCount] = useState(story?.likes ?? 0);
  const [hasLiked, setHasLiked] = useState(false);
  const [isFullStoryExpanded, setIsFullStoryExpanded] = useState(false);

  const [commentsList, setCommentsList] = useState<StoryComment[]>(
    Array.isArray(story?.commentsList) ? story.commentsList : []
  );
  const [commentText, setCommentText] = useState('');
  const [isPostingComment, setIsPostingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const commentsSectionRef = useRef<HTMLDivElement>(null);
  const commentInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let active = true;
    const slugOrId = storySlug || '';
    if (!slugOrId) return;

    setFetchedStory(null);
    setIsLoadingStory(!getStoryBySlug(slugOrId));

    storiesApi
      .getStoryBySlug(slugOrId)
      .then((serverStory) => {
        if (!active || !serverStory) return;
        setFetchedStory(serverStory);
        updateStoryLocal(serverStory.id || slugOrId, serverStory);
      })
      .catch(() => {
        // Keep cached story if available
      })
      .finally(() => {
        if (active) setIsLoadingStory(false);
      });

    return () => {
      active = false;
    };
  }, [storySlug]);

  useEffect(() => {
    if (!story) return;
    setLikesCount(story.likes ?? 0);
    setHasLiked(Boolean(user?.id && Array.isArray(story.likedBy) && story.likedBy.includes(user.id)));
    if (Array.isArray(story.commentsList)) {
      setCommentsList(story.commentsList);
    }
  }, [story?.id, story?.likes, story?.comments, story?.commentsList, story?.likedBy, user?.id]);

  const authorId = story?.author?.id || '';
  const isOwnStoryAuthor = Boolean(user?.id && authorId && user.id === authorId);

  useEffect(() => {
    if (!authorId) return;
    let active = true;
    usersApi
      .getFollowStatus(authorId)
      .then((res) => {
        if (!active || !res) return;
        setIsFollowing(Boolean(res.isFollowing));
        if (typeof res.followersCount === 'number') {
          setAuthorFollowerCount(res.followersCount);
        }
      })
      .catch(() => {
        // Keep current follow indicator cleanly if author is seed/unavailable
      });
    return () => {
      active = false;
    };
  }, [authorId, isLoggedIn, user?.id]);

  const handleFollowToggle = async () => {
    if (!story || !authorId) return;
    if (!isLoggedIn) {
      toastError('Please log in to follow travellers.');
      navigate(`/login?redirect=${encodeURIComponent(location.pathname)}`);
      return;
    }
    if (isOwnStoryAuthor || isFollowBusy) return;

    const currentlyFollowing = isFollowing;
    setIsFollowBusy(true);
    try {
      const res = currentlyFollowing
        ? await usersApi.unfollowUser(authorId)
        : await usersApi.followUser(authorId);
      setIsFollowing(Boolean(res?.isFollowing ?? !currentlyFollowing));
      if (typeof res?.followersCount === 'number') {
        setAuthorFollowerCount(res.followersCount);
      }
      void refreshUser();
      success(
        currentlyFollowing
          ? `Unfollowed ${story.author.name}`
          : `Following ${story.author.name}!`
      );
    } catch (err: any) {
      toastError(err?.message || 'Unable to update follow status. Please try again.');
    } finally {
      setIsFollowBusy(false);
    }
  };

  if (isLoadingStory && !story) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-3 text-text-muted">
        <Loader2 className="w-7 h-7 animate-spin text-primary" />
        <p className="text-sm font-medium">Loading travel story...</p>
      </div>
    );
  }

  if (!story) {
    return (
      <div className="py-20 text-center">
        <h2 className="font-heading font-bold text-2xl text-text">Story not found</h2>
        <Button variant="primary" onClick={() => navigate('/app/diary?tab=travel-stories')} className="mt-4">
          Browse All Stories
        </Button>
      </div>
    );
  }

  const handleLike = async () => {
    if (!isLoggedIn) {
      toastError('Please log in to like stories.');
      navigate(`/login?redirect=${encodeURIComponent(location.pathname)}`);
      return;
    }

    const nextLiked = !hasLiked;
    const optimisticCount = Math.max(0, likesCount + (nextLiked ? 1 : -1));
    setHasLiked(nextLiked);
    setLikesCount(optimisticCount);

    try {
      const res = await storiesApi.likeStory(story.id || story.slug);
      if (res && typeof res.likes === 'number') {
        setLikesCount(res.likes);
        setHasLiked(Boolean(res.liked));
        updateStoryLocal(story.id || story.slug, {
          likes: res.likes,
          likedBy: Array.isArray(res.likedBy) ? res.likedBy : story.likedBy,
        });
      }
      if (nextLiked) success('Liked this travel story!');
    } catch (err: any) {
      setHasLiked(!nextLiked);
      setLikesCount(likesCount);
      toastError(err?.message || 'Could not update like right now.');
    }
  };

  const handleShare = () => {
    navigator.clipboard?.writeText(window.location.href);
    success('Story link copied to clipboard!');
  };

  const scrollToComments = () => {
    commentsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => {
      commentInputRef.current?.focus();
    }, 250);
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentText.trim();
    if (!trimmed) {
      toastError('Please enter a comment before posting.');
      return;
    }
    if (!isLoggedIn) {
      toastError('Please log in to post a comment.');
      navigate(`/login?redirect=${encodeURIComponent(location.pathname)}`);
      return;
    }

    setIsPostingComment(true);
    try {
      const res = await storiesApi.addComment(story.id || story.slug, trimmed);
      const updatedComments: StoryComment[] = Array.isArray(res?.comments)
        ? res.comments
        : [...commentsList, res?.comment].filter(Boolean);
      const nextCount = typeof res?.commentsCount === 'number' ? res.commentsCount : updatedComments.length;
      setCommentsList(updatedComments);
      setCommentText('');
      updateStoryLocal(story.id || story.slug, {
        comments: nextCount,
        commentsList: updatedComments,
      });
      setFetchedStory((prev) =>
        prev ? { ...prev, comments: nextCount, commentsList: updatedComments } : prev
      );
      success('Comment posted!');
    } catch (err: any) {
      toastError(err?.message || 'Failed to post comment. Please try again.');
    } finally {
      setIsPostingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    const confirmed = await confirmAction('delete', 'comment');
    if (!confirmed) return;

    setDeletingCommentId(commentId);
    try {
      const res = await storiesApi.deleteComment(story.id || story.slug, commentId);
      const updatedComments: StoryComment[] = Array.isArray(res?.comments)
        ? res.comments
        : commentsList.filter((c) => c.id !== commentId);
      const nextCount = typeof res?.commentsCount === 'number' ? res.commentsCount : updatedComments.length;
      setCommentsList(updatedComments);
      updateStoryLocal(story.id || story.slug, {
        comments: nextCount,
        commentsList: updatedComments,
      });
      setFetchedStory((prev) =>
        prev ? { ...prev, comments: nextCount, commentsList: updatedComments } : prev
      );
      success('Comment removed.');
    } catch (err: any) {
      toastError(err?.message || 'Could not delete comment.');
    } finally {
      setDeletingCommentId(null);
    }
  };

  const commentsCountDisplay = commentsList.length > 0 ? commentsList.length : story.comments ?? 0;
  const displayedComments = [...commentsList].reverse();
  const otherStories = stories.filter((s) => s.id !== story.id).slice(0, 4);

  return (
    <div className="flex flex-col gap-6 text-left w-full max-w-7xl 2xl:max-w-[1536px] mx-auto px-4 sm:px-6 lg:px-8">
      {/* 1. TOP COVER BANNER (Matching Reference Screen 11) */}
      <div className="relative rounded-3xl overflow-hidden aspect-[21/9] min-h-[200px] max-h-[340px] w-full bg-gradient-to-br from-emerald-900 to-teal-800 shadow-float">
        {story.coverImageUrl ? (
          <SafeImage
            src={story.coverImageUrl}
            alt={story.title}
            loading="eager"
            fetchPriority="high"
            widthHint={1200}
            sizes="(max-width: 768px) 100vw, 1200px"
            containerClassName="w-full h-full"
            className="w-full h-full object-cover"
            fallback={
              <div className="w-full h-full flex flex-col items-center justify-center text-white/75 gap-2">
                <Camera className="w-9 h-9" />
                <span className="text-xs font-medium">{story.destination}</span>
              </div>
            }
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-white/75 gap-2">
            <Camera className="w-9 h-9" />
            <span className="text-xs font-medium">{story.destination}</span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-black/20" />
        
        {/* Back link floating on banner */}
        <Link
          to="/app/diary?tab=travel-stories"
          className="absolute top-5 left-5 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-black/40 hover:bg-black/60 text-white text-xs font-semibold backdrop-blur-md transition-all border border-white/10"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </Link>
      </div>

      {/* 2. MAIN STORY CONTENT & SIDEBAR (2-Column Grid matching Reference Screen 11) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8 items-start">
        {/* Left 2 Columns: Story Body Card + Interactive Comments */}
        <div className="lg:col-span-2 space-y-6">
        <div className="bg-white rounded-3xl border border-border p-4 sm:p-6 lg:p-8 shadow-card space-y-6">
          {/* Story Title below banner (Matching Reference Screen 11) */}
          <h1 className="font-heading font-extrabold text-2xl sm:text-3xl lg:text-4xl text-text leading-tight">
            {story.title}
          </h1>

          {/* Author & Meta Row */}
          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 py-2.5 sm:py-3 border-b border-border/80">
            <Link
              to={
                isOwnStoryAuthor
                  ? '/app/profile'
                  : `${location.pathname.startsWith('/app') ? '/app' : ''}/users/${story.author.id}`
              }
              className="flex items-center gap-2.5 sm:gap-3 min-w-0 hover:opacity-90 transition-opacity"
            >
              <Avatar src={story.author.avatarUrl} name={story.author.name} size="md" className="shrink-0" />
              <div className="min-w-0">
                <h4 className="font-semibold text-sm sm:text-base text-text truncate leading-snug">
                  {story.author.name}
                </h4>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-text-muted mt-0.5">
                  <span className="flex items-center gap-1 shrink-0">
                    <Calendar className="w-3 h-3 text-text-subtle shrink-0" />
                    <span>{story.dates}</span>
                  </span>
                  <span className="text-text-subtle">·</span>
                  <span className="flex items-center gap-1 shrink-0">
                    <Clock className="w-3 h-3 text-text-subtle shrink-0" />
                    <span>{story.readTimeMins} min read</span>
                  </span>
                  {authorFollowerCount !== null && (
                    <>
                      <span className="text-text-subtle">·</span>
                      <span className="font-medium text-text-muted">
                        {authorFollowerCount}{' '}
                        {authorFollowerCount === 1 ? 'follower' : 'followers'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </Link>

            {/* Follow Button & Share */}
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              {!isOwnStoryAuthor && (
                <button
                  type="button"
                  disabled={isFollowBusy}
                  onClick={() => void handleFollowToggle()}
                  className={`whitespace-nowrap px-3.5 sm:px-5 py-1.5 rounded-full text-xs font-semibold transition-all border flex items-center justify-center gap-1 shrink-0 cursor-pointer disabled:opacity-60 ${
                    isFollowing
                      ? 'bg-accent/35 text-primary border-accent'
                      : 'bg-white text-primary border-primary hover:bg-accent-light'
                  }`}
                >
                  {isFollowBusy ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <>
                      <span>{isFollowing ? 'Following' : 'Follow'}</span>
                      {isFollowing && <Check className="w-3 h-3 text-primary stroke-[2.5]" />}
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={handleShare}
                className="p-1.5 sm:p-2 rounded-xl text-text-subtle hover:text-primary hover:bg-light-bg transition-colors shrink-0 cursor-pointer"
                aria-label="Share Story"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Narrative Intro Paragraph */}
          <p className="text-sm sm:text-base text-text-muted leading-relaxed">
            {story.summary}
          </p>

          {/* Photo Gallery Grid (Real Story Photos Only) */}
          {(() => {
            const displayPhotos = Array.from(
              new Set([
                ...(Array.isArray(story.galleryImages) ? story.galleryImages : []),
                ...(story.coverImageUrl ? [story.coverImageUrl] : []),
              ].filter(Boolean))
            );
            if (displayPhotos.length === 0) return null;
            return (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4">
                {displayPhotos.map((imgUrl, i) => (
                  <div
                    key={i}
                    className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-gray-100 border border-border group shadow-xs"
                  >
                    <SafeImage
                      src={imgUrl}
                      alt={`Gallery view ${i + 1}`}
                      containerClassName="w-full h-full"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                ))}
              </div>
            );
          })()}

          {/* Inline Expanded Full Story */}
          {isFullStoryExpanded && story.fullContent && (
            <div className="pt-4 space-y-4 border-t border-border animate-in fade-in duration-300">
              <h4 className="font-heading font-bold text-lg text-text">
                The Complete Experience
              </h4>
              <StoryRichContent content={story.fullContent} />
            </div>
          )}

          {/* Bottom Stats & Read Full Story CTA Row (Matching Reference Screen 11) */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-border">
            {/* Interaction Icons (Likes, Comments, Views) */}
            <div className="flex items-center gap-5 text-xs sm:text-sm text-text-muted">
              <button
                type="button"
                onClick={handleLike}
                aria-label={hasLiked ? 'Unlike story' : 'Like story'}
                className={`flex items-center gap-1.5 transition-colors cursor-pointer ${
                  hasLiked ? 'text-red-500 font-semibold' : 'hover:text-red-500'
                }`}
              >
                <Heart className={`w-4 h-4 ${hasLiked ? 'fill-red-500 text-red-500' : ''}`} />
                <span>{likesCount}</span>
              </button>
              <button
                type="button"
                onClick={scrollToComments}
                aria-label="Jump to story comments"
                className="flex items-center gap-1.5 hover:text-primary transition-colors cursor-pointer"
              >
                <MessageSquare className="w-4 h-4 text-text-subtle" />
                <span>{commentsCountDisplay}</span>
              </button>
              <span
                className="flex items-center gap-1.5"
                data-testid="story-views-count"
                title={`${story.views ?? 0} ${(story.views ?? 0) === 1 ? 'view' : 'views'}`}
              >
                <Eye className="w-4 h-4 text-text-subtle" />
                <span>{formatViewsCount(story.views)}</span>
              </span>
            </div>

            {/* Read Full Story Button */}
            <Button
              variant="primary"
              onClick={() => setIsFullStoryExpanded(!isFullStoryExpanded)}
              iconRight={
                isFullStoryExpanded ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )
              }
              className="font-semibold px-6 py-2.5 rounded-xl shadow-subtle hover:shadow-hover"
            >
              {isFullStoryExpanded ? 'Collapse Story' : 'Read Full Story'}
            </Button>
          </div>
        </div>

        {/* STORY COMMENTS SECTION */}
        <div
          id="story-comments"
          ref={commentsSectionRef}
          className="bg-white rounded-3xl border border-border p-4 sm:p-6 lg:p-8 shadow-card space-y-5"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-border/80">
            <h3 className="font-heading font-bold text-lg text-text flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-primary" />
              <span>Comments</span>
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-primary border border-emerald-200">
                {commentsCountDisplay}
              </span>
            </h3>
          </div>

          {isLoggedIn ? (
            <form onSubmit={handlePostComment} className="space-y-3">
              <div className="flex items-start gap-3">
                <Avatar src={user.avatarUrl} name={user.name} size="sm" className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0 space-y-2">
                  <textarea
                    ref={commentInputRef}
                    rows={3}
                    maxLength={1000}
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && commentText.trim() && !isPostingComment) {
                        void handlePostComment(e);
                      }
                    }}
                    placeholder="Share your thoughts, tips, or questions about this trip..."
                    aria-label="Write a comment"
                    className="w-full p-3 sm:p-3.5 rounded-2xl border border-border bg-light-bg/40 focus:bg-white focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm text-text outline-none transition-all resize-y"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                    <span className="text-[11px] text-text-subtle">
                      {commentText.length}/1000 characters
                    </span>
                    <Button
                      variant="primary"
                      type="submit"
                      disabled={isPostingComment || !commentText.trim()}
                      iconRight={
                        isPostingComment ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )
                      }
                      className="px-4 sm:px-5 py-2 rounded-xl text-xs font-semibold ml-auto"
                    >
                      {isPostingComment ? 'Posting...' : 'Post Comment'}
                    </Button>
                  </div>
                </div>
              </div>
            </form>
          ) : (
            <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs sm:text-sm text-emerald-950 font-medium">
                Log in to share your thoughts or ask questions about this travel story.
              </p>
              <Link
                to={`/login?redirect=${encodeURIComponent(location.pathname)}`}
                className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold transition-colors shrink-0"
              >
                Log In to Comment
              </Link>
            </div>
          )}

          {displayedComments.length > 0 ? (
            <div className="divide-y divide-border/70">
              {displayedComments.map((comment) => {
                const canDelete =
                  Boolean(user?.id) &&
                  (comment.author.id === user.id || story.author?.id === user.id);
                const isStoryAuthor = comment.author.id === story.author?.id;

                return (
                  <div key={comment.id} className="py-4 first:pt-2 last:pb-0 flex items-start gap-3">
                    <Avatar
                      src={comment.author.avatarUrl}
                      name={comment.author.name}
                      size="sm"
                      className="w-9 h-9 shrink-0 mt-0.5"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap min-w-0">
                          <span className="font-semibold text-xs sm:text-sm text-text truncate">
                            {comment.author.name}
                          </span>
                          {isStoryAuthor && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                              Author
                            </span>
                          )}
                          <span className="text-[11px] text-text-subtle">
                            {formatCommentTime(comment.createdAt)}
                          </span>
                        </div>
                        {canDelete && (
                          <button
                            type="button"
                            disabled={deletingCommentId === comment.id}
                            onClick={() => handleDeleteComment(comment.id)}
                            aria-label="Delete comment"
                            className="p-1.5 rounded-lg text-text-subtle hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-50"
                            title="Delete comment"
                          >
                            {deletingCommentId === comment.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-text-muted leading-relaxed whitespace-pre-line break-words">
                        {comment.text}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs sm:text-sm text-text-muted py-3 text-center">
              No comments yet. Be the first traveller to share a comment!
            </p>
          )}
        </div>
        </div>

        {/* Right Sidebar: Related Stories (Matching Reference Screen 11) */}
        <div className="space-y-4 text-left">
          <div className="bg-white rounded-3xl border border-border p-5 shadow-card">
            <h4 className="font-heading font-bold text-base text-text mb-4">
              Related Stories
            </h4>
            <div className="space-y-3">
              {otherStories.map((s) => (
                <StoryCard key={s.id} story={s} variant="compact" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
