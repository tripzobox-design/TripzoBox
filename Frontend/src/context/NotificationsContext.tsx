import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { NotificationItem } from '../types';
import { useAuth } from './AuthContext';
import { useTrips } from './TripsContext';
import { notificationsApi } from '../lib/api';
import { safeStorage } from '../lib/storage';

interface NotificationsState {
  notifications: NotificationItem[];
  unreadCount: number;
  markRead: (id: string) => void;
  markAllRead: () => void;
  refreshNotifications: () => Promise<void>;
}
const Context = createContext<NotificationsState | undefined>(undefined);
const storageKey = 'tripzobox_notification_reads';

const formatNotificationTimestamp = (createdAt?: string, fallback?: string): string => {
  if (!createdAt) return fallback || 'Just now';
  const parsed = new Date(createdAt);
  if (isNaN(parsed.getTime())) return fallback || 'Just now';
  const diffMs = Date.now() - parsed.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

export const NotificationsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoggedIn } = useAuth();
  const { trips, joinRequests } = useTrips();
  const [serverNotifications, setServerNotifications] = useState<NotificationItem[]>([]);

  const [readByUser, setReadByUser] = useState<Record<string, string[]>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch {
      return {};
    }
  });

  const lastFetchedAtRef = useRef<number>(0);

  const refreshNotifications = useCallback(async (force = true) => {
    if (!isLoggedIn) {
      setServerNotifications([]);
      return;
    }
    if (!force && Date.now() - lastFetchedAtRef.current < 5_000) {
      return;
    }
    lastFetchedAtRef.current = Date.now();
    try {
      const data = await notificationsApi.getNotifications();
      if (data?.notifications && Array.isArray(data.notifications)) {
        const formatted = data.notifications.map((n: any) => ({
          ...n,
          timestamp: formatNotificationTimestamp(n.createdAt, n.timestamp),
        }));
        setServerNotifications(formatted);
      }
    } catch {
      // Keep current notifications on transient network errors
    }
  }, [isLoggedIn]);

  useEffect(() => {
    if (!isLoggedIn) {
      setServerNotifications([]);
      return;
    }

    void refreshNotifications(false);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshNotifications(false);
      }
    }, 20_000);

    const handleWake = () => {
      if (document.visibilityState === 'visible') {
        void refreshNotifications(false);
      }
    };

    document.addEventListener('visibilitychange', handleWake);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleWake);
    };
  }, [isLoggedIn, user?.id, refreshNotifications]);

  useEffect(() => {
    safeStorage.setJSON(storageKey, readByUser);
  }, [readByUser]);

  const readIds = new Set(
    user?.id && Array.isArray(readByUser[user.id]) ? readByUser[user.id] : []
  );

  const requests: NotificationItem[] = !isLoggedIn || !user?.id
    ? []
    : (trips || [])
        .filter((trip) => Boolean(trip?.leader?.id && trip.leader.id === user.id))
        .flatMap((trip) =>
          (trip.pendingJoinRequests || []).map((request) => ({
            id: `request:${trip.id}:${request?.id || ''}`,
            type: 'join_request' as const,
            title: `${request?.user?.name || 'A traveller'} wants to join`,
            message: `${trip.name || 'Trip'}: ${request?.message || 'Review this traveller’s request to join your room.'}`,
            timestamp: request?.requestedAt || '',
            read: false,
            link: `/app/trips/${trip.id}/requests`,
          }))
        );

  const joins: NotificationItem[] = !isLoggedIn
    ? []
    : Object.entries(joinRequests || {}).flatMap(([id, status]) => {
        const trip = (trips || []).find((item) => item?.id === id);
        return trip
          ? [
              {
                id: `join:${id}:${status}`,
                type: 'trip_invite' as const,
                title: status === 'accepted' ? 'Your join request was accepted' : 'Join request sent',
                message: trip.name || 'Trip',
                timestamp: 'Trip activity',
                read: false,
                link: `/app/trips/${id}`,
              },
            ]
          : [];
      });

  const notifications = isLoggedIn
    ? [...serverNotifications, ...requests, ...joins].map((item) => ({
        ...item,
        read: item.read || readIds.has(item.id),
      }))
    : [];

  const markRead = (id: string) => {
    if (!user?.id) return;
    setServerNotifications((prev) =>
      prev.map((item) => (item.id === id ? { ...item, read: true } : item))
    );
    setReadByUser((previous) => ({
      ...previous,
      [user.id]: [...new Set([...(Array.isArray(previous[user.id]) ? previous[user.id] : []), id])],
    }));
    notificationsApi.markRead(id).catch(() => {});
  };

  const markAllRead = () => {
    if (!user?.id) return;
    setServerNotifications((prev) => prev.map((item) => ({ ...item, read: true })));
    setReadByUser((previous) => ({
      ...previous,
      [user.id]: [
        ...new Set([
          ...(Array.isArray(previous[user.id]) ? previous[user.id] : []),
          ...notifications.map((item) => item.id),
        ]),
      ],
    }));
    notificationsApi.markAllRead().catch(() => {});
  };

  return (
    <Context.Provider
      value={{
        notifications,
        unreadCount: notifications.filter((item) => !item.read).length,
        markRead,
        markAllRead,
        refreshNotifications,
      }}
    >
      {children}
    </Context.Provider>
  );
};

export const useNotifications = () => {
  const value = useContext(Context);
  if (!value) throw new Error('NotificationsProvider is required');
  return value;
};
