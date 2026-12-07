import React, { createContext, useContext, useState, useEffect } from 'react';
import { User } from '../types';
import { authApi, ApiError, subscribeBackendReconnected, subscribeUnauthorized } from '../lib/api';
import { safeStorage } from '../lib/storage';
import {
  clearAllOfflineEmergencyRecords,
  deleteOfflineEmergencyRecord,
  purgeLegacyPlaintextEmergencyStorage,
} from '../lib/offlineEmergencyCrypto';

interface AuthContextType {
  user: User;
  isLoggedIn: boolean;
  login: (email?: string, password?: string) => Promise<boolean>;
  signup: (
    name: string,
    email: string,
    password?: string,
    securityQuestion?: string,
    securityAnswer?: string
  ) => Promise<any>;
  oauthLogin: (provider: 'Google' | 'Apple', email: string, name?: string, avatarUrl?: string) => Promise<boolean>;
  completeOAuthSession: (directUser?: User) => Promise<User>;
  logout: () => void;
  clearDeletedAccountSession: (deletedUserId?: string) => void;
  updateProfile: (updatedData: Partial<User>) => Promise<void> | void;
  refreshUser: (fallbackUser?: User) => Promise<void>;
}

const sanitizeUser = (u: User): User => {
  const sanitized = { ...u };
  if (
    sanitized.phone &&
    (/[a-zA-Z]/.test(sanitized.phone) || !/^\+?[\d\s-]{10,15}$/.test(sanitized.phone.trim()))
  ) {
    sanitized.phone = '';
    sanitized.phoneVerified = false;
  }
  return sanitized;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const emptyUser: User = {
  id: '',
  name: '',
  username: '',
  email: '',
  phone: '',
  bio: '',
  city: '',
  country: '',
  languages: [],
  travelStyle: '',
  travelInterests: [],
  budgetStyle: 'budget',
  travelPace: '',
  preferredGroupSize: '',
  dreamDestination: '',
  avatarUrl: '',
  coverUrl: '',
  emailVerified: false,
  phoneVerified: false,
  isGoogleConnected: false,
  stats: { trips: 0, stories: 0, followers: 0, following: 0 },
  role: 'user',
  identityVerificationStatus: 'unverified' as any,
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User>(() => {
    const saved = localStorage.getItem('tripzobox_user');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return sanitizeUser(parsed);
      } catch (e) {
        return emptyUser;
      }
    }
    return emptyUser;
  });

  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => {
    const status = localStorage.getItem('tripzobox_auth_status');
    return status !== null ? status === 'true' : false;
  });

  // Verify session with server on initial mount (supports both Bearer token and HttpOnly cookie)
  useEffect(() => {
    let active = true;
    purgeLegacyPlaintextEmergencyStorage();

    const verifySession = async () => {
      const token = localStorage.getItem('tripzobox_token');
      const hadAuthStatus = localStorage.getItem('tripzobox_auth_status') === 'true';
      const search = typeof window !== 'undefined' ? window.location.search : '';
      const isOAuthCallback = search.includes('oauth=') || search.includes('oauth_error=');
      const hasOAuthHandoffCode = search.includes('oauth=google') && search.includes('code=');

      // Let AuthPage complete single-use OAuth handoff code exchange without racing an unauthenticated /me call
      if (hasOAuthHandoffCode) {
        return;
      }

      // Skip unnecessary /auth/me request for anonymous visitors who have no session indicators
      if (!token && !hadAuthStatus && !isOAuthCallback) {
        return;
      }

      try {
        const fetchedUser = await authApi.getMe();
        if (!active) return;
        if (fetchedUser) {
          setUser(sanitizeUser(fetchedUser));
          setIsLoggedIn(true);
          return;
        }
      } catch (err: any) {
        // ONLY clear auth session on explicit 401/403 authentication rejection.
        // Do NOT log users out on 408 timeout or 503 cold-start / offline interruption!
        const status = err instanceof ApiError ? err.statusCode : 0;
        if (status !== 401 && status !== 403) {
          return;
        }
      }

      if (!active) return;

      if (token) {
        localStorage.removeItem('tripzobox_token');
      }

      if (active && hadAuthStatus && !isOAuthCallback) {
        // Session was rejected by backend — clear auth state cleanly
        localStorage.removeItem('tripzobox_auth_status');
        void clearAllOfflineEmergencyRecords();
        setIsLoggedIn(false);
        setUser(emptyUser);
      }
    };

    void verifySession();

    const unsubReconnect = subscribeBackendReconnected(() => {
      if (active) void verifySession();
    });

    const unsubUnauthorized = subscribeUnauthorized(() => {
      if (!active) return;
      safeStorage.removeItem('tripzobox_token');
      safeStorage.setItem('tripzobox_auth_status', 'false');
      setIsLoggedIn(false);
      setUser(emptyUser);
    });

    return () => {
      active = false;
      unsubReconnect();
      unsubUnauthorized();
    };
  }, []);

  useEffect(() => {
    safeStorage.setJSON('tripzobox_user', user);
  }, [user]);

  useEffect(() => {
    safeStorage.setItem('tripzobox_auth_status', isLoggedIn ? 'true' : 'false');
  }, [isLoggedIn]);

  const switchAccountOfflineCleanup = (nextUserId?: string) => {
    const prevId = user?.id;
    if (prevId && nextUserId && prevId !== nextUserId) {
      purgeLegacyPlaintextEmergencyStorage(prevId);
      void deleteOfflineEmergencyRecord(prevId);
    }
  };

  const login = async (emailOrPhone?: string, password?: string): Promise<boolean> => {
    try {
      if (emailOrPhone) {
        const data = await authApi.login(emailOrPhone, password);
        if (data?.user) {
          const sanitized = sanitizeUser(data.user);
          switchAccountOfflineCleanup(sanitized.id);
          setUser(sanitized);
        }
      }
      setIsLoggedIn(true);
      return true;
    } catch (err: any) {
      // Always propagate errors — never grant local session on backend failure
      throw err;
    }
  };

  const signup = async (
    name: string,
    emailOrPhone: string,
    password?: string,
    securityQuestion?: string,
    securityAnswer?: string
  ): Promise<any> => {
    try {
      const data = await authApi.signup({
        name,
        emailOrPhone,
        password,
        securityQuestion,
        securityAnswer,
      });
      if (data?.user) {
        const sanitized = sanitizeUser(data.user);
        switchAccountOfflineCleanup(sanitized.id);
        setUser(sanitized);
      }
      setIsLoggedIn(true);
      return data || true;
    } catch (err: any) {
      // Always propagate errors — never grant local session on backend failure
      throw err;
    }
  };

  const logout = () => {
    const activeUserId = user?.id;
    safeStorage.removeItem('tripzobox_token');
    safeStorage.setItem('tripzobox_auth_status', 'false');
    purgeLegacyPlaintextEmergencyStorage(activeUserId);
    void clearAllOfflineEmergencyRecords();
    setIsLoggedIn(false);
    setUser(emptyUser);
    authApi.logout().catch(() => {});
  };

  const clearDeletedAccountSession = (deletedUserId?: string) => {
    const targetId = deletedUserId || user?.id;
    try {
      localStorage.removeItem('tripzobox_token');
      localStorage.removeItem('tripzobox_user');
      localStorage.setItem('tripzobox_auth_status', 'false');
      purgeLegacyPlaintextEmergencyStorage(targetId);
      if (targetId) {
        void deleteOfflineEmergencyRecord(targetId);
        const suffix = `:${targetId}`;
        for (let i = localStorage.length - 1; i >= 0; i -= 1) {
          const key = localStorage.key(i);
          if (key && key.endsWith(suffix)) {
            localStorage.removeItem(key);
          }
        }
      }
    } catch {
      // Ignore storage failures
    }
    setIsLoggedIn(false);
    setUser(emptyUser);
  };

  const completeOAuthSession = async (directUser?: User): Promise<User> => {
    let resolvedUser: User;
    if (directUser) {
      resolvedUser = directUser;
    } else {
      const serverUser = await authApi.getMe();
      if (!serverUser) {
        throw new Error('Unable to load authenticated Google account.');
      }
      resolvedUser = serverUser;
    }
    const sanitized = sanitizeUser(resolvedUser);
    switchAccountOfflineCleanup(sanitized.id);
    setUser(sanitized);
    setIsLoggedIn(true);
    safeStorage.setJSON('tripzobox_user', sanitized);
    safeStorage.setItem('tripzobox_auth_status', 'true');
    return sanitized;
  };

  const oauthLogin = async (
    provider: 'Google' | 'Apple',
    email: string,
    name?: string,
    avatarUrl?: string
  ): Promise<boolean> => {
    try {
      const data = await authApi.oauthLogin({
        provider,
        email,
        name: name || email.split('@')[0],
        avatarUrl,
      });
      if (data?.user) {
        const sanitized = sanitizeUser(data.user);
        switchAccountOfflineCleanup(sanitized.id);
        setUser(sanitized);
      }
      setIsLoggedIn(true);
      return true;
    } catch (err: any) {
      // Always propagate errors — never grant local session on backend failure
      throw err;
    }
  };

  const updateProfile = async (updatedData: Partial<User>) => {
    setUser((prev) =>
      sanitizeUser({
        ...prev,
        ...updatedData,
      })
    );
    try {
      const updatedUser = await authApi.updateProfile(updatedData);
      if (updatedUser) {
        setUser(sanitizeUser(updatedUser));
      }
    } catch (err) {
      console.warn('[AuthContext] Failed to sync profile with server:', err);
    }
  };

  const refreshUser = async (fallbackUser?: User) => {
    if (fallbackUser) {
      const sanitizedFallback = sanitizeUser(fallbackUser);
      setUser(sanitizedFallback);
      safeStorage.setJSON('tripzobox_user', sanitizedFallback);
    }
    try {
      const serverUser = await authApi.getMe();
      if (serverUser) {
        const sanitized = sanitizeUser(serverUser);
        setUser(sanitized);
        safeStorage.setJSON('tripzobox_user', sanitized);
      }
    } catch (err) {
      console.warn('[AuthContext] Failed to refresh user profile:', err);
    }
  };

  return (
    <AuthContext.Provider value={{ user, isLoggedIn, login, signup, oauthLogin, completeOAuthSession, logout, clearDeletedAccountSession, updateProfile, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};
