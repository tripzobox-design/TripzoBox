import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import {
  ArrowLeft,
  MapPin,
  Calendar,
  Compass,
  Sparkles,
  Camera,
  Share2,
  Check,
  Globe,
  Lock,
  Loader2,
  User,
} from 'lucide-react';
import { useDestinations } from '../context/DestinationsContext';
import { useDiary } from '../context/DiaryContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { destinationsApi } from '../lib/api';
import { Destination } from '../types';
import { Button } from '../components/ui/Button';
import { StoryCard } from '../components/feature/StoryCard';
import { SEO } from '../components/common/SEO';
import { SafeImage } from '../components/common/SafeImage';
import { Avatar } from '../components/ui/Avatar';

export const DestinationDetailPage: React.FC = () => {
  const { destinationSlug } = useParams<{ destinationSlug: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const isInApp = location.pathname.startsWith('/app');
  const { destinations, updateDestinationVisibility, upsertDestinationLocal } = useDestinations();
  const { stories } = useDiary();
  const { user } = useAuth();
  const { showToast } = useToast();

  const cachedDestination = destinations.find(
    (d) => d.slug === destinationSlug || d.id === destinationSlug
  );
  const [fetchedDestination, setFetchedDestination] = useState<Destination | null>(null);
  const [isLoadingDest, setIsLoadingDest] = useState(!cachedDestination);
  const [isPublishingPublic, setIsPublishingPublic] = useState(false);

  const destination = fetchedDestination || cachedDestination;
  const [activeImage, setActiveImage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!destinationSlug) return;

    setFetchedDestination(null);
    setIsLoadingDest(
      !destinations.some((d) => d.slug === destinationSlug || d.id === destinationSlug)
    );

    destinationsApi
      .getDestinationBySlug(destinationSlug)
      .then((serverDest) => {
        if (!active || !serverDest) return;
        setFetchedDestination(serverDest);
        upsertDestinationLocal(serverDest);
      })
      .catch(() => {
        // Keep cached entry if available
      })
      .finally(() => {
        if (active) setIsLoadingDest(false);
      });

    return () => {
      active = false;
    };
  }, [destinationSlug]);

  if (isLoadingDest && !destination) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-3 text-text-muted">
        <Loader2 className="w-7 h-7 animate-spin text-primary" />
        <p className="text-sm font-medium">Loading place details...</p>
      </div>
    );
  }

  if (!destination) {
    return (
      <div className="py-20 text-center">
        <h2 className="font-heading font-bold text-2xl text-text">Destination not found</h2>
        <Button variant="primary" onClick={() => navigate(isInApp ? '/app/explore' : '/explore')} className="mt-4">
          Back to Destinations
        </Button>
      </div>
    );
  }

  const isCreator = Boolean(user?.id && destination.createdBy?.id === user.id);

  const handlePublishPublicly = async () => {
    setIsPublishingPublic(true);
    try {
      const updated = await updateDestinationVisibility(destination.id || destination.slug, true);
      if (updated) setFetchedDestination(updated);
      showToast('Place published publicly on Explore!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to publish place publicly.', 'error');
    } finally {
      setIsPublishingPublic(false);
    }
  };

  const currentHeroImage = activeImage || destination.imageUrl;
  const gallery = destination.galleryImages && destination.galleryImages.length > 0
    ? destination.galleryImages
    : [destination.imageUrl];

  const handleShare = () => {
    navigator.clipboard.writeText(window.location.href);
    showToast('Link copied to clipboard!', 'success');
  };

  // Related stories
  const relatedStories = stories.filter(
    (s) =>
      s.destination.toLowerCase().includes(destination.name.toLowerCase()) ||
      s.title.toLowerCase().includes(destination.name.toLowerCase())
  );

  return (
    <div className={`flex flex-col gap-5 sm:gap-6 text-left w-full max-w-7xl 2xl:max-w-[1536px] mx-auto ${isInApp ? '' : 'px-4 sm:px-6 lg:px-8 py-5 sm:py-7'}`}>
      <SEO
        title={`${destination.name}, ${destination.state} — Travel Guide & Highlights`}
        description={destination.shortDescription || destination.longDescription?.slice(0, 155) || `Plan your visit to ${destination.name}, ${destination.state}. Best time to visit, weather, budget estimates, and attractions on TripzoBox.`}
        canonical={`https://tripzobox.com/explore/${destination.slug}`}
        ogImage={destination.imageUrl}
      />
      {/* Back Link & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={isInApp ? '/app/explore' : '/explore'}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-muted hover:text-primary transition-colors py-1"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          <span>Back to All Destinations</span>
        </Link>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleShare}
            icon={<Share2 className="w-3.5 h-3.5" />}
            className="text-xs"
          >
            Share Location
          </Button>
        </div>
      </div>

      {/* Main Hero & Visual Showcase */}
      <div className="space-y-3">
        <div
          data-testid="destination-hero"
          className="relative rounded-2xl sm:rounded-3xl overflow-hidden min-h-[250px] sm:min-h-[320px] lg:h-[380px] w-full bg-emerald-950 shadow-float flex flex-col justify-between p-4 sm:p-7 lg:p-9"
        >
          <SafeImage
            src={currentHeroImage}
            alt={destination.name}
            loading="eager"
            fetchPriority="high"
            widthHint={1200}
            sizes="(max-width: 768px) 100vw, 1200px"
            containerClassName="absolute inset-0 w-full h-full"
            className="absolute inset-0 w-full h-full object-cover transition-all duration-500"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/25 pointer-events-none" />

          {/* Badges Top Left & Right */}
          <div className="relative z-10 flex flex-wrap gap-2">
            {(destination.isHiddenSpot || destination.category === 'Hidden Spots') && (
              <span className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-black/60 backdrop-blur-md text-accent text-[11px] sm:text-xs font-bold border border-accent/30 shadow-subtle">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>Hidden Gem / Secret Spot</span>
              </span>
            )}
            {destination.isPublic !== false ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-emerald-950/70 backdrop-blur-md text-emerald-300 text-[11px] sm:text-xs font-bold border border-emerald-500/30">
                <Globe className="w-3.5 h-3.5 shrink-0" />
                <span>Public Community Place</span>
              </span>
            ) : (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-amber-950/80 backdrop-blur-md text-amber-200 text-[11px] sm:text-xs font-bold border border-amber-400/40">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Private Draft</span>
                </span>
                {isCreator && (
                  <button
                    type="button"
                    disabled={isPublishingPublic}
                    onClick={handlePublishPublicly}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-bold shadow-subtle cursor-pointer disabled:opacity-60"
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0" />
                    <span>{isPublishingPublic ? 'Publishing...' : 'Make Public'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Hero Bottom Info */}
          <div className="relative z-10 mt-6 sm:mt-0 text-white flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4 min-w-0">
            <div className="min-w-0">
              <span className="text-[11px] sm:text-xs font-semibold text-accent uppercase tracking-wider flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span>{destination.state}, India</span>
              </span>
              <h1 className="font-heading font-extrabold text-2xl sm:text-5xl text-white mt-1 drop-shadow-sm break-words">
                {destination.name}
              </h1>
              <p className="text-xs sm:text-sm text-gray-200 mt-1 max-w-2xl drop-shadow-sm line-clamp-2 sm:line-clamp-none">
                {destination.shortDescription}
              </p>
            </div>

            {destination.createdBy && (
              <div className="self-start sm:self-auto flex items-center gap-2.5 px-3 sm:px-3.5 py-2 rounded-2xl bg-black/50 backdrop-blur-md border border-white/20 shrink-0">
                <Avatar
                  src={destination.createdBy.avatarUrl}
                  name={destination.createdBy.name}
                  size="sm"
                  className="w-7 h-7 sm:w-8 sm:h-8"
                />
                <div className="text-left text-xs">
                  <span className="text-gray-300 block text-[10px]">Created & Shared by</span>
                  <span className="font-semibold text-white">{destination.createdBy.name}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Gallery Thumbnails Strip (if multiple photos exist) */}
        {gallery.length > 1 && (
          <div className="flex items-center gap-2.5 overflow-x-auto pb-2 pt-1 no-scrollbar">
            <span className="text-xs font-bold text-text-muted flex items-center gap-1 shrink-0 pl-1">
              <Camera className="w-3.5 h-3.5 text-primary" />
              <span>{gallery.length} Photos:</span>
            </span>
            {gallery.map((img, i) => {
              const isSelected = img === currentHeroImage;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => setActiveImage(img)}
                  className={`relative aspect-video h-14 sm:h-16 rounded-xl overflow-hidden shrink-0 border-2 transition-all cursor-pointer ${
                    isSelected ? 'border-primary ring-2 ring-primary/20 scale-105' : 'border-border/80 opacity-70 hover:opacity-100'
                  }`}
                >
                  <SafeImage
                    src={img}
                    alt={`Photo ${i + 1}`}
                    containerClassName="w-full h-full"
                    className="w-full h-full object-cover"
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Overview & Quick Info Card */}
      <div className="bg-white rounded-2xl border border-border p-5 sm:p-7 shadow-card grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8 items-start">
        <div className="md:col-span-2 space-y-4 min-w-0">
          <h3 className="font-heading font-bold text-lg sm:text-xl text-text">
            About {destination.name}
          </h3>
          <p className="text-sm text-text-muted leading-relaxed break-words">
            {destination.longDescription || destination.shortDescription}
          </p>

          {Array.isArray(destination.topAttractions) && destination.topAttractions.filter(Boolean).length > 0 && (
            <div className="pt-2">
              <h4 className="font-heading font-semibold text-sm text-text mb-2.5">
                Top Attractions & Highlights
              </h4>
              <div className="flex flex-wrap gap-2">
                {destination.topAttractions.filter(Boolean).map((attraction, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-1.5 text-xs bg-light-bg text-text font-medium px-3.5 py-1.5 rounded-full border border-border"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                    <span>{attraction}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {destination.locationDetails && (
            <div className="pt-3 border-t border-border/60">
              <h4 className="font-heading font-semibold text-sm text-text mb-1.5 flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-primary" />
                <span>How to Reach & Location Details</span>
              </h4>
              <p className="text-xs sm:text-sm text-text-muted leading-relaxed bg-light-bg rounded-xl p-3 border border-border">
                {destination.locationDetails}
              </p>
            </div>
          )}
        </div>

        {/* Right Info Box */}
        <div className="bg-light-bg rounded-xl p-5 border border-border flex flex-col justify-between text-left space-y-4">
          <div className="space-y-3 text-xs sm:text-sm">
            <div>
              <span className="text-text-muted text-xs block">Best Time to Visit</span>
              <span className="font-semibold text-text flex items-center gap-1.5 mt-0.5">
                <Calendar className="w-4 h-4 text-primary" />
                {destination.bestTimeToVisit || 'October to April'}
              </span>
            </div>
            <div>
              <span className="text-text-muted text-xs block">Category</span>
              <span className="font-semibold text-text capitalize">
                {destination.category}
              </span>
            </div>
          </div>

          <Button
            variant="primary"
            onClick={() => navigate(isInApp ? `/app/trips?q=${encodeURIComponent(destination.name)}` : `/trips?q=${encodeURIComponent(destination.name)}`)}
            icon={<Compass className="w-4 h-4" />}
            className="w-full text-xs font-semibold"
          >
            Find Trips to {destination.name}
          </Button>
        </div>
      </div>

      {/* Related Stories */}
      <div>
        <h3 className="font-heading font-bold text-xl sm:text-2xl text-text mb-5">
          Travel Stories from {destination.name}
        </h3>
        {relatedStories.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {relatedStories.map((story) => (
              <StoryCard key={story.id} story={story} />
            ))}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-border p-8 text-center text-text-muted text-sm">
            Be the first to publish a travel story from {destination.name}!
          </div>
        )}
      </div>
    </div>
  );
};
