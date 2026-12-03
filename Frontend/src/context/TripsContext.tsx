import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { Trip } from '../types';
import { useAuth } from './AuthContext';
import { tripsApi } from '../lib/api';
import { safeStorage } from '../lib/storage';
import { sanitizeItinerary } from '../lib/itinerary';

interface TripsContextType {
  trips: Trip[];
  savedTripIds: string[];
  joinRequests: Record<string, 'pending' | 'accepted'>;
  toggleSaveTrip: (tripId: string) => void;
  isTripSaved: (tripId: string) => boolean;
  requestJoinTrip: (tripId: string) => void;
  createTrip: (
    tripData: Omit<Trip, 'id' | 'leader' | 'members' | 'status'> &
      Partial<Pick<Trip, 'id' | 'roomType' | 'roomCode' | 'status'>>
  ) => Promise<Trip>;
  acceptJoinRequest: (tripId: string, applicantId: string, applicantUser?: any, requestId?: string, skipApi?: boolean) => void;
  declineJoinRequest: (tripId: string, applicantId: string, requestId?: string, skipApi?: boolean) => void;
  updateTripRoomType: (tripId: string, roomType: 'public' | 'private') => void;
  updateTripDetails: (tripId: string, updates: Partial<Trip>) => Promise<void>;
  deleteTrip: (tripId: string) => Promise<void>;
  getTripById: (tripId: string) => Trip | undefined;
  myTrips: Trip[];
  refreshTrips: () => Promise<void>;
}

const TripsContext = createContext<TripsContextType | undefined>(undefined);

const scopedTripsKey = (base: string, userId?: string): string =>
  userId ? `${base}:${userId}` : base;

const readStored = <T,>(key: string, fallback: T): T => {
  return safeStorage.getJSON<T>(key, fallback);
};

export const TripsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoggedIn } = useAuth();
  const { pathname } = useLocation();
  const lastFetchedSessionRef = useRef<string>('');
  const lastFetchedAtRef = useRef<number>(0);
  const lastSavedFetchedUserRef = useRef<string>('');
  const savingLockRef = useRef<Set<string>>(new Set());

  const [trips, setTrips] = useState<Trip[]>(() => {
    return readStored<Trip[]>('tripzobox_trips', []);
  });

  const [savedTripIds, setSavedTripIds] = useState<string[]>(() => {
    if (!isLoggedIn) return [];
    return readStored<string[]>(scopedTripsKey('tripzobox_saved_trips', user?.id), []);
  });

  const [joinRequests, setJoinRequests] = useState<Record<string, 'pending' | 'accepted'>>(() => {
    if (!isLoggedIn) return {};
    return readStored<Record<string, 'pending' | 'accepted'>>(
      scopedTripsKey('tripzobox_join_requests', user?.id),
      {}
    );
  });

  const refreshTrips = useCallback(async (force = true) => {
    const sessionKey = isLoggedIn ? user?.id || 'auth' : 'anon';
    if (
      !force &&
      lastFetchedSessionRef.current === sessionKey &&
      Date.now() - lastFetchedAtRef.current < 30_000
    ) {
      return;
    }
    lastFetchedSessionRef.current = sessionKey;
    lastFetchedAtRef.current = Date.now();
    try {
      const serverTrips = await tripsApi.getTrips();
      if (Array.isArray(serverTrips)) {
        setTrips(serverTrips);
        if (serverTrips.length === 0) {
          safeStorage.removeItem('tripzobox_trips');
        } else {
          safeStorage.setJSON('tripzobox_trips', serverTrips);
        }
      }
    } catch (e) {
      // Backend offline or unreachable, keep cached trips
    }
  }, [isLoggedIn, user?.id]);

  // Synchronize with backend API only on non-auth/non-admin routes and deduplicate auth resolution
  useEffect(() => {
    let active = true;
    const isAuthOrAdminRoute =
      pathname.startsWith('/admin') ||
      pathname === '/login' ||
      pathname === '/signup' ||
      pathname === '/forgot-password';
    const isAnonLanding = !isLoggedIn && pathname === '/';

    if (!isAuthOrAdminRoute && !isAnonLanding) {
      void refreshTrips(false);
    }

    if (!isLoggedIn || !user?.id) {
      lastSavedFetchedUserRef.current = '';
      setSavedTripIds([]);
      setJoinRequests({});
      return () => {
        active = false;
      };
    }

    setSavedTripIds(readStored<string[]>(scopedTripsKey('tripzobox_saved_trips', user.id), []));
    setJoinRequests(
      readStored<Record<string, 'pending' | 'accepted'>>(
        scopedTripsKey('tripzobox_join_requests', user.id),
        {}
      )
    );

    if (!isAuthOrAdminRoute && lastSavedFetchedUserRef.current !== user.id) {
      lastSavedFetchedUserRef.current = user.id;
      tripsApi
        .getSavedTrips()
        .then((data) => {
          if (active && Array.isArray(data?.savedTripIds)) {
            setSavedTripIds(data.savedTripIds);
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [isLoggedIn, user?.id, pathname, refreshTrips]);

  useEffect(() => {
    safeStorage.setJSON('tripzobox_trips', trips);
  }, [trips]);

  useEffect(() => {
    if (!isLoggedIn || !user?.id) return;
    safeStorage.setJSON(
      scopedTripsKey('tripzobox_saved_trips', user.id),
      savedTripIds
    );
  }, [savedTripIds, isLoggedIn, user?.id]);

  useEffect(() => {
    if (!isLoggedIn || !user?.id) return;
    safeStorage.setJSON(
      scopedTripsKey('tripzobox_join_requests', user.id),
      joinRequests
    );
  }, [joinRequests, isLoggedIn, user?.id]);

  const toggleSaveTrip = (tripId: string) => {
    if (savingLockRef.current.has(tripId)) return;
    savingLockRef.current.add(tripId);
    setSavedTripIds((prev) =>
      prev.includes(tripId) ? prev.filter((id) => id !== tripId) : [...prev, tripId]
    );
    tripsApi
      .toggleSaveTrip(tripId)
      .catch(() => {})
      .finally(() => {
        savingLockRef.current.delete(tripId);
      });
  };

  const isTripSaved = (tripId: string) => savedTripIds.includes(tripId);

  const requestJoinTrip = (tripId: string) => {
    const trip = trips.find((item) => item.id === tripId);
    if (!trip || trip.roomType === 'private' || trip.status !== 'open' || trip.members.length >= trip.maxMembers) return;
    if (trip.members.some((member) => member.id === user.id) || joinRequests[tripId]) return;

    setJoinRequests((prev) => ({
      ...prev,
      [tripId]: 'pending',
    }));

    tripsApi
      .requestJoin(tripId, {
        message: `Hi! I would love to join your ${trip.name} trip!`,
      })
      .catch((err) => {
        console.warn('[TripsContext] Join request fallback:', err);
      });
  };

  const createTrip = async (
    tripData: Omit<Trip, 'id' | 'leader' | 'members' | 'status'> &
      Partial<Pick<Trip, 'id' | 'roomType' | 'roomCode' | 'status'>>
  ): Promise<Trip> => {
    const isPublic = tripData.roomType !== 'private';
    const roomCode =
      tripData.roomCode || `ROOM-${Math.floor(1000 + Math.random() * 9000)}`;
    const tripId =
      tripData.id || `trip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    const fallbackCover =
      'https://images.unsplash.com/photo-1593693397690-362cb9666fc2?auto=format&fit=crop&w=1200&q=80';
    const coverImageUrl =
      tripData.coverImageUrl && tripData.coverImageUrl.trim()
        ? tripData.coverImageUrl.trim()
        : fallbackCover;

    const description =
      tripData.description && tripData.description.trim()
        ? tripData.description.trim()
        : 'An unforgettable journey with fellow travellers.';

    const newTrip: Trip = {
      ...tripData,
      id: tripId,
      coverImageUrl,
      description,
      leader: user,
      members: [user],
      status: tripData.status || 'open',
      roomType: isPublic ? 'public' : 'private',
      roomCode,
      compatibilityScore: 98,
      pendingJoinRequests: [],
      itinerary: sanitizeItinerary(tripData.itinerary),
      chatMessages: [
        {
          id: 'm_welcome',
          sender: user,
          text: `Welcome to our ${isPublic ? 'Public Space' : 'Private Room'}! As the trip leader, I'm excited to travel with everyone. Feel free to introduce yourselves!`,
          time: 'Just now',
        },
      ],
    };

    let savedTrip: Trip = newTrip;

    // Send to backend and persist
    try {
      const serverCreated = await tripsApi.createTrip(newTrip);
      if (serverCreated && serverCreated.id) {
        savedTrip = { ...newTrip, ...serverCreated };
      }
    } catch (err: any) {
      console.error('[TripsContext] Server createTrip error:', err?.message || err);
      const message =
        err?.response?.data?.message ||
        err?.message ||
        'Failed to save trip to the server. Please check your connection and try again.';
      throw new Error(message);
    }

    setTrips((prev) => [savedTrip, ...prev.filter((t) => t.id !== savedTrip.id)]);
    setJoinRequests((prev) => ({ ...prev, [savedTrip.id]: 'accepted' }));

    // Persist immediately in safeStorage so browser refresh retains it
    try {
      const existing = readStored<Trip[]>('tripzobox_trips', []);
      const updated = [savedTrip, ...existing.filter((t) => t.id !== savedTrip.id)];
      safeStorage.setJSON('tripzobox_trips', updated);
    } catch {}

    return savedTrip;
  };

  const acceptJoinRequest = (tripId: string, applicantId: string, applicantUser?: any, requestId?: string, skipApi = false) => {
    setTrips((prevTrips) =>
      prevTrips.map((t) => {
        if (t.id === tripId) {
          if (t.leader.id !== user?.id || t.members.length >= t.maxMembers) return t;
          const req = t.pendingJoinRequests?.find((r) => r.user.id === applicantId || r.id === requestId);
          const applicant = req?.user || applicantUser;
          const remainingReqs =
            t.pendingJoinRequests?.filter((r) => r.user.id !== applicantId && r.id !== requestId) || [];
          const updatedMembers =
            applicant && !t.members.some((m) => m.id === (applicant.id || applicantId))
              ? [...t.members, { ...applicant, id: applicant.id || applicantId, role: 'Member' }]
              : t.members;

          const welcomeMsg = applicant
            ? {
                id: `m_${Date.now()}`,
                sender: applicant,
                text: `Thanks for accepting me into the room, @${user?.name || 'Leader'}! Can't wait for this adventure!`,
                time: 'Just now',
              }
            : null;

          return {
            ...t,
            members: updatedMembers,
            spotsLeft: Math.max(0, t.maxMembers - updatedMembers.length),
            pendingJoinRequests: remainingReqs,
            chatMessages: welcomeMsg
              ? [...(t.chatMessages || []), welcomeMsg]
              : t.chatMessages,
          };
        }
        return t;
      })
    );

    if (!skipApi) {
      tripsApi.acceptRequest(tripId, requestId || applicantId).catch(() => {});
    }
  };

  const declineJoinRequest = (tripId: string, applicantId: string, requestId?: string, skipApi = false) => {
    setTrips((prevTrips) =>
      prevTrips.map((t) => {
        if (t.id === tripId) {
          if (t.leader.id !== user?.id) return t;
          return {
            ...t,
            pendingJoinRequests:
              t.pendingJoinRequests?.filter((r) => r.user.id !== applicantId && r.id !== requestId) || [],
          };
        }
        return t;
      })
    );

    if (!skipApi) {
      tripsApi.declineRequest(tripId, requestId || applicantId).catch(() => {});
    }
  };

  const updateTripRoomType = (tripId: string, roomType: 'public' | 'private') => {
    setTrips((prevTrips) =>
      prevTrips.map((t) => (t.id === tripId ? { ...t, roomType } : t))
    );
    tripsApi.updateRoomType(tripId, roomType).catch(() => {});
  };

  const updateTripDetails = async (tripId: string, updates: Partial<Trip>) => {
    const updatedTrip = await tripsApi.updateTrip(tripId, updates);
    const merged = updatedTrip && updatedTrip.id ? updatedTrip : updates;
    setTrips((prevTrips) =>
      prevTrips.map((t) => (t.id === tripId ? { ...t, ...merged } : t))
    );
  };

  const deleteTrip = async (tripId: string) => {
    await tripsApi.deleteTrip(tripId);
    setTrips((prev) => prev.filter((t) => t.id !== tripId));
  };

  const getTripById = (tripId: string) => {
    return trips.find((t) => t.id === tripId);
  };

  const myTrips = trips.filter(
    (t) =>
      t.leader.id === user.id ||
      t.members.some((m) => m.id === user.id) ||
      joinRequests[t.id] === 'accepted'
  );

  return (
    <TripsContext.Provider
      value={{
        trips,
        savedTripIds,
        joinRequests,
        toggleSaveTrip,
        isTripSaved,
        requestJoinTrip,
        createTrip,
        acceptJoinRequest,
        declineJoinRequest,
        updateTripRoomType,
        updateTripDetails,
        deleteTrip,
        getTripById,
        myTrips,
        refreshTrips,
      }}
    >
      {children}
    </TripsContext.Provider>
  );
};

export const useTrips = () => {
  const context = useContext(TripsContext);
  if (!context) throw new Error('useTrips must be used within TripsProvider');
  return context;
};
