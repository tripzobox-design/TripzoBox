import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { DiaryEntry, Story } from '../types';
import { useAuth } from './AuthContext';
import { diaryApi, storiesApi } from '../lib/api';
import { safeStorage } from '../lib/storage';

interface DiaryContextType {
  entries: DiaryEntry[];
  stories: Story[];
  addEntry: (entry: Omit<DiaryEntry, 'id' | 'userId' | 'isPublished'>) => DiaryEntry;
  deleteEntry: (id: string) => void;
  updateEntry: (id: string, updated: Partial<DiaryEntry>) => void;
  publishStory: (storyData: Omit<Story, 'id' | 'slug' | 'author' | 'likes' | 'comments' | 'views'>) => Story;
  getStoryBySlug: (slug: string) => Story | undefined;
  updateStoryLocal: (storyIdOrSlug: string, updates: Partial<Story>) => void;
}

const scopedDiaryKey = (userId?: string): string =>
  userId ? `tripzobox_diary_entries:${userId}` : 'tripzobox_diary_entries';

const loadScopedEntries = (userId?: string): DiaryEntry[] => {
  if (!userId) return [];
  try {
    const saved = localStorage.getItem(scopedDiaryKey(userId));
    return saved ? (JSON.parse(saved) as DiaryEntry[]) : [];
  } catch {
    return [];
  }
};

const DEMO_STORY_IDS = new Set(['story_varkala', 'story_munnar', 'story_1793971438921']);
export const isDemoStory = (s: Story): boolean => {
  if (!s) return false;
  const slug = (s.slug || '').toLowerCase();
  const title = (s.title || '').toLowerCase();
  const authorName = (s.author?.name || '').toLowerCase();
  const authorId = s.author?.id || '';
  return (
    DEMO_STORY_IDS.has(s.id) ||
    slug.includes('western-ghats') ||
    slug.includes('varkala-more-than') ||
    slug.includes('munnar-a-weekend') ||
    title.includes('western ghats') ||
    title.includes('varkala – more than') ||
    title.includes('varkala - more than') ||
    title.includes('munnar – a weekend') ||
    title.includes('munnar - a weekend') ||
    authorId === 'user_priya' ||
    authorId === 'user_arjun' ||
    authorName.includes('priya nair') ||
    authorName.includes('arjun mehta')
  );
};

const DiaryContext = createContext<DiaryContextType | undefined>(undefined);

export const DiaryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoggedIn } = useAuth();
  const { pathname } = useLocation();
  const lastStoriesFetchedAtRef = useRef<number>(0);
  const lastEntriesFetchedUserRef = useRef<string>('');

  const [entries, setEntries] = useState<DiaryEntry[]>(() =>
    isLoggedIn ? loadScopedEntries(user?.id) : []
  );

  const [stories, setStories] = useState<Story[]>(() => {
    try {
      const saved = localStorage.getItem('tripzobox_stories');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const clean = parsed.filter((s: Story) => !isDemoStory(s));
          if (clean.length === 0) {
            safeStorage.removeItem('tripzobox_stories');
          } else {
            safeStorage.setJSON('tripzobox_stories', clean);
          }
          return clean;
        }
      }
      localStorage.removeItem('tripzobox_stories');
    } catch {}
    return [];
  });

  // Lazy & deduplicated sync for private diary entries + community stories based on active route
  useEffect(() => {
    let active = true;
    const isAuthOrAdminRoute =
      pathname.startsWith('/admin') ||
      pathname === '/login' ||
      pathname === '/signup' ||
      pathname === '/forgot-password';
    const isAnonLanding = !isLoggedIn && pathname === '/';
    const needsDiaryRoute =
      pathname.includes('/diary') ||
      pathname.includes('/stories') ||
      pathname.includes('/profile') ||
      pathname.includes('/dashboard') ||
      pathname.includes('/account-security');

    if (!isLoggedIn || !user?.id) {
      lastEntriesFetchedUserRef.current = '';
      setEntries([]);
    } else {
      setEntries(loadScopedEntries(user.id));
      if (needsDiaryRoute && lastEntriesFetchedUserRef.current !== user.id) {
        lastEntriesFetchedUserRef.current = user.id;
        diaryApi
          .getEntries()
          .then((serverEntries) => {
            if (active && Array.isArray(serverEntries)) {
              setEntries(serverEntries);
            }
          })
          .catch(() => {});
      }
    }

    if (
      !isAuthOrAdminRoute &&
      !isAnonLanding &&
      Date.now() - lastStoriesFetchedAtRef.current > 30_000
    ) {
      lastStoriesFetchedAtRef.current = Date.now();
      storiesApi
        .getStories()
        .then((serverStories) => {
          if (active && Array.isArray(serverStories)) {
            const filtered = serverStories.filter((s: Story) => !isDemoStory(s));
            setStories((prev) => {
              const byId = new Map(prev.map((item) => [item.id, item]));
              const merged = filtered.map((serverItem: Story) => {
                const localItem = byId.get(serverItem.id);
                if (!localItem) return serverItem;
                return {
                  ...serverItem,
                  views: Math.max(serverItem.views ?? 0, localItem.views ?? 0),
                };
              });
              if (merged.length === 0) {
                safeStorage.removeItem('tripzobox_stories');
              } else {
                safeStorage.setJSON('tripzobox_stories', merged);
              }
              return merged;
            });
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [isLoggedIn, user?.id, pathname]);

  useEffect(() => {
    if (!isLoggedIn || !user?.id) return;
    safeStorage.setJSON(scopedDiaryKey(user.id), entries);
  }, [entries, isLoggedIn, user?.id]);

  useEffect(() => {
    try {
      const serialized = JSON.stringify(stories);
      if (serialized.length < 400_000) {
        safeStorage.setItem('tripzobox_stories', serialized);
      } else {
        safeStorage.removeItem('tripzobox_stories');
      }
    } catch {}
  }, [stories]);

  const addEntry = (entryData: Omit<DiaryEntry, 'id' | 'userId' | 'isPublished'>): DiaryEntry => {
    const newEntry: DiaryEntry = {
      ...entryData,
      id: `diary_${Date.now()}`,
      userId: user.id,
      isPublished: false,
    };
    setEntries((prev) => [newEntry, ...prev]);

    diaryApi.createEntry(newEntry).catch((err) => {
      console.warn('[DiaryContext] Failed to save entry to server:', err);
    });

    return newEntry;
  };

  const deleteEntry = (id: string) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
    diaryApi.deleteEntry(id).catch(() => {});
  };

  const updateEntry = (id: string, updated: Partial<DiaryEntry>) => {
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, ...updated } : e)));
    diaryApi.updateEntry(id, updated).catch(() => {});
  };

  const publishStory = (
    storyData: Omit<Story, 'id' | 'slug' | 'author' | 'likes' | 'comments' | 'views'>
  ): Story => {
    const slug = storyData.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

    const tempId = `story_${Date.now()}`;
    const newStory: Story = {
      ...storyData,
      id: tempId,
      slug: slug || `story-${Date.now()}`,
      author: user,
      likes: 0,
      comments: 0,
      commentsList: [],
      views: 0,
    };

    setStories((prev) => [newStory, ...prev]);

    if (storyData.entries && storyData.entries.length > 0) {
      const entryIds = storyData.entries.map((e) => e.id);
      setEntries((prev) =>
        prev.map((e) =>
          entryIds.includes(e.id) ? { ...e, isPublished: true, storyId: newStory.id } : e
        )
      );
    }

    storiesApi
      .createStory(newStory)
      .then((serverStory) => {
        if (serverStory && serverStory.id) {
          setStories((prev) =>
            prev.map((s) => (s.id === tempId ? { ...s, ...serverStory } : s))
          );
        }
      })
      .catch((err) => {
        console.warn('[DiaryContext] Failed to publish story to server:', err);
      });

    return newStory;
  };

  const getStoryBySlug = (slug: string) => {
    return stories.find((s) => s.slug === slug || s.id === slug);
  };

  const updateStoryLocal = (storyIdOrSlug: string, updates: Partial<Story>) => {
    setStories((prev) =>
      prev.map((s) =>
        s.id === storyIdOrSlug || s.slug === storyIdOrSlug ? { ...s, ...updates } : s
      )
    );
  };

  return (
    <DiaryContext.Provider
      value={{
        entries,
        stories,
        addEntry,
        deleteEntry,
        updateEntry,
        publishStory,
        getStoryBySlug,
        updateStoryLocal,
      }}
    >
      {children}
    </DiaryContext.Provider>
  );
};

export const useDiary = () => {
  const context = useContext(DiaryContext);
  if (!context) throw new Error('useDiary must be used within DiaryProvider');
  return context;
};
