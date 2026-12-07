import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { Destination } from '../types';
import { destinationsApi } from '../lib/api';
import { safeStorage } from '../lib/storage';

interface DestinationsContextType {
  destinations: Destination[];
  addDestination: (newDest: Omit<Destination, 'id' | 'slug'>) => Promise<Destination>;
  updateDestinationVisibility: (id: string, isPublic: boolean) => Promise<Destination>;
  getDestinationBySlug: (slug: string) => Destination | undefined;
  upsertDestinationLocal: (dest: Destination) => void;
}

const STORAGE_KEY = 'tripzobox_user_destinations';

const DestinationsContext = createContext<DestinationsContextType | undefined>(undefined);

export const DestinationsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pathname } = useLocation();
  const hasFetchedRef = useRef(false);
  const [destinations, setDestinations] = useState<Destination[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch (e) {
      console.error('Error loading custom destinations:', e);
    }
    return [];
  });

  useEffect(() => {
    if (hasFetchedRef.current) return;
    const isAuthOrAdminRoute =
      pathname.startsWith('/admin') ||
      pathname === '/login' ||
      pathname === '/signup' ||
      pathname === '/forgot-password' ||
      pathname === '/';
    if (isAuthOrAdminRoute) return;

    hasFetchedRef.current = true;
    destinationsApi
      .getDestinations()
      .then((serverDestinations) => {
        if (Array.isArray(serverDestinations)) {
          setDestinations(serverDestinations);
          safeStorage.setJSON(STORAGE_KEY, serverDestinations);
        }
      })
      .catch(() => {
        hasFetchedRef.current = false;
      });
  }, [pathname]);

  const upsertDestinationLocal = (dest: Destination) => {
    setDestinations((prev) => {
      const exists = prev.some((d) => d.id === dest.id || d.slug === dest.slug);
      const updated = exists
        ? prev.map((d) => (d.id === dest.id || d.slug === dest.slug ? { ...d, ...dest } : d))
        : [dest, ...prev];
      try {
        const serialized = JSON.stringify(updated);
        if (serialized.length < 400_000) {
          safeStorage.setItem(STORAGE_KEY, serialized);
        }
      } catch {}
      return updated;
    });
  };

  const addDestination = async (newDestData: Omit<Destination, 'id' | 'slug'>): Promise<Destination> => {
    const payload = {
      ...newDestData,
      isPublic: newDestData.isPublic !== false,
      createdAt: newDestData.createdAt || new Date().toISOString(),
    };

    const created: Destination = await destinationsApi.createDestination(payload);
    if (!created || !created.id) {
      throw new Error('Server did not return created destination');
    }

    upsertDestinationLocal(created);
    return created;
  };

  const updateDestinationVisibility = async (id: string, isPublic: boolean): Promise<Destination> => {
    const updated: Destination = await destinationsApi.updateVisibility(id, isPublic);
    if (updated && updated.id) {
      upsertDestinationLocal(updated);
    }
    return updated;
  };

  const getDestinationBySlug = (slug: string) => {
    return destinations.find((d) => d.slug === slug || d.id === slug);
  };

  return (
    <DestinationsContext.Provider
      value={{
        destinations,
        addDestination,
        updateDestinationVisibility,
        getDestinationBySlug,
        upsertDestinationLocal,
      }}
    >
      {children}
    </DestinationsContext.Provider>
  );
};

export const useDestinations = () => {
  const context = useContext(DestinationsContext);
  if (!context) throw new Error('useDestinations must be used within DestinationsProvider');
  return context;
};
