import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Loader2, MapPin, UserPlus } from 'lucide-react';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { VerificationBadges } from '../components/safety/VerificationBadges';
import { FollowListModal } from '../components/feature/FollowListModal';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { usersApi } from '../lib/api';

interface PublicProfileData {
  id: string;
  name: string;
  username: string;
  avatarUrl?: string;
  coverUrl?: string;
  city?: string;
  country?: string;
  bio?: string;
  travelInterests?: string[];
  budgetStyle?: string;
  travelPace?: string;
  languages?: string[];
  emailVerified?: boolean;
  phoneVerified?: boolean;
  identityVerificationStatus?: string;
  stats: {
    trips: number;
    stories: number;
    followers: number;
    following: number;
  };
  isFollowing: boolean;
  followsYou?: boolean;
}

export const UserProfilePage: React.FC = () => {
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isLoggedIn, refreshUser } = useAuth();
  const { success, error: toastError } = useToast();

  const [profile, setProfile] = useState<PublicProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [followBusy, setFollowBusy] = useState(false);
  const [followModalMode, setFollowModalMode] = useState<'followers' | 'following' | null>(null);

  const isInApp = location.pathname.startsWith('/app');
  const isOwnProfile = Boolean(user?.id && profile?.id && user.id === profile.id);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoading(true);
    setErrorMsg('');
    usersApi
      .getPublicProfile(userId)
      .then((data) => {
        if (active && data) {
          setProfile(data);
        }
      })
      .catch((err: any) => {
        if (active) {
          setErrorMsg(err?.message || 'Unable to load traveller profile.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, isLoggedIn]);

  const handleToggleFollow = async () => {
    if (!profile) return;
    if (!isLoggedIn) {
      toastError('Please log in to follow travellers.');
      navigate(`/login?redirect=${encodeURIComponent(location.pathname)}`);
      return;
    }
    if (isOwnProfile || followBusy) return;

    const currentlyFollowing = Boolean(profile.isFollowing);
    setFollowBusy(true);
    try {
      const res = currentlyFollowing
        ? await usersApi.unfollowUser(profile.id)
        : await usersApi.followUser(profile.id);

      setProfile((prev) =>
        prev
          ? {
              ...prev,
              isFollowing: Boolean(res?.isFollowing ?? !currentlyFollowing),
              stats: {
                ...prev.stats,
                followers:
                  typeof res?.followersCount === 'number'
                    ? res.followersCount
                    : prev.stats.followers,
                following:
                  typeof res?.followingCount === 'number'
                    ? res.followingCount
                    : prev.stats.following,
              },
            }
          : prev
      );
      void refreshUser();
      success(
        currentlyFollowing ? `Unfollowed ${profile.name}` : `Following ${profile.name}!`
      );
    } catch (err: any) {
      toastError(err?.message || 'Unable to update follow status.');
    } finally {
      setFollowBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-3 text-text-muted">
        <Loader2 className="w-7 h-7 animate-spin text-primary" />
        <p className="text-sm font-medium">Loading traveller profile...</p>
      </div>
    );
  }

  if (errorMsg || !profile) {
    return (
      <div className="py-20 text-center space-y-3 px-4">
        <h2 className="font-heading font-bold text-2xl text-text">Traveller not found</h2>
        <p className="text-sm text-text-muted">{errorMsg || 'This profile could not be loaded.'}</p>
        <Button variant="primary" onClick={() => navigate(-1)}>
          Go Back
        </Button>
      </div>
    );
  }

  return (
    <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8 space-y-5 text-left">
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-muted hover:text-primary cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back</span>
      </button>

      <div className="bg-white rounded-3xl border border-border overflow-hidden shadow-card">
        <div className="h-32 sm:h-44 w-full bg-gradient-to-r from-emerald-700 via-teal-700 to-emerald-900 relative" />

        <div className="px-4 sm:px-8 pb-6 sm:pb-8">
          <div className="flex flex-wrap items-end justify-between gap-3 -mt-12 sm:-mt-14 mb-4 relative z-10">
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full border-4 border-white shadow-card overflow-hidden bg-white">
              <Avatar src={profile.avatarUrl || ''} name={profile.name} className="w-full h-full" />
            </div>

            {isOwnProfile ? (
              <Button variant="secondary" size="sm" onClick={() => navigate('/app/profile')}>
                Open My Profile
              </Button>
            ) : (
              <button
                type="button"
                disabled={followBusy}
                onClick={() => void handleToggleFollow()}
                className={`px-5 py-2 rounded-full text-xs sm:text-sm font-semibold border inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-60 ${
                  profile.isFollowing
                    ? 'bg-emerald-50 text-primary border-emerald-200 hover:bg-emerald-100'
                    : 'bg-primary text-white border-primary hover:bg-primary-hover shadow-xs'
                }`}
              >
                {followBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : profile.isFollowing ? (
                  <>
                    <span>Following</span>
                    <Check className="w-4 h-4 stroke-[2.5]" />
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>Follow</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-heading font-bold text-2xl text-text">{profile.name}</h1>
              {profile.followsYou && !isOwnProfile && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Follows you
                </span>
              )}
            </div>
            <p className="text-xs text-text-muted flex flex-wrap items-center gap-1.5">
              <span>@{profile.username}</span>
              {(profile.city || profile.country) && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-primary" />
                    {[profile.city, profile.country].filter(Boolean).join(', ')}
                  </span>
                </>
              )}
            </p>
            <VerificationBadges user={profile as any} size="xs" showLabels />
            {profile.bio && (
              <p className="text-sm text-text max-w-2xl pt-2 leading-relaxed">{profile.bio}</p>
            )}
            {Array.isArray(profile.travelInterests) && profile.travelInterests.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-2">
                {profile.travelInterests.map((interest) => (
                  <span
                    key={interest}
                    className="text-[11px] font-semibold bg-accent/30 text-primary-dark px-2.5 py-1 rounded-full border border-accent/60"
                  >
                    {interest}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-4 gap-2 pt-4 mt-4 border-t border-border text-center [&>div]:min-w-0">
            <div>
              <span className="font-heading font-bold text-lg text-text block leading-none">
                {profile.stats.trips}
              </span>
              <span className="text-[11px] text-text-muted mt-1 block">Trips</span>
            </div>
            <div>
              <span className="font-heading font-bold text-lg text-text block leading-none">
                {profile.stats.stories}
              </span>
              <span className="text-[11px] text-text-muted mt-1 block">Stories</span>
            </div>
            <div>
              <button
                type="button"
                onClick={() => setFollowModalMode('followers')}
                className="w-full cursor-pointer hover:text-primary transition-colors"
              >
                <span className="font-heading font-bold text-lg text-text block leading-none">
                  {profile.stats.followers}
                </span>
                <span className="text-[11px] text-text-muted mt-1 block">Followers</span>
              </button>
            </div>
            <div>
              <button
                type="button"
                onClick={() => setFollowModalMode('following')}
                className="w-full cursor-pointer hover:text-primary transition-colors"
              >
                <span className="font-heading font-bold text-lg text-text block leading-none">
                  {profile.stats.following}
                </span>
                <span className="text-[11px] text-text-muted mt-1 block">Following</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {followModalMode && (
        <FollowListModal
          isOpen={Boolean(followModalMode)}
          onClose={() => setFollowModalMode(null)}
          userId={profile.id}
          userName={profile.name}
          mode={followModalMode}
          inApp={isInApp}
        />
      )}
    </div>
  );
};

export default UserProfilePage;
