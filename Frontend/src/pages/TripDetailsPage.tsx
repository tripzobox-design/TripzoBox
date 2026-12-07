import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { SafeImage } from '../components/common/SafeImage';
import {
  ArrowLeft,
  Calendar,
  Clock,
  Wallet,
  Users,
  Mountain,
  Compass,
  Share2,
  Heart,
  Send,
  Check,
  MapPin,
  Leaf,
  Droplets,
  Utensils,
  Footprints,
  Sparkles,
  Crown,
  Globe,
  Lock,
  Copy,
  CheckCircle2,
  XCircle,
  UserCheck,
  Car,
  Home,
  ShieldAlert,
  Flag,
  Star,
  ShieldCheck,
  PhoneCall,
  UserX,
  Plus,
  X,
  Loader2,
  Pencil,
  Trash2,
  MessageSquare,
} from 'lucide-react';
import { useTrips } from '../context/TripsContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Button } from '../components/ui/Button';
import { Tabs } from '../components/ui/Tabs';
import { Avatar, AvatarGroup } from '../components/ui/Avatar';
import { StarRating } from '../components/ui/StarRating';
import { Modal } from '../components/ui/Modal';
import { SEO } from '../components/common/SEO';
import { User, Trip } from '../types';
import { VerificationBadges } from '../components/safety/VerificationBadges';
import { ReportModal } from '../components/safety/ReportModal';
import { SubmitReviewModal } from '../components/feature/SubmitReviewModal';
import { EmergencyAssistanceModal } from '../components/safety/EmergencyAssistanceModal';
import { safetyApi, reviewsApi, tripsApi, messagesApi, usersApi } from '../lib/api';
import { EcommerceImageGallery } from '../components/common/EcommerceImageGallery';
import { EditTripModal } from '../components/feature/EditTripModal';
import { DeleteTripModal } from '../components/feature/DeleteTripModal';
import {
  TripRulesEditor,
  DEFAULT_TRIP_RULES,
  normalizeTripRules,
} from '../components/feature/TripRulesEditor';
import { sanitizeItinerary } from '../lib/itinerary';

export const TripDetailsPage: React.FC = () => {
  const { tripId } = useParams<{ tripId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const isInApp = location.pathname.startsWith('/app');
  const {
    getTripById,
    isTripSaved,
    toggleSaveTrip,
    requestJoinTrip,
    joinRequests,
    acceptJoinRequest,
    declineJoinRequest,
    updateTripRoomType,
    updateTripDetails,
    refreshTrips,
  } = useTrips();
  const { user, isLoggedIn, refreshUser } = useAuth();
  const { success, info, error } = useToast();

  const queryParams = new URLSearchParams(location.search);
  const codeParam = queryParams.get('code') || undefined;
  const tabParam = queryParams.get('tab');

  const contextTrip = getTripById(tripId || '');
  const [remoteTrip, setRemoteTrip] = useState<Trip | null>(null);
  const [isLoadingTrip, setIsLoadingTrip] = useState<boolean>(false);

  const trip = contextTrip || remoteTrip;

  useEffect(() => {
    if (tripId && !contextTrip) {
      setIsLoadingTrip(true);
      tripsApi
        .getTripById(tripId, codeParam)
        .then((data) => {
          if (data) {
            setRemoteTrip(data);
          }
        })
        .catch(() => { })
        .finally(() => {
          setIsLoadingTrip(false);
        });
    }
  }, [tripId, codeParam, contextTrip]);

  const isLeader = Boolean(user?.id && trip?.leader?.id && trip.leader.id === user.id);
  const canAccessGroupChat = Boolean(
    isLoggedIn &&
    user?.id &&
    (trip?.leader?.id === user.id ||
      (Array.isArray(trip?.members) && trip.members.some((m) => m?.id === user.id)))
  );
  const editParam = new URLSearchParams(location.search).get('edit') === '1';
  const [isEditTripOpen, setIsEditTripOpen] = useState(false);
  const [isDeleteTripOpen, setIsDeleteTripOpen] = useState(false);

  useEffect(() => {
    if (editParam && isLeader) {
      setIsEditTripOpen(true);
    }
  }, [editParam, isLeader]);

  const handleCloseEditTrip = () => {
    setIsEditTripOpen(false);
    if (editParam) {
      const nextParams = new URLSearchParams(location.search);
      nextParams.delete('edit');
      const searchString = nextParams.toString();
      navigate(`${location.pathname}${searchString ? `?${searchString}` : ''}`, { replace: true });
    }
  };

  const [activeTab, setActiveTab] = useState<'about' | 'itinerary' | 'members' | 'chat' | 'reviews' | 'images' | 'contact' | 'rate'>(() => {
    if (tabParam && ['about', 'itinerary', 'members', 'chat', 'reviews', 'images', 'contact', 'rate'].includes(tabParam)) {
      return tabParam as any;
    }
    return 'about';
  });

  useEffect(() => {
    if (tabParam && ['about', 'itinerary', 'members', 'chat', 'reviews', 'images', 'contact', 'rate'].includes(tabParam)) {
      setActiveTab(tabParam as any);
    }
  }, [tabParam]);
  const [infoTab, setInfoTab] = useState<'reviews' | 'images' | 'contact'>('reviews');
  const [selectedTraveller, setSelectedTraveller] = useState<User | null>(null);
  const [travellerFollowState, setTravellerFollowState] = useState<{
    isFollowing: boolean;
    followsYou: boolean;
    followersCount: number;
    followingCount: number;
  } | null>(null);
  const [travellerFollowBusy, setTravellerFollowBusy] = useState(false);

  useEffect(() => {
    if (!selectedTraveller?.id) {
      setTravellerFollowState(null);
      return;
    }
    let active = true;
    usersApi
      .getFollowStatus(selectedTraveller.id)
      .then((res) => {
        if (active && res) {
          setTravellerFollowState({
            isFollowing: Boolean(res.isFollowing),
            followsYou: Boolean(res.followsYou),
            followersCount: res.followersCount ?? 0,
            followingCount: res.followingCount ?? 0,
          });
        }
      })
      .catch(() => {
        if (active) setTravellerFollowState(null);
      });
    return () => {
      active = false;
    };
  }, [selectedTraveller?.id, isLoggedIn]);

  const handleToggleTravellerFollow = async () => {
    if (!selectedTraveller?.id) return;
    if (!isLoggedIn) {
      error('Please log in to follow travellers.');
      navigate('/login', { state: { from: location } });
      return;
    }
    if (user?.id === selectedTraveller.id || travellerFollowBusy) return;

    const currentlyFollowing = Boolean(travellerFollowState?.isFollowing);
    setTravellerFollowBusy(true);
    try {
      const res = currentlyFollowing
        ? await usersApi.unfollowUser(selectedTraveller.id)
        : await usersApi.followUser(selectedTraveller.id);
      setTravellerFollowState((prev) => ({
        isFollowing: Boolean(res?.isFollowing ?? !currentlyFollowing),
        followsYou: Boolean(prev?.followsYou),
        followersCount:
          typeof res?.followersCount === 'number'
            ? res.followersCount
            : prev?.followersCount ?? 0,
        followingCount:
          typeof res?.followingCount === 'number'
            ? res.followingCount
            : prev?.followingCount ?? 0,
      }));
      void refreshUser();
      success(
        currentlyFollowing
          ? `Unfollowed ${selectedTraveller.name}`
          : `Following ${selectedTraveller.name}!`
      );
    } catch (err: any) {
      error(err?.message || 'Unable to update follow status right now.');
    } finally {
      setTravellerFollowBusy(false);
    }
  };
  const [showRoomTypeConfirm, setShowRoomTypeConfirm] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [isLoadingChat, setIsLoadingChat] = useState(false);
  const [isSendingChat, setIsSendingChat] = useState(false);
  const chatScrollRef = React.useRef<HTMLDivElement>(null);
  const [realPendingRequests, setRealPendingRequests] = useState<any[]>([]);
  const [pendingRequestsCount, setPendingRequestsCount] = useState<number>(0);
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);

  const formatRequestDate = (dateStr?: string) => {
    if (!dateStr) return 'Recently';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      const now = Date.now();
      const diffMs = now - d.getTime();
      const diffMins = Math.floor(diffMs / 60000);
      if (diffMins < 1) return 'Just now';
      if (diffMins < 60) return `${diffMins}m ago`;
      const diffHours = Math.floor(diffMins / 60);
      if (diffHours < 24) return `${diffHours}h ago`;
      return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    } catch {
      return dateStr;
    }
  };

  const fetchTripRequests = React.useCallback(async () => {
    if (!trip?.id || !isLeader) return;
    try {
      const serverReqs = await tripsApi.getRequests(trip.id);
      if (Array.isArray(serverReqs)) {
        const pending = serverReqs
          .filter((r: any) => r.status === 'pending')
          .map((r: any) => ({
            id: r.id,
            user: {
              id: r.user?.id || r.userId || r.id,
              name: r.user?.name || 'Applicant',
              avatarUrl: r.user?.avatarUrl,
              city: r.user?.location || r.user?.city || '',
              travelInterests: r.user?.travelInterests || [],
            },
            message: r.message,
            requestedAt: r.requestedAt || r.createdAt || 'Recently',
          }));
        setRealPendingRequests(pending);
        setPendingRequestsCount(pending.length);
      }
    } catch {
      // ignore
    }
  }, [trip?.id, isLeader]);

  useEffect(() => {
    fetchTripRequests();
  }, [fetchTripRequests]);

  // Itinerary Edit Modal State
  const [isItineraryModalOpen, setIsItineraryModalOpen] = useState(false);
  const [editingDays, setEditingDays] = useState<{ day: number; title: string; desc: string }[]>([]);
  const [isSavingItinerary, setIsSavingItinerary] = useState(false);

  const handleOpenItineraryModal = () => {
    if (trip?.itinerary && trip.itinerary.length > 0) {
      setEditingDays(trip.itinerary.map((d) => ({ ...d })));
    } else {
      setEditingDays([
        { day: 1, title: '', desc: '' },
      ]);
    }
    setIsItineraryModalOpen(true);
  };

  const handleAddEditingDay = () => {
    setEditingDays((prev) => [
      ...prev,
      { day: prev.length + 1, title: '', desc: '' },
    ]);
  };

  const handleRemoveEditingDay = (index: number) => {
    setEditingDays((prev) =>
      prev.filter((_, i) => i !== index).map((d, i) => ({ ...d, day: i + 1 }))
    );
  };

  const handleSaveItinerary = async () => {
    if (!trip) return;
    const cleaned = sanitizeItinerary(editingDays);

    setIsSavingItinerary(true);
    try {
      await updateTripDetails(trip.id, { itinerary: cleaned });
      await refreshTrips();
      setRemoteTrip((prev) => (prev ? { ...prev, itinerary: cleaned } : prev));
      success('Day-by-day plan updated successfully!', 'Itinerary Saved 🎉');
      setIsItineraryModalOpen(false);
    } catch {
      info('Could not save itinerary. Please try again.');
    } finally {
      setIsSavingItinerary(false);
    }
  };

  // Trip Rules Modal & Edit State
  const activeTripRules =
    Array.isArray(trip?.rules) && trip.rules.length > 0 ? trip.rules : DEFAULT_TRIP_RULES;
  const [isRulesModalOpen, setIsRulesModalOpen] = useState(false);
  const [isEditingRulesMode, setIsEditingRulesMode] = useState(false);
  const [editingRules, setEditingRules] = useState<string[]>([]);
  const [isSavingRules, setIsSavingRules] = useState(false);

  const handleOpenRulesModal = (startInEdit = false) => {
    setEditingRules([...activeTripRules]);
    setIsEditingRulesMode(Boolean(startInEdit && isLeader));
    setIsRulesModalOpen(true);
  };

  const handleSaveRules = async () => {
    if (!trip) return;
    const cleaned = normalizeTripRules(editingRules);
    if (cleaned.length === 0) {
      info('Please keep at least one trip rule.');
      return;
    }

    setIsSavingRules(true);
    try {
      await updateTripDetails(trip.id, { rules: cleaned });
      await refreshTrips();
      setRemoteTrip((prev) => (prev ? { ...prev, rules: cleaned } : prev));
      success('Trip rules updated successfully!', 'Trip Rules Saved');
      setIsEditingRulesMode(false);
      setIsRulesModalOpen(false);
    } catch {
      info('Could not save trip rules. Please try again.');
    } finally {
      setIsSavingRules(false);
    }
  };

  // Trust & Safety Modals
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ type: 'user' | 'trip' | 'message'; id: string; name: string }>({
    type: 'trip',
    id: '',
    name: '',
  });
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [revieweeTarget, setRevieweeTarget] = useState<{
    id: string;
    name: string;
    avatarUrl?: string;
    existingReview?: any;
    readOnly?: boolean;
  }>({ id: '', name: '' });
  const [emergencyModalOpen, setEmergencyModalOpen] = useState(false);

  // Review eligibility state for completed trips
  const [eligibilityData, setEligibilityData] = useState<{
    isEligible: boolean;
    canReviewCount: number;
    participants: Array<{
      id: string;
      name: string;
      avatarUrl: string;
      role: string;
      isEligible: boolean;
      hasReviewed: boolean;
      reviewData?: any;
    }>;
  } | null>(null);

  const fetchEligibility = React.useCallback(async () => {
    if (!trip?.id || !isLoggedIn) return;
    try {
      const res = await reviewsApi.getTripEligibility(trip.id);
      if (res?.data) {
        setEligibilityData(res.data);
      }
    } catch (err) {
      console.warn('Could not fetch review eligibility:', err);
    }
  }, [trip?.id, isLoggedIn]);

  React.useEffect(() => {
    fetchEligibility();
  }, [fetchEligibility]);

  const fetchChatMessages = React.useCallback(
    async (silent = false) => {
      if (!trip?.id || !canAccessGroupChat) {
        setChatMessages([]);
        return;
      }
      if (!silent) setIsLoadingChat(true);
      try {
        const list = await messagesApi.getMessages(trip.id);
        if (Array.isArray(list)) {
          setChatMessages(list);
        }
      } catch {
        // Ignore transient polling failures
      } finally {
        if (!silent) setIsLoadingChat(false);
      }
    },
    [trip?.id, canAccessGroupChat]
  );

  useEffect(() => {
    if (!trip?.id || !canAccessGroupChat) {
      setChatMessages([]);
      return;
    }

    void fetchChatMessages(false);

    if (activeTab !== 'chat') return;

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchChatMessages(true);
      }
    }, 5000);

    const handleFocus = () => {
      if (document.visibilityState === 'visible') {
        void fetchChatMessages(true);
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    };
  }, [trip?.id, canAccessGroupChat, activeTab, fetchChatMessages]);

  useEffect(() => {
    if (activeTab === 'chat' && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [activeTab, chatMessages.length]);

  const handleOpenReport = (type: 'user' | 'trip' | 'message', id: string, name: string) => {
    setSelectedTraveller(null);
    setReportTarget({ type, id, name });
    setReportModalOpen(true);
  };

  const handleOpenReview = (
    revieweeId: string,
    revieweeName: string,
    avatarUrl?: string,
    existingReview?: any,
    readOnly?: boolean
  ) => {
    setSelectedTraveller(null);
    setRevieweeTarget({
      id: revieweeId,
      name: revieweeName,
      avatarUrl,
      existingReview,
      readOnly: Boolean(readOnly || existingReview),
    });
    setReviewModalOpen(true);
  };

  const handleConfirmRoomTypeChange = () => {
    if (!trip) return;
    const targetType = trip.roomType === 'private' ? 'public' : 'private';
    updateTripRoomType(trip.id, targetType);
    setShowRoomTypeConfirm(false);
    success(
      targetType === 'private'
        ? 'Trip privacy set to Private Room. Only travellers with the invite code can access it.'
        : 'Trip privacy set to Public Space. Travellers across Tripzobox can discover and request to join.',
      targetType === 'private' ? 'Switched to Private Room' : 'Switched to Public Space'
    );
  };

  if (isLoadingTrip && !trip) {
    return (
      <div className="py-24 text-center">
        <div className="w-10 h-10 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <p className="text-xs text-gray-500 font-medium">Entering trip room...</p>
      </div>
    );
  }

  if (!trip) {
    return (
      <div className="py-20 text-center">
        <h2 className="font-heading font-bold text-2xl text-text">Trip not found</h2>
        <p className="text-text-muted mt-2">The trip you are looking for might have ended or moved.</p>
        <Button variant="primary" onClick={() => navigate(isInApp ? '/app/trips' : '/trips')} className="mt-4">
          Browse All Trips
        </Button>
      </div>
    );
  }

  const isSaved = isTripSaved(trip.id);
  const currentRequest = joinRequests[trip.id] as ('pending' | 'accepted' | undefined);
  const membersList = Array.isArray(trip.members) ? trip.members.filter(Boolean) : [];
  const joinStatus: 'pending' | 'accepted' | 'none' = Boolean(user?.id && membersList.some((m) => m?.id === user.id))
    ? 'accepted'
    : currentRequest || 'none';

  const handleJoinClick = () => {
    if (!isLoggedIn) {
      navigate('/login', { state: { from: location } });
      return;
    }
    if (joinStatus === 'none') {
      requestJoinTrip(trip.id);
      info('Join request sent to trip leader. Simulating review...');
    }
  };

  const handleShareClick = () => {
    navigator.clipboard?.writeText(window.location.href);
    success('Trip link copied to clipboard!', 'Ready to Share');
  };

  const formatChatTime = (createdAt?: string, fallback?: string) => {
    if (!createdAt) return fallback || 'Just now';
    const d = new Date(createdAt);
    if (isNaN(d.getTime())) return fallback || 'Just now';
    const diffMins = Math.floor((Date.now() - d.getTime()) / 60000);
    if (diffMins < 1) return 'Just now';
    return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLoggedIn) {
      navigate('/login', { state: { from: location } });
      return;
    }
    if (!trip?.id || !canAccessGroupChat) {
      error('Join this trip to send messages to the group chat.');
      return;
    }
    const textToSend = chatInput.trim();
    if (!textToSend || isSendingChat) return;

    const tempId = `temp_${Date.now()}`;
    const optimisticMsg = {
      id: tempId,
      tripId: trip.id,
      sender: {
        id: user.id,
        name: user.name,
        avatarUrl: user.avatarUrl || '',
      },
      text: textToSend,
      timestamp: 'Just now',
      createdAt: new Date().toISOString(),
    };

    setChatMessages((prev) => [...prev, optimisticMsg]);
    setChatInput('');
    setIsSendingChat(true);

    try {
      const savedMsg = await messagesApi.sendMessage(trip.id, textToSend);
      if (savedMsg && savedMsg.id) {
        setChatMessages((prev) =>
          prev.map((m) => (m.id === tempId ? savedMsg : m))
        );
      }
    } catch (err: any) {
      setChatMessages((prev) => prev.filter((m) => m.id !== tempId));
      setChatInput(textToSend);
      error(err?.response?.data?.message || err?.message || 'Failed to send message. Please try again.');
    } finally {
      setIsSendingChat(false);
    }
  };

  const isTripCompleted =
    (trip.status as string) === 'completed' ||
    trip.status === 'closed' ||
    (trip.endDate && !isNaN(new Date(trip.endDate).getTime()) && new Date(trip.endDate) <= new Date());
  const isUserParticipant = Boolean(
    (user?.id && trip?.leader?.id && trip.leader.id === user.id) ||
    (user?.id && membersList.some((m) => m?.id === user.id))
  );

  const tabs = [
    { id: 'about', label: 'About' },
    { id: 'itinerary', label: 'Itinerary' },
    { id: 'members', label: `Members (${membersList.length}/${trip.maxMembers ?? 1})` },
    ...(isTripCompleted && isUserParticipant
      ? [{ id: 'rate', label: `Rate Travellers (${eligibilityData?.canReviewCount ?? 0})` }]
      : []),
    { id: 'chat', label: 'Chat' },
  ];

  const getHighlightIcon = (highlight: string) => {
    const lower = highlight.toLowerCase();
    if (lower.includes('tea') || lower.includes('plant') || lower.includes('nature')) {
      return <Leaf className="w-3.5 h-3.5 text-primary" />;
    }
    if (lower.includes('water') || lower.includes('lake') || lower.includes('river')) {
      return <Droplets className="w-3.5 h-3.5 text-primary" />;
    }
    if (lower.includes('food') || lower.includes('lunch') || lower.includes('dine')) {
      return <Utensils className="w-3.5 h-3.5 text-primary" />;
    }
    if (lower.includes('trek') || lower.includes('hike') || lower.includes('walk')) {
      return <Footprints className="w-3.5 h-3.5 text-primary" />;
    }
    return <Sparkles className="w-3.5 h-3.5 text-primary" />;
  };

  return (
    <div className={`flex flex-col gap-4 sm:gap-6 text-left w-full max-w-7xl 2xl:max-w-[1536px] mx-auto ${isInApp ? '' : 'px-4 sm:px-6 lg:px-8 py-6 sm:py-8'}`}>
      <SEO
        title={`${trip.name} (${trip.destination}) — Group Trip Details`}
        description={trip.description?.slice(0, 155) || `Join ${trip.name} to ${trip.destination}. Dates: ${trip.startDate} - ${trip.endDate}. Verified group leader and travel companions on TripzoBox.`}
        canonical={`https://tripzobox.com/trips/${trip.id}`}
        ogImage={trip.coverImageUrl}
      />
      {/* 1. HERO BANNER (Matching Reference Screen 4) */}
      <div className="relative rounded-3xl overflow-hidden aspect-[21/9] min-h-[260px] max-h-[420px] w-full bg-emerald-950 shadow-float">
        <SafeImage
          src={trip.coverImageUrl || trip.galleryImages?.[0] || ''}
          alt={trip.name}
          loading="eager"
          fetchPriority="high"
          widthHint={1200}
          sizes="(max-width: 768px) 100vw, 1200px"
          containerClassName="w-full h-full"
          className="w-full h-full object-cover"
          fallback={
            <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-emerald-900 via-emerald-800 to-teal-950 text-emerald-100/90 px-6 text-center">
              <Compass className="w-10 h-10 text-emerald-300/80" />
              <span className="text-xs sm:text-sm font-medium text-emerald-100/80">
                {trip.destination || trip.name}
              </span>
            </div>
          }
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/30" />

        {/* Top Hero Overlay Bar: Back + Status Badge & Leader/Share/Save Actions */}
        <div className="absolute inset-x-3 sm:inset-x-5 top-3 sm:top-5 flex items-center justify-between gap-2 z-10">
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            <Link
              to={isInApp ? '/app/trips' : '/trips'}
              className="w-9 h-9 shrink-0 rounded-full bg-white/90 hover:bg-white text-gray-800 flex items-center justify-center backdrop-blur-md transition-all shadow-subtle"
              aria-label="Back to Trips"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <span className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 rounded-full text-[11px] sm:text-xs font-semibold bg-emerald-700/90 text-white backdrop-blur-md shadow-xs truncate min-w-0">
              <Globe className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden truncate">{trip.roomType === 'private' ? 'Private' : 'Public'}</span>
              <span className="hidden sm:inline whitespace-nowrap">{trip.roomType === 'private' ? 'Private Room' : 'Public Trip'}</span>
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isLeader && (
              <button
                type="button"
                onClick={() => setIsEditTripOpen(true)}
                className="h-9 px-2.5 sm:px-3 rounded-full bg-white/95 hover:bg-white text-emerald-950 flex items-center gap-1.5 text-xs font-bold backdrop-blur-md transition-all shadow-subtle cursor-pointer"
                aria-label="Edit Trip"
              >
                <Pencil className="w-3.5 h-3.5 text-primary" />
                <span className="sm:hidden">Edit</span>
                <span className="hidden sm:inline">Edit Trip</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleShareClick}
              className="w-9 h-9 rounded-full bg-white/90 hover:bg-white text-gray-800 flex items-center justify-center backdrop-blur-md transition-all shadow-subtle cursor-pointer"
              aria-label="Share Trip"
            >
              <Share2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => toggleSaveTrip(trip.id)}
              className="w-9 h-9 rounded-full bg-white/90 hover:bg-white text-gray-800 flex items-center justify-center backdrop-blur-md transition-all shadow-subtle cursor-pointer"
              aria-label="Save Trip"
            >
              <Heart className={`w-4 h-4 ${isSaved ? 'fill-red-500 text-red-500' : 'text-gray-700'}`} />
            </button>
          </div>
        </div>

        {/* Bottom Banner Title & Destination Pin (Matching Screen 4) */}
        <div className="absolute bottom-6 left-6 right-6">
          <h1 className="font-heading font-extrabold text-2xl sm:text-4xl text-white tracking-tight drop-shadow-sm">
            {trip.name}
          </h1>
          <p className="flex items-center gap-1.5 text-xs sm:text-sm font-medium text-emerald-200/90 mt-1.5 drop-shadow-xs">
            <MapPin className="w-4 h-4 text-emerald-400" />
            <span>{trip.destination}</span>
          </p>
        </div>
      </div>

      {/* 2. STATS BAR & TAGS CARD (Matching Reference Screen 4) */}
      <div className="bg-white rounded-2xl border border-gray-200/90 p-4 sm:p-5 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-4 pb-4 border-b border-gray-100">
          {/* Stat 1: Dates */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-primary flex items-center justify-center shrink-0">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs sm:text-sm font-bold text-gray-900 block">
                {trip.startDate} - {trip.endDate}
              </span>
              <span className="text-xs text-gray-500 font-medium">({trip.durationDays} days)</span>
            </div>
          </div>

          {/* Stat 2: Members joined */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-primary flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs sm:text-sm font-bold text-gray-900 block">
                {(trip.members || []).length} of {trip.maxMembers} joined
              </span>
              <span className="text-xs text-gray-500 font-medium">
                ({Math.max(0, trip.maxMembers - (trip.members || []).length)} spots left)
              </span>
            </div>
          </div>

          {/* Stat 3: Budget per person */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-primary flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs sm:text-sm font-bold text-gray-900 block">
                ₹{(trip.budgetPerPerson ?? 0).toLocaleString()}
              </span>
              <span className="text-xs text-gray-500 font-medium">per person</span>
            </div>
          </div>
        </div>

        {/* Tag Badges row matching Screen 4: Nature, Trekking, Photography, Food */}
        <div className="flex flex-wrap items-center gap-2 pt-4">
          {(trip.preferences && trip.preferences.length > 0 ? trip.preferences : ['Nature', 'Trekking', 'Photography', 'Food']).map(
            (tag) => (
              <span
                key={tag}
                className="px-3.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-primary border border-emerald-200/80"
              >
                {tag}
              </span>
            )
          )}
        </div>
      </div>

      {/* 2.5 TRIP LEADER ROOM CONTROL CENTER (Visible if current user is the Trip Leader) */}
      {isLeader && (
        <div className="bg-gradient-to-r from-emerald-950 via-gray-900 to-emerald-900 text-white rounded-2xl p-4 sm:p-6 border border-emerald-700/40 shadow-xl space-y-3.5 sm:space-y-5 animate-in fade-in slide-in-from-top-2 duration-300">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 border-b border-white/10 pb-3 sm:pb-4">
            <div className="space-y-1.5 sm:space-y-2">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center text-amber-400 shrink-0"><Crown className="w-4 h-4 sm:w-5 sm:h-5" /></div>
                <h3 className="min-w-0 flex-1 font-heading font-bold text-sm sm:text-lg text-white leading-snug"><span className="sm:hidden">Trip Leader Console</span><span className="hidden sm:inline">Trip Leader Room Console</span></h3>
                <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 sm:py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"><span className="sm:hidden">Host</span><span className="hidden sm:inline">Host Control</span></span>
              </div>
              <p className="text-[11px] sm:text-xs text-gray-300 leading-snug sm:leading-relaxed">Manage join requests, room privacy, and companion approvals.</p>
            </div>
            {/* Room Type Toggle, Edit Trip, Delete Trip & Room Code */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                aria-label="Edit Trip & Photos"
                onClick={() => setIsEditTripOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold bg-emerald-400 hover:bg-emerald-300 text-emerald-950 border border-transparent shadow-2xs transition-all cursor-pointer whitespace-nowrap truncate"
              >
                <Pencil className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">Edit Trip</span>
                <span className="hidden sm:inline">Edit Trip &amp; Photos</span>
              </button>
              <button
                type="button"
                aria-label="Delete Trip"
                onClick={() => setIsDeleteTripOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold bg-red-500/20 hover:bg-red-500/35 text-red-100 border border-red-400/40 transition-all cursor-pointer whitespace-nowrap truncate"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">Delete</span>
                <span className="hidden sm:inline">Delete Trip</span>
              </button>
              <button
                type="button"
                onClick={() => setShowRoomTypeConfirm(true)}
                className="inline-flex items-center justify-center sm:justify-start gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-all cursor-pointer whitespace-nowrap truncate"
              >
                {trip.roomType === 'private' ? (
                  <>
                    <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span className="truncate"><span className="sm:hidden">Private</span><span className="hidden sm:inline">Private Room (Click to make Public)</span></span>
                  </>
                ) : (
                  <>
                    <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate"><span className="sm:hidden">Public</span><span className="hidden sm:inline">Public Space (Click to make Private)</span></span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(
                    `${window.location.origin}/trips/${trip.id}?code=${trip.roomCode || 'ROOM'}`
                  );
                  success(`Room code #${trip.roomCode || 'ROOM'} & link copied to clipboard!`);
                }}
                className="inline-flex items-center justify-center sm:justify-start gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white border border-transparent transition-all shadow-xs cursor-pointer whitespace-nowrap truncate"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate"><span className="hidden sm:inline">Room Code: </span>{trip.roomCode || 'ROOM-8492'}</span>
              </button>
            </div>
          </div>

          {/* Pending Applications from Travellers */}
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-300 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-emerald-400" />
                <span>
                  Pending Join Requests (
                  {pendingRequestsCount})
                </span>
              </h4>
              <span className="text-[11px] text-gray-400">
                {Math.max(0, trip.maxMembers - (trip.members || []).length)} spots remaining in room
              </span>
            </div>

            {realPendingRequests.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {realPendingRequests.map((req) => {
                  const isProcessing = processingRequestId === req.id;
                  const reqUser = req.user || {};
                  const applicantCity = reqUser.city && reqUser.city !== 'Not specified' ? reqUser.city : '';
                  const interests = reqUser.travelInterests?.length ? reqUser.travelInterests.join(', ') : '';
                  const subtitle = [applicantCity, interests].filter(Boolean).join(' · ') || 'Traveller';

                  return (
                    <div
                      key={req.id}
                      className="p-3.5 rounded-xl bg-white/5 border border-white/10 hover:border-white/20 transition-all flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start gap-3">
                        <Avatar
                          src={req.user.avatarUrl}
                          name={req.user.name}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <h5 className="font-semibold text-xs sm:text-sm text-white truncate">
                              {req.user.name}
                            </h5>
                            <span className="text-[10px] text-gray-400">
                              {formatRequestDate(req.requestedAt)}
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-300">
                            {subtitle}
                          </p>
                          {req.message && (
                            <p className="text-xs text-gray-200 mt-1 italic bg-black/20 p-2 rounded-lg border border-white/5">
                              "{req.message}"
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={async () => {
                            const targetReqId = req.id || req.user.id;
                            setProcessingRequestId(req.id);
                            try {
                              await tripsApi.declineRequest(trip.id, targetReqId);
                              declineJoinRequest(trip.id, req.user.id, req.id, true);
                              setRealPendingRequests((prev) =>
                                prev.filter((r) => r.id !== req.id && r.user.id !== req.user.id)
                              );
                              setPendingRequestsCount((prev) => Math.max(0, prev - 1));
                              info(`Declined join request from ${req.user.name}`);
                              await fetchTripRequests();
                              await refreshTrips();
                            } catch (err: any) {
                              error(err?.message || 'Failed to decline request');
                            } finally {
                              setProcessingRequestId(null);
                            }
                          }}
                          className="px-2 py-2 rounded-lg text-xs font-semibold bg-white/10 hover:bg-red-500/20 text-gray-300 hover:text-red-300 border border-white/10 transition-colors flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>{isProcessing ? 'Updating...' : 'Decline'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={async () => {
                            const targetReqId = req.id || req.user.id;
                            setProcessingRequestId(req.id);
                            try {
                              await tripsApi.acceptRequest(trip.id, targetReqId);
                              acceptJoinRequest(trip.id, req.user.id, req.user, req.id, true);

                              // Optimistically remove from pending requests list
                              setRealPendingRequests((prev) =>
                                prev.filter((r) => r.id !== req.id && r.user.id !== req.user.id)
                              );
                              setPendingRequestsCount((prev) => Math.max(0, prev - 1));

                              success(
                                `Accepted ${req.user.name} into the trip room! Notification and email confirmation sent.`,
                                'Member Approved 🎉'
                              );

                              await fetchTripRequests();
                              await refreshTrips();
                            } catch (err: any) {
                              error(err?.message || 'Failed to accept request. Please try again.');
                            } finally {
                              setProcessingRequestId(null);
                            }
                          }}
                          className="px-2 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors flex items-center justify-center gap-1 shadow-xs cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{isProcessing ? 'Accepting...' : 'Accept to Room'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-white/5 border border-dashed border-white/15 text-center text-xs text-gray-300">
                <p>
                  🌐 Your Public Space is live on Tripzobox! Any traveller can request to join. When someone applies, you can review and accept them right here.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. MAIN CONTENT: STAT CARDS + TABS (LEFT 2 COLS) & SIDEBAR (RIGHT 1 COL) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4 lg:gap-6">
        {/* Left 2 Columns */}
        <div className="lg:col-span-2 min-w-0 space-y-3 lg:space-y-6">
          {/* THREE STAT CARDS (Matching Reference Screen 7: Members, Difficulty, Type) */}
          <div className="grid grid-cols-3 gap-1.5 sm:gap-3 lg:gap-4">
            {/* Stat Card 1: Members */}
            <div className="bg-white rounded-2xl border border-border p-2 sm:p-4 lg:p-5 shadow-card flex flex-col sm:flex-row items-center gap-1.5 sm:gap-3 lg:gap-4 text-center sm:text-left">
              <div className="w-8 h-8 sm:w-10 sm:h-10 lg:w-12 lg:h-12 rounded-xl bg-accent/35 text-primary flex items-center justify-center shrink-0">
                <Users className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <div className="font-heading font-bold text-xs sm:text-base lg:text-lg text-text truncate">
                  {(trip.members || []).length}/{trip.maxMembers}
                </div>
                <div className="text-[11px] sm:text-xs text-text-muted font-medium">Members</div>
              </div>
            </div>

            {/* Stat Card 2: Difficulty */}
            <div className="bg-white rounded-2xl border border-border p-2 sm:p-4 lg:p-5 shadow-card flex flex-col sm:flex-row items-center gap-1.5 sm:gap-3 lg:gap-4 text-center sm:text-left">
              <div className="w-8 h-8 sm:w-10 sm:h-10 lg:w-12 lg:h-12 rounded-xl bg-accent/35 text-primary flex items-center justify-center shrink-0">
                <Mountain className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <div className="font-heading font-bold text-xs sm:text-base lg:text-lg text-text capitalize truncate">
                  {trip.difficulty || 'Medium'}
                </div>
                <div className="text-[11px] sm:text-xs text-text-muted font-medium">Difficulty</div>
              </div>
            </div>

            {/* Stat Card 3: Type */}
            <div className="bg-white rounded-2xl border border-border p-2 sm:p-4 lg:p-5 shadow-card flex flex-col sm:flex-row items-center gap-1.5 sm:gap-3 lg:gap-4 text-center sm:text-left">
              <div className="w-8 h-8 sm:w-10 sm:h-10 lg:w-12 lg:h-12 rounded-xl bg-accent/35 text-primary flex items-center justify-center shrink-0">
                <Compass className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <div className="font-heading font-bold text-xs sm:text-base lg:text-lg text-text truncate">
                  {trip.tripType === 'solo' ? 'Solo' : trip.tripType === 'couple' ? 'Couple' : 'Group'}
                </div>
                <div className="text-[11px] sm:text-xs text-text-muted font-medium">Type</div>
              </div>
            </div>
          </div>

          {/* Post-Trip Notification Banner */}
          {isTripCompleted && isUserParticipant && (
            <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-emerald-700 via-[#0D5A46] to-teal-800 text-white shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-in fade-in">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-white/20 text-white flex items-center justify-center shrink-0 border border-white/20">
                  <Star className="w-6 h-6 fill-amber-300 text-amber-300" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-400 text-emerald-950 uppercase">
                      Trip Completed
                    </span>
                    <span className="text-xs text-emerald-100">
                      {eligibilityData?.canReviewCount ?? 0} companion{(eligibilityData?.canReviewCount ?? 0) === 1 ? '' : 's'} awaiting rating
                    </span>
                  </div>
                  <h4 className="font-heading font-bold text-sm sm:text-base mt-1 text-white">
                    Rate Your Travel Companions
                  </h4>
                  <p className="text-xs text-emerald-100/90 mt-0.5 max-w-xl leading-relaxed">
                    How was your experience travelling with fellow group members? Verified reviews help travellers build trust across TripzoBox.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('rate' as any)}
                className="px-4 py-2.5 rounded-xl bg-white text-emerald-900 font-bold text-xs hover:bg-emerald-50 transition shadow-xs self-start sm:self-auto shrink-0 flex items-center gap-1.5 cursor-pointer"
              >
                <Star className="w-3.5 h-3.5 fill-emerald-800 text-emerald-800" />
                <span>Rate Travellers Section &rarr;</span>
              </button>
            </div>
          )}

          {/* TABS CONTAINER */}
          <div id="trip-main-details" className="scroll-mt-24 bg-white rounded-2xl border border-border p-3 sm:p-4 lg:p-6 shadow-subtle">
            {/* Tabs */}
            <div className="hidden sm:block"><Tabs
              tabs={tabs}
              activeTab={activeTab}
              onChange={(tabId) => setActiveTab(tabId as any)}
              variant="underline"
            /></div>
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-border sm:hidden" aria-label="Trip details">
              {tabs.map((tab) => <button key={tab.id} type="button" aria-pressed={activeTab === tab.id} onClick={() => setActiveTab(tab.id as any)} className={`whitespace-nowrap px-3 py-3 text-[11px] font-semibold border-b-2 shrink-0 ${activeTab === tab.id ? 'border-primary text-primary' : 'border-transparent text-text-muted'}`}>{tab.label}</button>)}
            </div>

            {/* TAB: ABOUT */}
            {activeTab === 'about' && (
              <div className="pt-3 sm:pt-4 lg:pt-6 space-y-6">
                <div>
                  <h4 className="font-heading font-semibold text-base text-text mb-2">
                    About this trip
                  </h4>
                  <p className="text-sm text-text-muted leading-relaxed">
                    {trip.description}
                  </p>
                </div>

                {/* Trip Inclusions (Matching Screen 4) */}
                <div className="pt-4 border-t border-border">
                  <h4 className="font-heading font-semibold text-base text-text mb-3">
                    Trip Inclusions
                  </h4>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-light-bg border border-border text-xs font-semibold text-text shadow-2xs">
                      <Car className="w-4 h-4 text-primary" />
                      <span>Transport</span>
                    </div>
                    <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-light-bg border border-border text-xs font-semibold text-text shadow-2xs">
                      <Home className="w-4 h-4 text-primary" />
                      <span>Accommodation</span>
                    </div>
                    <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-light-bg border border-border text-xs font-semibold text-text shadow-2xs">
                      <Utensils className="w-4 h-4 text-primary" />
                      <span>Meals (breakfast + dinner)</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('itinerary')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary mt-3 hover:underline cursor-pointer"
                  >
                    <span>View More</span>
                    <span>&gt;</span>
                  </button>
                </div>

                {/* Trip Highlights Chips */}
                <div>
                  <h4 className="font-heading font-semibold text-base text-text mb-3">
                    Trip Highlights
                  </h4>
                  <div className="flex flex-wrap gap-2.5">
                    {(trip.highlights || []).map((h, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-2 text-xs bg-light-bg text-text font-medium px-3.5 py-2 rounded-full border border-border shadow-xs"
                      >
                        <span className="w-5 h-5 rounded-full bg-accent/40 flex items-center justify-center shrink-0">
                          {getHighlightIcon(h)}
                        </span>
                        <span>{h}</span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Compatibility match box */}
                <div className="bg-accent-light border border-accent rounded-2xl p-4 flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-primary text-white flex items-center justify-center font-bold text-xs shrink-0">
                    {trip.compatibilityScore || 94}%
                  </div>
                  <div>
                    <h5 className="text-xs font-bold text-text uppercase tracking-wider font-heading">
                      Compatibility Fit Score
                    </h5>
                    <p className="text-xs text-text-muted mt-0.5 leading-relaxed">
                      Based on your shared interests in nature, photography, and gentle hiking pace.
                    </p>
                    <p className="text-[11px] text-text-subtle mt-1.5 italic">
                      *Note: Compatibility reflects travel preference fit only, never a safety endorsement.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* TAB: ITINERARY */}
            {activeTab === 'itinerary' && (
              <div className="pt-3 sm:pt-4 lg:pt-6 space-y-4">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-heading font-semibold text-base text-text">
                    Day-by-Day Plan
                  </h4>
                  {isLeader && (
                    <button
                      type="button"
                      onClick={handleOpenItineraryModal}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary/10 hover:bg-primary text-primary hover:text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{trip.itinerary && trip.itinerary.length > 0 ? 'Edit Plan' : 'Add Day Plan'}</span>
                    </button>
                  )}
                </div>

                <div className="space-y-3">
                  {trip.itinerary && trip.itinerary.length > 0 ? (
                    trip.itinerary.map((item) => (
                      <div
                        key={item.day}
                        className="p-4 rounded-xl bg-light-bg border border-border flex items-start gap-3.5"
                      >
                        <div className="w-8 h-8 rounded-lg bg-primary text-white font-bold text-xs flex items-center justify-center shrink-0">
                          D{item.day}
                        </div>
                        <div className="flex-1 min-w-0">
                          <h5 className="font-semibold text-sm text-text">{item.title}</h5>
                          <p className="text-xs text-text-muted mt-1 leading-relaxed whitespace-pre-line">
                            {item.desc || 'No detailed activity description added for this day.'}
                          </p>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="p-8 rounded-2xl border-2 border-dashed border-gray-200 bg-gray-50/60 text-center space-y-3">
                      <Calendar className="w-10 h-10 text-emerald-600/50 mx-auto" />
                      <div>
                        <h5 className="font-bold text-sm text-gray-900">No day-by-day plan added yet</h5>
                        <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                          {isLeader
                            ? 'As trip leader, outline your planned daily schedule, routes, and activities so travellers know what to expect.'
                            : 'The trip leader has not published daily schedule details for this trip yet.'}
                        </p>
                      </div>
                      {isLeader && (
                        <button
                          type="button"
                          onClick={handleOpenItineraryModal}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-hover transition-colors shadow-2xs cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Add Day-by-Day Plan</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB: MEMBERS */}
            {activeTab === 'members' && (
              <div className="pt-3 sm:pt-4 lg:pt-6 space-y-4">
                <h4 className="font-heading font-semibold text-base text-text mb-3">
                  Trip Travellers ({(trip.members || []).length}/{trip.maxMembers})
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {(trip.members || []).map((member) => (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => setSelectedTraveller(member as any)}
                      aria-label={`View ${member.name}'s profile`}
                      className="w-full p-3.5 rounded-xl bg-light-bg border border-border flex items-center gap-3 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors"
                    >
                      <Avatar src={member.avatarUrl} name={member.name} size="md" />
                      <div className="min-w-0 text-left">
                        <div className="flex items-center gap-2">
                          <p className="font-semibold text-sm text-text truncate">{member.name}</p>
                          {member.id === trip.leader?.id && (
                            <span className="text-[10px] font-semibold bg-primary text-white px-2 py-0.2 rounded-full">
                              Leader
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-text-muted truncate">{member.city}, {member.country || 'India'}</p>
                        <div className="mt-1">
                          <VerificationBadges user={member} size="xs" />
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* TAB: RATE TRAVELLERS */}
            {activeTab === 'rate' && (
              <div className="pt-3 sm:pt-4 lg:pt-6 space-y-5 text-left">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-gray-100">
                  <div>
                    <h4 className="font-heading font-bold text-base sm:text-lg text-gray-900 flex items-center gap-2">
                      <Star className="w-5 h-5 fill-amber-400 text-amber-400" />
                      <span>Rate Fellow Travellers</span>
                    </h4>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Confirmed companions on this completed journey. You can submit one rating per traveller.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                      {eligibilityData?.participants?.filter((p) => p.hasReviewed).length || 0} /{' '}
                      {eligibilityData?.participants?.length || 0} Reviewed
                    </span>
                  </div>
                </div>

                {/* Companions Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {(eligibilityData?.participants && eligibilityData.participants.length > 0
                    ? eligibilityData.participants
                    : [
                      ...(trip?.leader && user?.id && trip.leader.id !== user.id
                        ? [{ id: trip.leader.id, name: trip.leader.name || 'Trip Leader', avatarUrl: trip.leader.avatarUrl || '', role: 'leader', hasReviewed: false }]
                        : []),
                      ...(trip?.members || [])
                        .filter((m) => m && user?.id && m.id !== user.id)
                        .map((m) => ({ id: m.id, name: m.name || 'Traveler', avatarUrl: m.avatarUrl || '', role: 'member', hasReviewed: false })),
                    ]
                  ).map((comp: any) => {
                    const hasSubmitted = comp.hasReviewed;
                    return (
                      <div
                        key={comp.id}
                        className="p-4 rounded-2xl bg-white border border-gray-200 shadow-2xs flex flex-col justify-between gap-3 hover:border-emerald-300 transition-all text-left"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar src={comp.avatarUrl} name={comp.name} size="md" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <h5 className="font-bold text-sm text-gray-900 truncate">{comp.name}</h5>
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${comp.role === 'leader'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-gray-100 text-gray-600'
                                  }`}>
                                  {comp.role === 'leader' ? 'Trip Leader' : 'Traveller'}
                                </span>
                              </div>
                              <p className="text-xs text-gray-500 mt-0.5">Verified Journey Participant</p>
                            </div>
                          </div>

                          {/* Status Badge */}
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${hasSubmitted
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}
                          >
                            {hasSubmitted ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-700 stroke-[2.5]" />
                                <span>Submitted</span>
                              </>
                            ) : (
                              <>
                                <Clock className="w-3.5 h-3.5 text-amber-600" />
                                <span>Pending</span>
                              </>
                            )}
                          </span>
                        </div>

                        {/* Action Button */}
                        <div className="pt-2 border-t border-gray-100 flex items-center justify-between">
                          <span className="text-[11px] text-gray-400">
                            {hasSubmitted ? 'Rating recorded' : 'Awaiting your rating'}
                          </span>

                          {hasSubmitted ? (
                            <button
                              type="button"
                              onClick={() => handleOpenReview(comp.id, comp.name, comp.avatarUrl, comp.reviewData, true)}
                              className="px-3.5 py-1.5 rounded-xl border border-gray-200 text-gray-700 text-xs font-semibold hover:bg-gray-50 transition cursor-pointer flex items-center gap-1.5"
                            >
                              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                              <span>View Your Rating</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenReview(comp.id, comp.name, comp.avatarUrl, undefined, false)}
                              className="px-4 py-1.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-hover transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                            >
                              <Star className="w-3.5 h-3.5 fill-white" />
                              <span>Rate Traveller</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB: CHAT */}
            {activeTab === 'chat' && (
              <div className="pt-3 sm:pt-4 lg:pt-6 space-y-4">
                {!canAccessGroupChat ? (
                  <div className="bg-light-bg rounded-xl p-6 border border-border text-center space-y-3">
                    <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-primary flex items-center justify-center mx-auto">
                      <MessageSquare className="w-5 h-5" />
                    </div>
                    <h4 className="font-heading font-bold text-sm sm:text-base text-text">
                      Trip Group Chat
                    </h4>
                    <p className="text-xs sm:text-sm text-text-muted max-w-md mx-auto">
                      {!isLoggedIn
                        ? 'Sign in and join this trip to coordinate and chat with group members.'
                        : 'Only confirmed members and the trip leader can view and send messages in this group.'}
                    </p>
                    {!isLoggedIn && (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={() => navigate('/login', { state: { from: location } })}
                      >
                        Sign In to Chat
                      </Button>
                    )}
                  </div>
                ) : (
                  <>
                    <div
                      ref={chatScrollRef}
                      className="bg-light-bg rounded-xl p-4 border border-border h-64 sm:h-72 overflow-y-auto space-y-3 flex flex-col"
                    >
                      {isLoadingChat && chatMessages.length === 0 ? (
                        <div className="m-auto text-center text-xs text-text-muted flex items-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin text-primary" />
                          <span>Loading group conversation...</span>
                        </div>
                      ) : chatMessages.length === 0 ? (
                        <div className="m-auto text-center space-y-1.5 px-4">
                          <MessageSquare className="w-6 h-6 text-primary/70 mx-auto" />
                          <p className="text-xs sm:text-sm font-medium text-text">
                            No messages yet
                          </p>
                          <p className="text-xs text-text-muted">
                            Say hello to everyone on {trip.name}. Messages notify all trip members.
                          </p>
                        </div>
                      ) : (
                        chatMessages.map((msg) => {
                          const isCurrentUser = Boolean(user?.id && msg?.sender?.id && msg.sender.id === user.id);
                          return (
                            <div
                              key={msg.id}
                              className={`flex items-end gap-2 max-w-[85%] ${isCurrentUser ? 'self-end flex-row-reverse' : 'self-start'
                                }`}
                            >
                              <Avatar
                                src={msg?.sender?.avatarUrl}
                                name={msg?.sender?.name || 'Traveller'}
                                size="xs"
                              />
                              <div className={`flex flex-col min-w-0 ${isCurrentUser ? 'items-end' : 'items-start'}`}>
                                <div className="flex items-center gap-1.5 text-[11px] text-text-muted mb-0.5">
                                  <span className="font-semibold text-text truncate max-w-[140px]">
                                    {msg?.sender?.name || 'Traveller'}
                                  </span>
                                  <span>· {formatChatTime(msg.createdAt, msg.time || msg.timestamp)}</span>
                                </div>
                                <div
                                  className={`px-3.5 py-2.5 rounded-2xl text-xs sm:text-sm leading-relaxed break-words [overflow-wrap:anywhere] ${isCurrentUser
                                      ? 'bg-primary text-white rounded-br-none'
                                      : 'bg-white text-text border border-border rounded-bl-none'
                                    }`}
                                >
                                  {msg.text}
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Chat Input */}
                    <form onSubmit={handleSendMessage} className="flex gap-2">
                      <input
                        type="text"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder="Write a message to the group..."
                        aria-label="Write a message to the group"
                        className="min-w-0 flex-1 bg-white text-sm rounded-xl border border-border px-3.5 sm:px-4 py-2.5 outline-none focus:border-primary"
                      />
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        disabled={isSendingChat || !chatInput.trim()}
                        icon={<Send className="w-4 h-4" />}
                      >
                        {isSendingChat ? 'Sending...' : 'Send'}
                      </Button>
                    </form>
                  </>
                )}
              </div>
            )}

          </div>
          <section className="rounded-2xl border border-border bg-white p-3 sm:p-4 lg:p-6 shadow-subtle" aria-labelledby="trip-info-heading">
            <h3 id="trip-info-heading" className="font-heading font-bold text-base text-text mb-3">More about this trip</h3>
            <div className="grid grid-cols-3 gap-2" aria-label="Additional trip information">
              {([{ id: 'reviews', label: 'Reviews' }, { id: 'images', label: 'Photos' }, { id: 'contact', label: 'Contact' }] as const).map((item) => <button key={item.id} type="button" aria-pressed={infoTab === item.id} onClick={() => setInfoTab(item.id)} className={`rounded-xl py-2.5 text-xs sm:text-sm font-semibold border transition-colors ${infoTab === item.id ? 'bg-primary text-white border-primary' : 'bg-light-bg text-text-muted border-border hover:border-primary'}`}>{item.label}</button>)}
            </div>            {/* TAB: REVIEWS */}
            {infoTab === 'reviews' && (
              <div className="pt-3 sm:pt-4 lg:pt-6 space-y-4">
                <h4 className="font-heading font-semibold text-base text-text mb-3">
                  Past Traveller Feedback
                </h4>
                {trip.reviews && trip.reviews.length > 0 ? (
                  <div className="space-y-3">
                    {trip.reviews.map((rev) => (
                      <div key={rev.id} className="p-4 rounded-xl bg-light-bg border border-border space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Avatar src={rev.author.avatarUrl} name={rev.author.name} size="xs" />
                            <span className="text-xs font-semibold text-text">{rev.author.name}</span>
                          </div>
                          <StarRating value={rev.rating} readOnly size="sm" />
                        </div>
                        <p className="text-xs text-text-muted italic">"{rev.comment}"</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-6 rounded-2xl border border-dashed border-gray-200 bg-gray-50/50 text-center">
                    <p className="text-xs text-gray-500">No traveller feedback or reviews yet for this trip.</p>
                  </div>
                )}
              </div>
            )}
            {infoTab === 'images' && (() => {
              const tripImages = [...new Set([trip.coverImageUrl, ...(trip.galleryImages || [])])].filter(Boolean);
              return (
                <div className="pt-3 sm:pt-4 lg:pt-6 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="font-heading font-semibold text-base text-text">Trip Images</h4>
                    <div className="flex items-center gap-2.5">
                      {isLeader && (
                        <button
                          type="button"
                          onClick={() => setIsEditTripOpen(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit Photos
                        </button>
                      )}
                      <span className="text-xs text-text-muted">
                        {tripImages.length} {tripImages.length === 1 ? 'Photo' : 'Photos'}
                      </span>
                    </div>
                  </div>
                  <EcommerceImageGallery
                    images={tripImages}
                    title={trip.name}
                  />
                </div>
              );
            })()}

            {infoTab === 'contact' && (
              <div className="pt-3 sm:pt-4 lg:pt-6 space-y-4">
                <h4 className="font-heading font-semibold text-base text-text">Contact Information</h4>
                <div className="rounded-xl bg-light-bg border border-border p-4 space-y-4">
                  <div className="flex items-center gap-3">
                    <Avatar src={trip.leader?.avatarUrl || ''} name={trip.leader?.name || 'Trip Leader'} size="md" />
                    <div>
                      <p className="font-semibold text-sm text-text">{trip.leader?.name || 'Trip Leader'}</p>
                      <p className="text-xs text-text-muted">Trip leader · {trip.leader?.city || 'India'}, {trip.leader?.country || 'India'}</p>
                    </div>
                  </div>
                  {trip.contactInformation?.email && (
                    <p className="text-sm text-text-muted">Email: <a href={`mailto:${trip.contactInformation.email}`} className="text-primary break-all hover:underline">{trip.contactInformation.email}</a></p>
                  )}
                  {trip.contactInformation?.phone && (
                    <p className="text-sm text-text-muted">Phone: <a href={`tel:${trip.contactInformation.phone}`} className="text-primary hover:underline">{trip.contactInformation.phone}</a></p>
                  )}
                  {!trip.contactInformation?.email && !trip.contactInformation?.phone && (
                    <p className="text-sm text-text-muted">The trip leader hasn't shared an email or phone number. Ask your questions in the trip chat.</p>
                  )}
                  <Button variant="secondary" size="sm" onClick={() => { setActiveTab('chat'); document.getElementById('trip-main-details')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} icon={<Send className="w-4 h-4" />}>Open Trip Chat</Button>
                </div>
              </div>
            )}


          </section>
        </div>

        {/* Right Column: Leader Card & Trip Rules & Action Button (Matching Screen 4) */}
        <div className="space-y-4">
          {/* Trip Organizer Card (Matching Screen 4) */}
          <div className="bg-white rounded-2xl border border-border p-5 shadow-xs text-left">
            <h4 className="font-heading font-bold text-sm sm:text-base text-text mb-3">
              Trip Organizer
            </h4>
            <div className="flex items-center gap-3">
              <Avatar src={trip.leader?.avatarUrl || ''} name={trip.leader?.name || 'Trip Leader'} size="md" />
              <div className="flex-1 min-w-0">
                <h5 className="font-bold text-sm text-text truncate">{trip.leader?.name || 'Trip Leader'}</h5>
                <p className="text-xs text-text-muted mt-0.5">
                  Trip Leader · {trip.leader?.stats?.trips || 1} trips
                </p>
                <div className="mt-1.5">
                  <VerificationBadges user={trip.leader || {}} size="xs" />
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => trip.leader && setSelectedTraveller(trip.leader)}
              className="w-full mt-3.5 py-2 px-3 rounded-xl border border-gray-200 hover:border-primary text-xs font-semibold text-text hover:text-primary transition-colors cursor-pointer text-center"
            >
              View Profile & Badges
            </button>
          </div>

          {/* Safety & Emergency Help Card */}
          <div className="bg-gradient-to-br from-red-50 to-amber-50 rounded-2xl border border-red-200/80 p-5 shadow-xs text-left space-y-3">
            <div className="flex items-center gap-2.5 text-red-700">
              <ShieldAlert className="w-5 h-5 shrink-0" />
              <h4 className="font-heading font-bold text-sm text-gray-900">
                Trust & Emergency Help
              </h4>
            </div>
            <p className="text-xs text-gray-600 leading-relaxed">
              Quick access to 112, 100, 108 helplines and real-time itinerary sharing with your trusted contacts.
            </p>
            <button
              type="button"
              onClick={() => setEmergencyModalOpen(true)}
              className="w-full py-2 px-3 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors flex items-center justify-center gap-2"
            >
              <PhoneCall className="w-3.5 h-3.5" /> Emergency Help & Sharing
            </button>
            <button
              type="button"
              onClick={() => handleOpenReport('trip', trip.id, trip.name || trip.destination)}
              className="w-full py-1 text-center text-xs text-gray-500 hover:text-red-600 font-medium transition-colors flex items-center justify-center gap-1.5"
            >
              <Flag className="w-3.5 h-3.5" /> Report Safety Concern on Trip
            </button>
          </div>

          {/* Trip Rules (Dynamic, View All Modal & Leader Editable) */}
          <div className="bg-white rounded-2xl border border-border p-5 shadow-xs text-left">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h4 className="font-heading font-bold text-sm sm:text-base text-text">
                Trip Rules
                <span className="ml-1.5 text-xs font-semibold text-text-muted">
                  ({activeTripRules.length})
                </span>
              </h4>
              {isLeader && (
                <button
                  type="button"
                  onClick={() => handleOpenRulesModal(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-primary bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/70 transition-colors cursor-pointer"
                >
                  <Pencil className="w-3 h-3" />
                  <span>Edit</span>
                </button>
              )}
            </div>
            <div className="space-y-2.5">
              {activeTripRules.slice(0, 3).map((rule, idx) => (
                <div key={`${rule}-${idx}`} className="flex items-start gap-2 text-xs text-text-muted">
                  <Check className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                  <span className="break-words">{rule}</span>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => handleOpenRulesModal(false)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary mt-3 hover:underline cursor-pointer"
            >
              <span>
                {activeTripRules.length > 3 ? `View All (${activeTripRules.length})` : 'View All'}
              </span>
              <span>&gt;</span>
            </button>
          </div>

          {/* Request to Join / Leader Actions CTA (Matching Screen 4) */}
          <div className="bg-white rounded-2xl border border-border p-4 shadow-xs text-left space-y-2.5">
            {isLeader ? (
              <div className="space-y-2">
                <Link
                  to={`/app/trips/${trip.id}/console`}
                  className="w-full py-3 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors block text-center"
                >
                  Trip Leader Console
                </Link>
                <Link
                  to={`/app/trips/${trip.id}/requests`}
                  className="w-full py-2.5 rounded-xl border border-primary text-primary hover:bg-emerald-50 font-semibold text-xs transition-colors block text-center"
                >
                  Join Requests ({pendingRequestsCount})
                </Link>
              </div>
            ) : joinStatus === 'accepted' ? (
              <div className="w-full py-3 rounded-xl bg-emerald-50 text-primary font-semibold text-xs sm:text-sm text-center border border-emerald-200">
                Joined ✓ (See you on the trip!)
              </div>
            ) : joinStatus === 'pending' ? (
              <div className="w-full py-3 rounded-xl bg-amber-50 text-amber-700 font-semibold text-xs sm:text-sm text-center border border-amber-200">
                Request Pending Review...
              </div>
            ) : (
              <button
                type="button"
                onClick={handleJoinClick}
                className="w-full py-3.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold text-sm shadow-xs transition-colors cursor-pointer"
              >
                Request to Join
              </button>
            )}

            {/* Quick Leader Tools link if not leader to let user preview console & requests */}
            {!isLeader && (
              <div className="pt-2 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-500">
                <span>Trip Leader preview:</span>
                <Link
                  to={`/app/trips/${trip.id}/console`}
                  className="font-semibold text-primary hover:underline"
                >
                  Leader Console &rarr;
                </Link>
              </div>
            )}
          </div>

          {/* Members Stack Card */}
          <div className="bg-white rounded-2xl border border-border p-5 shadow-card text-left">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-3">
              <h4 className="font-heading font-bold text-sm text-text">
                Members ({(trip.members || []).length}/{trip.maxMembers})
              </h4>
              <span className="text-xs font-semibold text-primary">
                {Math.max(0, trip.maxMembers - (trip.members || []).length)} spots left
              </span>
            </div>

            <AvatarGroup users={trip.members || []} max={5} size="md" className="py-1" />
          </div>
        </div>
      </div>
      <Modal isOpen={selectedTraveller !== null} onClose={() => setSelectedTraveller(null)} title="Traveller Profile & Trust">
        {selectedTraveller && <div className="space-y-4 text-left">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <Avatar src={selectedTraveller.avatarUrl} name={selectedTraveller.name} size="lg" />
              <div className="min-w-0 flex-1">
                <h3 className="font-heading font-bold text-lg text-text break-words">{selectedTraveller.name}</h3>
                <p className="text-xs text-text-muted">@{selectedTraveller.username || selectedTraveller.name.toLowerCase().replace(/\s+/g, '_')}</p>
                <p className="text-sm text-text-muted mt-0.5">{selectedTraveller.city || 'India'}, {selectedTraveller.country || 'India'}</p>
                {selectedTraveller.id === trip.leader?.id && <span className="text-xs font-semibold text-primary block mt-0.5">Trip Leader</span>}
                <div className="mt-2">
                  <VerificationBadges user={selectedTraveller} size="xs" showLabels />
                </div>
              </div>
            </div>
            {user?.id !== selectedTraveller.id && (
              <button
                type="button"
                disabled={travellerFollowBusy}
                onClick={() => void handleToggleTravellerFollow()}
                className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1 transition-all cursor-pointer disabled:opacity-60 ${
                  travellerFollowState?.isFollowing
                    ? 'bg-emerald-50 text-primary border-emerald-200 hover:bg-emerald-100'
                    : 'bg-primary text-white border-primary hover:bg-primary-hover'
                }`}
              >
                {travellerFollowBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : travellerFollowState?.isFollowing ? (
                  <>
                    <span>Following</span>
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  </>
                ) : (
                  <span>Follow</span>
                )}
              </button>
            )}
          </div>
          {selectedTraveller.bio && <p className="text-sm text-text leading-relaxed">{selectedTraveller.bio}</p>}
          <div className="flex flex-wrap gap-2">
            {(selectedTraveller.travelInterests || ['Exploring', 'Adventure', 'Nature']).map((interest) => (
              <span key={interest} className="rounded-full bg-primary/10 text-primary px-3 py-1 text-xs">
                {interest}
              </span>
            ))}
          </div>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl bg-light-bg p-3 text-sm">
            <div><dt className="text-xs text-text-muted">Trips</dt><dd className="font-semibold text-text">{selectedTraveller.stats?.trips ?? 0}</dd></div>
            <div><dt className="text-xs text-text-muted">Stories</dt><dd className="font-semibold text-text">{selectedTraveller.stats?.stories ?? 0}</dd></div>
            <div><dt className="text-xs text-text-muted">Followers</dt><dd className="font-semibold text-text">{travellerFollowState?.followersCount ?? selectedTraveller.stats?.followers ?? 0}</dd></div>
            <div><dt className="text-xs text-text-muted">Following</dt><dd className="font-semibold text-text">{travellerFollowState?.followingCount ?? selectedTraveller.stats?.following ?? 0}</dd></div>
          </dl>
          <div className="flex justify-end">
            <Link
              to={
                user?.id === selectedTraveller.id
                  ? '/app/profile'
                  : `${isInApp ? '/app' : ''}/users/${selectedTraveller.id}`
              }
              onClick={() => setSelectedTraveller(null)}
              className="text-xs font-semibold text-primary hover:underline"
            >
              Open Full Profile &rarr;
            </Link>
          </div>

          {/* Safety Actions on this Traveller */}
          {user && user.id !== selectedTraveller.id && (
            <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const comp = eligibilityData?.participants?.find((p) => p.id === selectedTraveller.id);
                  const travellerId = selectedTraveller.id;
                  const travellerName = selectedTraveller.name;
                  const travellerAvatar = selectedTraveller.avatarUrl;
                  setSelectedTraveller(null);
                  handleOpenReview(
                    travellerId,
                    travellerName,
                    travellerAvatar,
                    comp?.reviewData,
                    Boolean(comp?.hasReviewed)
                  );
                }}
                className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-semibold shadow-2xs transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Star className="w-3.5 h-3.5 fill-white" />
                <span>
                  {eligibilityData?.participants?.find((p) => p.id === selectedTraveller.id)?.hasReviewed
                    ? 'View Your Review'
                    : 'Leave Review'}
                </span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const travellerName = selectedTraveller.name;
                    const travellerId = selectedTraveller.id;
                    setSelectedTraveller(null);
                    try {
                      await safetyApi.blockUser(travellerId, 'Blocked from trip page');
                      success(`Blocked ${travellerName}`);
                    } catch (err: any) {
                      info(err?.response?.data?.message || 'Action completed');
                    }
                  }}
                  className="px-3 py-1.5 border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-xl text-xs font-medium transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <UserX className="w-3.5 h-3.5" /> Block
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const travellerName = selectedTraveller.name;
                    const travellerId = selectedTraveller.id;
                    setSelectedTraveller(null);
                    handleOpenReport('user', travellerId, travellerName);
                  }}
                  className="px-3 py-1.5 text-red-600 hover:bg-red-50 rounded-xl text-xs font-medium transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5" /> Report
                </button>
              </div>
            </div>
          )}
        </div>}
      </Modal>

      {/* Confirmation Modal to change between Public Space and Private Room */}
      <Modal
        isOpen={showRoomTypeConfirm}
        onClose={() => setShowRoomTypeConfirm(false)}
        title={trip.roomType === 'private' ? 'Make Trip Public?' : 'Make Trip Private?'}
        maxWidth="md"
      >
        <div className="space-y-4 text-left pt-1">
          <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-gray-50 border border-gray-100">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${trip.roomType === 'private'
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-amber-100 text-amber-700'
                }`}
            >
              {trip.roomType === 'private' ? (
                <Globe className="w-6 h-6" />
              ) : (
                <Lock className="w-6 h-6" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="font-heading font-bold text-sm text-gray-900">
                {trip.roomType === 'private'
                  ? 'Switch to a Public Space'
                  : 'Switch to a Private Room'}
              </h4>
              <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                {trip.roomType === 'private'
                  ? 'Your trip will be discoverable by all travellers on the Explore & Trips pages. Anyone can discover your itinerary and submit join requests.'
                  : `Your trip will be hidden from public discovery. Only travellers with the direct room link or Room Code (${trip.roomCode || 'ROOM-8492'}) will be able to view and request to join.`}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-gray-100 p-3 bg-white text-xs space-y-2 text-gray-600">
            <div className="flex items-center justify-between">
              <span className="text-gray-400">Current status:</span>
              <span className="font-semibold text-gray-800">
                {trip.roomType === 'private' ? '🔒 Private Room' : '🌐 Public Space'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-gray-400">New status:</span>
              <span
                className={`font-semibold ${trip.roomType === 'private' ? 'text-emerald-700' : 'text-amber-700'
                  }`}
              >
                {trip.roomType === 'private' ? '🌐 Public Space' : '🔒 Private Room'}
              </span>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-gray-100">
            <button
              type="button"
              onClick={() => setShowRoomTypeConfirm(false)}
              className="px-4 py-2.5 rounded-xl border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmRoomTypeChange}
              className={`px-5 py-2.5 rounded-xl text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer ${trip.roomType === 'private'
                  ? 'bg-primary hover:bg-primary-hover'
                  : 'bg-amber-600 hover:bg-amber-700'
                }`}
            >
              {trip.roomType === 'private' ? 'Yes, Make Public' : 'Yes, Make Private'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Trust & Safety Modals */}
      <ReportModal
        isOpen={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        targetType={reportTarget.type}
        targetId={reportTarget.id}
        targetName={reportTarget.name}
      />
      {trip && (
        <>
          <SubmitReviewModal
            isOpen={reviewModalOpen}
            onClose={() => setReviewModalOpen(false)}
            onSuccess={() => {
              fetchEligibility();
            }}
            defaultTripId={trip.id}
            defaultTripName={trip.name || trip.destination}
            defaultRevieweeId={revieweeTarget.id}
            defaultRevieweeName={revieweeTarget.name}
            defaultRevieweeAvatar={revieweeTarget.avatarUrl}
            existingReview={revieweeTarget.existingReview}
            readOnly={revieweeTarget.readOnly}
          />
          <EmergencyAssistanceModal
            isOpen={emergencyModalOpen}
            onClose={() => setEmergencyModalOpen(false)}
            tripId={trip.id}
            tripTitle={trip.name || trip.destination}
          />
        </>
      )}

      {/* Itinerary Edit Modal for Trip Leader */}
      {isItineraryModalOpen && (
        <Modal
          isOpen={isItineraryModalOpen}
          onClose={() => setIsItineraryModalOpen(false)}
          title="Plan Day-by-Day Itinerary"
        >
          <div className="space-y-4 text-left max-h-[70vh] overflow-y-auto pr-1">
            <p className="text-xs text-gray-500">
              Add daily activities, trails, viewpoints, and meeting points for your journey.
            </p>

            <div className="space-y-3">
              {editingDays.map((item, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-2xl border border-gray-200 bg-gray-50/70 space-y-2 relative"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-md bg-primary text-white text-[10px] font-bold flex items-center justify-center">
                        D{idx + 1}
                      </span>
                      <span>Day {idx + 1} Plan</span>
                    </span>
                    {editingDays.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveEditingDay(idx)}
                        className="text-[11px] font-semibold text-red-500 hover:text-red-700 transition-colors cursor-pointer"
                      >
                        Remove Day
                      </button>
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                      Day Title
                    </label>
                    <input
                      type="text"
                      value={item.title}
                      onChange={(e) => {
                        const copy = [...editingDays];
                        copy[idx].title = e.target.value;
                        setEditingDays(copy);
                      }}
                      placeholder={`e.g. Day ${idx + 1}: Arrival, Trekking & Sunset Point`}
                      className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-medium outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                      Activity Details & Schedule
                    </label>
                    <textarea
                      rows={2}
                      value={item.desc}
                      onChange={(e) => {
                        const copy = [...editingDays];
                        copy[idx].desc = e.target.value;
                        setEditingDays(copy);
                      }}
                      placeholder="Outline meeting times, route details, rest stops, or meals..."
                      className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 resize-y"
                    />
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={handleAddEditingDay}
              className="w-full py-2.5 rounded-xl border border-dashed border-gray-300 hover:border-primary hover:bg-emerald-50/30 text-xs font-semibold text-primary transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Another Day (Day {editingDays.length + 1})</span>
            </button>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setIsItineraryModalOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveItinerary}
                disabled={isSavingItinerary}
                className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
              >
                {isSavingItinerary ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>Save Itinerary</span>
                )}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Trip Rules View & Leader Edit Modal */}
      {isRulesModalOpen && (
        <Modal
          isOpen={isRulesModalOpen}
          onClose={() => {
            setIsRulesModalOpen(false);
            setIsEditingRulesMode(false);
          }}
          title={isEditingRulesMode ? 'Edit Trip Rules' : `Trip Rules — ${trip.name}`}
          description={
            isEditingRulesMode
              ? 'Update, add, or remove group expectations for everyone joining this trip.'
              : 'Important guidelines shared by the trip leader for a safe and smooth journey.'
          }
        >
          <div className="space-y-4 text-left max-h-[70vh] overflow-y-auto pr-1">
            {isEditingRulesMode && isLeader ? (
              <>
                <TripRulesEditor rules={editingRules} onChange={setEditingRules} />
                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-gray-100">
                  <button
                    type="button"
                    disabled={isSavingRules}
                    onClick={() => setIsEditingRulesMode(false)}
                    className="px-4 py-2.5 rounded-xl border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveRules}
                    disabled={isSavingRules}
                    className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isSavingRules ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Saving...</span>
                      </>
                    ) : (
                      <span>Save Rules</span>
                    )}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2.5">
                  {activeTripRules.map((rule, idx) => (
                    <div
                      key={`${rule}-${idx}`}
                      className="flex items-start gap-2.5 p-3 rounded-xl bg-light-bg/70 border border-border text-xs sm:text-sm text-text"
                    >
                      <span className="w-5 h-5 rounded-full bg-emerald-100 text-primary flex items-center justify-center shrink-0 mt-0.5">
                        <Check className="w-3 h-3 stroke-[2.5]" />
                      </span>
                      <span className="leading-relaxed break-words">{rule}</span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-gray-100">
                  <Link
                    to="/community-rules"
                    onClick={() => setIsRulesModalOpen(false)}
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    Community Guidelines &rarr;
                  </Link>
                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      onClick={() => setIsRulesModalOpen(false)}
                      className="px-4 py-2 rounded-xl border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
                    >
                      Close
                    </button>
                    {isLeader && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRules([...activeTripRules]);
                          setIsEditingRulesMode(true);
                        }}
                        className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold shadow-xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit Rules</span>
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}

      {isLeader && (
        <>
          <EditTripModal
            isOpen={isEditTripOpen}
            onClose={handleCloseEditTrip}
            trip={trip}
            onSaved={(updates) =>
              setRemoteTrip((prev) => (prev ? { ...prev, ...updates } : prev))
            }
            onDeleted={() => navigate(isInApp ? '/app/trips' : '/trips', { replace: true })}
          />
          <DeleteTripModal
            isOpen={isDeleteTripOpen}
            onClose={() => setIsDeleteTripOpen(false)}
            trip={trip}
            onDeleted={() => navigate(isInApp ? '/app/trips' : '/trips', { replace: true })}
          />
        </>
      )}
    </div>
  );
};
