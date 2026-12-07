/**
 * TripzoBox Centralized API Client
 * Provides seamless communication with the Node.js/Express/MongoDB backend
 * with graceful fallback to cached/local data when offline.
 */

export const resolveApiBaseUrl = (): string => {
  const envUrl = (import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || '').trim();
  const isBrowser = typeof window !== 'undefined';
  const host = isBrowser ? window.location.hostname.toLowerCase() : '';
  const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0';

  if (isBrowser && isLocalHost) {
    if (envUrl && !envUrl.includes('onrender.com') && !envUrl.includes('tripzobox.com')) {
      return envUrl;
    }
    return 'http://localhost:5000/api/v1';
  }

  // On custom Cloudflare Worker domains, use same-origin /api/v1 to avoid CORS preflight overhead
  if (
    isBrowser &&
    (host === 'tripzobox.com' || host === 'www.tripzobox.com' || host.endsWith('.workers.dev'))
  ) {
    return `${window.location.origin}/api/v1`;
  }

  // Fallback for separate static preview deployments or SSR
  if (import.meta.env.PROD || host.includes('tripzobox')) {
    if (envUrl && !envUrl.includes('localhost') && !envUrl.includes('127.0.0.1')) {
      return envUrl;
    }
    return 'https://tripzobox-api.onrender.com/api/v1';
  }

  return envUrl || 'http://localhost:5000/api/v1';
};

const BASE_URL = resolveApiBaseUrl();

export const getBackendOrigin = (): string =>
  BASE_URL.replace(/\/api(\/v1)?\/?$/, '');

export const getGoogleAuthOrigin = (): string => {
  if (typeof window !== 'undefined') {
    const h = window.location.hostname.toLowerCase();
    if (h === 'tripzobox.com' || h === 'www.tripzobox.com' || h.endsWith('.workers.dev')) {
      return window.location.origin;
    }
  }
  return getBackendOrigin();
};

export type BackendConnectionState = 'idle' | 'waking' | 'offline' | 'device-offline';
let currentConnectionState: BackendConnectionState =
  typeof navigator !== 'undefined' && navigator.onLine === false ? 'device-offline' : 'idle';
const connectionListeners = new Set<(state: BackendConnectionState) => void>();
const reconnectedListeners = new Set<() => void>();
const unauthorizedListeners = new Set<() => void>();

export const subscribeBackendConnection = (
  listener: (state: BackendConnectionState) => void
): (() => void) => {
  connectionListeners.add(listener);
  listener(currentConnectionState);
  return () => {
    connectionListeners.delete(listener);
  };
};

export const subscribeBackendReconnected = (listener: () => void): (() => void) => {
  reconnectedListeners.add(listener);
  return () => {
    reconnectedListeners.delete(listener);
  };
};

export const subscribeUnauthorized = (listener: () => void): (() => void) => {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
};

const notifyConnectionState = (next: BackendConnectionState) => {
  if (currentConnectionState === next) return;
  const previous = currentConnectionState;
  currentConnectionState = next;
  connectionListeners.forEach((fn) => fn(next));
  if (previous !== 'idle' && next === 'idle') {
    reconnectedListeners.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
  }
};

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => {
    notifyConnectionState('device-offline');
  });
  window.addEventListener('online', () => {
    notifyConnectionState('waking');
    void retryBackendConnection();
  });
}

let lastWarmupAt = 0;

/**
 * Trigger a single non-blocking background wake-up ping to Render on entry so the
 * backend warms up before user interactions without creating aggressive ping loops.
 */
export const warmBackend = (): void => {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    notifyConnectionState('device-offline');
    return;
  }
  const now = Date.now();
  if (now - lastWarmupAt < 60_000) return;
  lastWarmupAt = now;
  const origin = getBackendOrigin();
  void fetch(`${origin}/health`, {
    method: 'GET',
    mode: origin === window.location.origin ? 'same-origin' : 'cors',
    credentials: 'omit',
    cache: 'no-store',
  })
    .then((res) => {
      if (res.ok) notifyConnectionState('idle');
    })
    .catch(() => {});
};

let activeRetryPromise: Promise<boolean> | null = null;

/**
 * Explicit user-initiated or online-recovery connectivity check with bounded timeout.
 */
export const retryBackendConnection = async (): Promise<boolean> => {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    notifyConnectionState('device-offline');
    return false;
  }
  if (activeRetryPromise) return activeRetryPromise;

  activeRetryPromise = (async () => {
    notifyConnectionState('waking');
    const origin = getBackendOrigin();
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 30_000) : undefined;
    try {
      const res = await fetch(`${origin}/health`, {
        method: 'GET',
        mode: origin === window.location.origin ? 'same-origin' : 'cors',
        credentials: 'omit',
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (res.ok) {
        notifyConnectionState('idle');
        return true;
      }
      notifyConnectionState('offline');
      return false;
    } catch {
      notifyConnectionState(
        typeof navigator !== 'undefined' && navigator.onLine === false ? 'device-offline' : 'offline'
      );
      return false;
    } finally {
      if (timer !== undefined) window.clearTimeout(timer);
      activeRetryPromise = null;
    }
  })();

  return activeRetryPromise;
};

let activeWakePromise: Promise<boolean> | null = null;

/**
 * Waits for the backend `/health` endpoint to become ready during Render cold starts
 * using bounded jittered backoff before browser-level OAuth redirects leave the SPA.
 */
export const ensureBackendAwake = async (maxWaitMs: number = 55_000): Promise<boolean> => {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    notifyConnectionState('device-offline');
    return false;
  }
  if (activeWakePromise) return activeWakePromise;

  activeWakePromise = (async () => {
    const startedAt = Date.now();
    const origin = getBackendOrigin();
    let attempt = 0;

    while (Date.now() - startedAt < maxWaitMs) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        notifyConnectionState('device-offline');
        return false;
      }

      const remaining = maxWaitMs - (Date.now() - startedAt);
      const perAttemptTimeout = Math.min(25_000, Math.max(4_000, remaining));
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller
        ? window.setTimeout(() => controller.abort(), perAttemptTimeout)
        : undefined;
      const slowTimer =
        attempt === 0
          ? window.setTimeout(() => notifyConnectionState('waking'), 900)
          : undefined;

      try {
        const res = await fetch(`${origin}/health`, {
          method: 'GET',
          mode: origin === window.location.origin ? 'same-origin' : 'cors',
          credentials: 'omit',
          cache: 'no-store',
          ...(controller ? { signal: controller.signal } : {}),
        });
        if (slowTimer !== undefined) window.clearTimeout(slowTimer);
        if (timer !== undefined) window.clearTimeout(timer);

        if (res.ok) {
          notifyConnectionState('idle');
          return true;
        }
        notifyConnectionState('waking');
      } catch {
        if (slowTimer !== undefined) window.clearTimeout(slowTimer);
        if (timer !== undefined) window.clearTimeout(timer);
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          notifyConnectionState('device-offline');
          return false;
        }
        notifyConnectionState('waking');
      }

      if (Date.now() - startedAt >= maxWaitMs) break;
      const base = Math.min(5000, 1500 + attempt * 1000);
      await new Promise((r) => window.setTimeout(r, base));
      attempt += 1;
    }

    notifyConnectionState('offline');
    return false;
  })().finally(() => {
    activeWakePromise = null;
  });

  return activeWakePromise;
};

export class ApiError extends Error {
  statusCode: number;
  errors?: Array<{ field?: string; message: string }>;

  constructor(message: string, statusCode: number = 400, errors?: Array<{ field?: string; message: string }>) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.errors = errors;
  }
}

const inFlightGetRequests = new Map<string, Promise<any>>();
const inFlightMutations = new Map<string, Promise<any>>();
const TRANSIENT_STATUS_CODES = new Set([408, 502, 503, 504]);
const MAX_GET_RETRIES = 3;
const TOTAL_RETRY_BUDGET_MS = 55_000;

const delay = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

const getBackoffDelayMs = (attempt: number) => {
  const base = 1500 * Math.pow(2, attempt); // 1500ms -> 3000ms -> 6000ms
  const jitter = Math.round(base * 0.2 * (Math.random() * 2 - 1));
  return Math.min(7500, Math.max(800, base + jitter));
};

async function executeFetchWithTimeout<T = any>(
  endpoint: string,
  options: RequestInit & { timeoutMs?: number },
  attempt: number,
  startedAt: number
): Promise<{ success: boolean; data: T; message?: string; meta?: any }> {
  const { timeoutMs = 45000, ...fetchOptions } = options;
  const method = (fetchOptions.method || 'GET').toUpperCase();
  const isIdempotentGet = method === 'GET' || method === 'HEAD';
  const isSafeColdStartAuthPost = method === 'POST' && endpoint === '/auth/login';

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    notifyConnectionState('device-offline');
    throw new ApiError('You appear to be offline. Check your internet connection.', 503);
  }

  const token = typeof window !== 'undefined' ? localStorage.getItem('tripzobox_token') : null;
  const headers = new Headers(fetchOptions.headers || {});

  if (!headers.has('Content-Type') && !(fetchOptions.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const url = `${BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId =
    controller && timeoutMs
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : undefined;

  // Surface a non-blocking "Waking server" hint only if a request takes > 2.5s (Render cold start)
  const slowBannerTimer =
    typeof window !== 'undefined'
      ? window.setTimeout(() => notifyConnectionState('waking'), 2500)
      : undefined;

  const canRetryAgain = () =>
    (isIdempotentGet || isSafeColdStartAuthPost) &&
    attempt < MAX_GET_RETRIES &&
    Date.now() - startedAt < TOTAL_RETRY_BUDGET_MS &&
    (typeof navigator === 'undefined' || navigator.onLine !== false);

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      headers,
      credentials: 'include', // Includes HTTP-only cookies
      ...(controller ? { signal: controller.signal } : {}),
    });

    if (TRANSIENT_STATUS_CODES.has(response.status) && canRetryAgain()) {
      notifyConnectionState('waking');
      warmBackend();
      await delay(getBackoffDelayMs(attempt));
      return executeFetchWithTimeout<T>(endpoint, options, attempt + 1, startedAt);
    }

    const json = await response.json().catch(() => null);

    if (!response.ok) {
      if (response.status < 500) {
        notifyConnectionState('idle');
      } else if (TRANSIENT_STATUS_CODES.has(response.status)) {
        notifyConnectionState('offline');
      }

      if (
        response.status === 401 &&
        isIdempotentGet &&
        !endpoint.startsWith('/auth/login') &&
        !endpoint.startsWith('/auth/signup') &&
        !endpoint.startsWith('/auth/forgot-password') &&
        !endpoint.startsWith('/auth/me')
      ) {
        const hadSession =
          Boolean(token) ||
          (typeof window !== 'undefined' && localStorage.getItem('tripzobox_auth_status') === 'true');
        if (hadSession) {
          unauthorizedListeners.forEach((fn) => {
            try {
              fn();
            } catch {}
          });
        }
      }

      const errorMessage = json?.message || `Request failed with status ${response.status}`;
      throw new ApiError(errorMessage, response.status, json?.errors);
    }

    notifyConnectionState('idle');
    return json;
  } catch (error: any) {
    if (error instanceof ApiError) {
      throw error;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      notifyConnectionState('device-offline');
      throw new ApiError('You are offline. Check your internet connection and retry.', 503);
    }

    const isAbort = error?.name === 'AbortError';
    if (canRetryAgain() && !isAbort) {
      notifyConnectionState('waking');
      warmBackend();
      await delay(getBackoffDelayMs(attempt));
      return executeFetchWithTimeout<T>(endpoint, options, attempt + 1, startedAt);
    }

    if (isAbort) {
      notifyConnectionState('offline');
      throw new ApiError(
        'Server is taking too long to respond (cloud instance may still be waking up). Please click Retry in a moment.',
        408
      );
    }

    notifyConnectionState('offline');
    throw new ApiError(error?.message || 'Unable to connect to TripzoBox server', 503);
  } finally {
    if (slowBannerTimer !== undefined) {
      window.clearTimeout(slowBannerTimer);
    }
    if (timeoutId !== undefined) {
      window.clearTimeout(timeoutId);
    }
  }
}

async function request<T = any>(
  endpoint: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<{ success: boolean; data: T; message?: string; meta?: any }> {
  const method = (options.method || 'GET').toUpperCase();
  const token = typeof window !== 'undefined' ? localStorage.getItem('tripzobox_token') || '' : '';

  // Deduplicate simultaneous identical GET requests while keeping strict per-session isolation
  if (method === 'GET' || method === 'HEAD') {
    const dedupeKey = `${method}::${endpoint}::${token ? token.slice(-12) : 'anon'}`;
    const existing = inFlightGetRequests.get(dedupeKey);
    if (existing) {
      return existing;
    }
    const promise = executeFetchWithTimeout<T>(endpoint, options, 0, Date.now()).finally(() => {
      inFlightGetRequests.delete(dedupeKey);
    });
    inFlightGetRequests.set(dedupeKey, promise);
    return promise;
  }

  // Deduplicate identical concurrent non-idempotent mutations (e.g. rapid double-clicks while waking up)
  const bodyKey =
    typeof options.body === 'string'
      ? options.body.slice(0, 512)
      : options.body instanceof FormData
        ? 'formdata'
        : '';
  const mutationKey = `${method}::${endpoint}::${token ? token.slice(-12) : 'anon'}::${bodyKey}`;
  if (!(options.body instanceof FormData)) {
    const existingMutation = inFlightMutations.get(mutationKey);
    if (existingMutation) {
      return existingMutation;
    }
  }

  const promise = executeFetchWithTimeout<T>(endpoint, options, 0, Date.now()).finally(() => {
    inFlightMutations.delete(mutationKey);
  });
  if (!(options.body instanceof FormData)) {
    inFlightMutations.set(mutationKey, promise);
  }
  return promise;
}

export const api = {
  get: <T = any>(endpoint: string, params?: Record<string, any>) => {
    let url = endpoint;
    if (params) {
      const searchParams = new URLSearchParams();
      Object.entries(params).forEach(([key, val]) => {
        if (val !== undefined && val !== null && val !== '') {
          if (Array.isArray(val)) {
            if (val.length > 0) searchParams.set(key, val.join(','));
          } else {
            searchParams.set(key, String(val));
          }
        }
      });
      const queryString = searchParams.toString();
      if (queryString) {
        url += (url.includes('?') ? '&' : '?') + queryString;
      }
    }
    return request<T>(url, { method: 'GET' });
  },

  post: <T = any>(endpoint: string, data?: any) => {
    return request<T>(endpoint, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  put: <T = any>(endpoint: string, data?: any) => {
    return request<T>(endpoint, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  patch: <T = any>(endpoint: string, data?: any) => {
    return request<T>(endpoint, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  delete: <T = any>(endpoint: string, data?: any) => {
    return request<T>(endpoint, {
      method: 'DELETE',
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    });
  },

  upload: async <T = any>(file: File, scope?: 'upload' | 'vault', timeoutMs = 45000) => {
    const formData = new FormData();
    formData.append('file', file);
    const endpoint = scope ? `/upload?scope=${encodeURIComponent(scope)}` : '/upload';
    return request<T>(endpoint, {
      method: 'POST',
      body: formData,
      timeoutMs,
    });
  },
};

// ============================================================================
// 1. AUTH & PROFILE APIS
// ============================================================================
export const authApi = {
  signup: async (data: { name: string; emailOrPhone: string; password?: string; [key: string]: any }) => {
    const res = await api.post('/auth/signup', data);
    if (res.data?.token) {
      localStorage.setItem('tripzobox_token', res.data.token);
    }
    return res.data;
  },

  login: async (emailOrPhone: string, password?: string) => {
    const res = await api.post('/auth/login', { emailOrPhone, password });
    if (res.data?.token) {
      localStorage.setItem('tripzobox_token', res.data.token);
    }
    return res.data;
  },

  syncSession: async (data: { email?: string; phone?: string; name?: string }) => {
    const res = await api.post('/auth/session-sync', data);
    if (res.data?.token) {
      localStorage.setItem('tripzobox_token', res.data.token);
    }
    return res.data;
  },

  logout: async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      localStorage.removeItem('tripzobox_token');
    }
  },

  getMe: async () => {
    const res = await api.get('/auth/me');
    return res.data?.user;
  },

  updateProfile: async (data: any) => {
    const res = await api.put('/auth/profile', data);
    return res.data?.user;
  },

  setSecurityQuestion: async (question: string, answer: string) => {
    return api.post('/auth/security-question', { question, answer });
  },

  requestReset: async (emailOrPhone: string, method: string = 'email', extra?: Record<string, any>) => {
    return api.post('/auth/forgot-password/request', { emailOrPhone, method, ...extra });
  },

  verifyOtp: async (emailOrPhone: string, otp: string) => {
    return api.post('/auth/forgot-password/verify-otp', { emailOrPhone, otp });
  },

  resetPassword: async (emailOrPhone: string, newPassword: string, token?: string) => {
    return api.post('/auth/forgot-password/reset', { emailOrPhone, newPassword, token });
  },

  getRecoveryCodes: async () => {
    const res = await api.get('/auth/recovery-codes');
    return res.data?.recoveryCodes || [];
  },

  resendVerification: async (emailOrPhone: string) => {
    return api.post('/auth/resend-verification', { emailOrPhone });
  },

  verifyEmail: async (token?: string, email?: string, otp?: string) => {
    const res = await api.post('/auth/verify-email', { token, email, otp });
    if (res.data?.token) {
      localStorage.setItem('tripzobox_token', res.data.token);
    }
    return res;
  },

  checkVerificationStatus: async (email: string) => {
    const res = await api.get('/auth/verification-status', { email });
    return res.data;
  },

  requestEmailChangeOtp: async (newEmail: string) => {
    const res = await api.post('/auth/email/request-otp', { newEmail });
    return res.data;
  },

  verifyEmailChangeOtp: async (newEmail: string, otp: string) => {
    const res = await api.post('/auth/email/verify-otp', { newEmail, otp });
    if (res.data?.token) {
      localStorage.setItem('tripzobox_token', res.data.token);
    }
    return res.data;
  },

  oauthLogin: async (data: { provider: 'Google' | 'Apple'; email: string; name?: string; avatarUrl?: string }) => {
    const res = await api.post('/auth/oauth', data);
    if (res.data?.token) {
      localStorage.setItem('tripzobox_token', res.data.token);
    }
    return res.data;
  },

  exchangeGoogleCode: async (code: string) => {
    const res = await api.post<{ token: string; user: any; redirect: string; isNewUser?: boolean }>('/auth/google/exchange', { code });
    if (res.data?.token) {
      localStorage.setItem('tripzobox_token', res.data.token);
    }
    return res.data;
  },

  setPassword: async (data: { currentPassword?: string; newPassword: string }) => {
    const res = await api.post<{ token: string; user: any }>('/auth/set-password', data);
    if (res.data?.token) {
      localStorage.setItem('tripzobox_token', res.data.token);
    }
    return res.data;
  },

  getGoogleAuthUrl: (redirectPath?: string): string => {
    const origin = getGoogleAuthOrigin();
    const params = new URLSearchParams();
    if (
      redirectPath &&
      redirectPath !== '/app/dashboard' &&
      redirectPath.startsWith('/') &&
      !redirectPath.startsWith('//')
    ) {
      params.set('redirect', redirectPath);
    }
    const qs = params.toString();
    return `${origin}/api/auth/google${qs ? `?${qs}` : ''}`;
  },

  getGoogleReauthUrl: (redirectPath: string = '/app/account-security?action=delete-account'): string => {
    const origin = getBackendOrigin();
    const params = new URLSearchParams({ mode: 'reauth' });
    if (redirectPath && redirectPath.startsWith('/') && !redirectPath.startsWith('//')) {
      params.set('redirect', redirectPath);
    }
    return `${origin}/api/auth/google?${params.toString()}`;
  },
};

// ============================================================================
// 2. TRIPS & DISCOVERY APIS
// ============================================================================
export const tripsApi = {
  getTrips: async (filters?: Record<string, any>) => {
    const res = await api.get('/trips', filters);
    return res.data;
  },

  getMyTrips: async () => {
    const res = await api.get('/trips/my');
    return res.data;
  },

  getSavedTrips: async () => {
    const res = await api.get('/trips/saved');
    return res.data;
  },

  toggleSaveTrip: async (tripId: string) => {
    const res = await api.post(`/trips/saved/${tripId}/toggle`);
    return res.data;
  },

  getTripById: async (tripId: string, code?: string) => {
    const res = await api.get(`/trips/${tripId}`, code ? { code } : undefined);
    return res.data;
  },

  getTripByRoomCode: async (code: string) => {
    const res = await api.get(`/trips/code/${encodeURIComponent(code)}`);
    return res.data;
  },

  joinTripByRoomCode: async (code: string) => {
    const res = await api.post('/trips/join-by-code', { code });
    return res.data;
  },

  createTrip: async (tripData: any) => {
    const res = await api.post('/trips', tripData);
    return res.data;
  },

  updateTrip: async (tripId: string, data: any) => {
    const res = await api.put(`/trips/${tripId}`, data);
    return res.data;
  },

  deleteTrip: async (tripId: string) => {
    const res = await api.delete(`/trips/${tripId}`);
    return res.data;
  },

  transferLeadership: async (tripId: string, newLeaderId: string) => {
    const res = await api.post(`/trips/${tripId}/transfer-leadership`, { newLeaderId });
    return res.data;
  },

  updateRoomType: async (tripId: string, roomType: 'public' | 'private') => {
    const res = await api.put(`/trips/${tripId}/room-type`, { roomType });
    return res.data;
  },

  requestJoin: async (tripId: string, details?: any) => {
    const res = await api.post(`/trips/${tripId}/join`, details || {});
    return res.data;
  },

  getRequests: async (tripId: string) => {
    const res = await api.get(`/trips/${tripId}/requests`);
    return res.data;
  },

  acceptRequest: async (tripId: string, requestId: string) => {
    const res = await api.post(`/trips/${tripId}/requests/${requestId}/accept`);
    return res.data;
  },

  declineRequest: async (tripId: string, requestId: string) => {
    const res = await api.post(`/trips/${tripId}/requests/${requestId}/decline`);
    return res.data;
  },
};

// ============================================================================
// 3. DESTINATIONS APIS
// ============================================================================
export const destinationsApi = {
  getDestinations: async (params?: Record<string, any>) => {
    const res = await api.get('/destinations', params);
    return res.data;
  },

  getDestinationBySlug: async (slug: string) => {
    const res = await api.get(`/destinations/${slug}`);
    return res.data;
  },

  createDestination: async (data: any) => {
    const res = await api.post('/destinations', data);
    return res.data;
  },

  updateVisibility: async (id: string, isPublic: boolean) => {
    const res = await api.patch(`/destinations/${encodeURIComponent(id)}/visibility`, { isPublic });
    return res.data;
  },
};

// ============================================================================
// 4. DIARY & EXPERIENCES APIS
// ============================================================================
export const diaryApi = {
  getEntries: async () => {
    const res = await api.get('/diary');
    return res.data;
  },

  createEntry: async (data: any) => {
    const res = await api.post('/diary', data);
    return res.data;
  },

  updateEntry: async (id: string, data: any) => {
    const res = await api.put(`/diary/${id}`, data);
    return res.data;
  },

  deleteEntry: async (id: string) => {
    const res = await api.delete(`/diary/${id}`);
    return res.data;
  },
};

// ============================================================================
// 5. STORIES APIS
// ============================================================================
export const storiesApi = {
  getStories: async (params?: Record<string, any>) => {
    const res = await api.get('/stories', params);
    return res.data;
  },

  getStoryBySlug: async (slug: string) => {
    const res = await api.get(`/stories/${encodeURIComponent(slug)}`);
    return res.data;
  },

  createStory: async (data: any) => {
    const res = await api.post('/stories', data);
    return res.data;
  },

  updateStory: async (id: string, data: any) => {
    const res = await api.put(`/stories/${id}`, data);
    return res.data;
  },

  deleteStory: async (id: string) => {
    const res = await api.delete(`/stories/${id}`);
    return res.data;
  },

  likeStory: async (id: string) => {
    const res = await api.post(`/stories/${encodeURIComponent(id)}/like`);
    return res.data;
  },

  getComments: async (id: string) => {
    const res = await api.get(`/stories/${encodeURIComponent(id)}/comments`);
    return res.data;
  },

  addComment: async (id: string, text: string) => {
    const res = await api.post(`/stories/${encodeURIComponent(id)}/comments`, { text });
    return res.data;
  },

  deleteComment: async (id: string, commentId: string) => {
    const res = await api.delete(
      `/stories/${encodeURIComponent(id)}/comments/${encodeURIComponent(commentId)}`
    );
    return res.data;
  },
};

// ============================================================================
// 6. MESSAGING & CHATS APIS
// ============================================================================
export const messagesApi = {
  getThreads: async () => {
    const res = await api.get('/messages/threads');
    return res.data;
  },

  getMessages: async (tripId: string) => {
    const res = await api.get(`/messages/threads/${tripId}`);
    return res.data;
  },

  sendMessage: async (tripId: string, text: string) => {
    const res = await api.post(`/messages/threads/${tripId}`, { text });
    return res.data;
  },
};

// ============================================================================
// 7. NOTIFICATIONS APIS
// ============================================================================
export const notificationsApi = {
  getNotifications: async () => {
    const res = await api.get('/notifications');
    return res.data;
  },

  markRead: async (id: string) => {
    const res = await api.put(`/notifications/${id}/read`);
    return res.data;
  },

  markAllRead: async () => {
    const res = await api.put('/notifications/read-all');
    return res.data;
  },
};

// ============================================================================
// 8. TRAVEL VAULT & SAFETY APIS
// ============================================================================
export const vaultApi = {
  getDocuments: async () => {
    const res = await api.get('/vault/documents');
    return res.data;
  },

  createDocument: async (docData: any) => {
    const res = await api.post('/vault/documents', docData);
    return res.data;
  },

  requestDocumentOtp: async (data: {
    channel: 'email' | 'phone';
    documentName?: string;
    documentType?: string;
  }) => {
    const res = await api.post('/vault/documents/request-otp', data);
    return res.data;
  },

  verifyDocumentOtp: async (data: {
    identifier: string;
    otp: string;
    documentId?: string;
    documentType?: string;
  }) => {
    const res = await api.post('/vault/documents/verify-otp', data);
    return res.data;
  },

  updateDocument: async (id: string, updates: any) => {
    const res = await api.put(`/vault/documents/${id}`, updates);
    return res.data;
  },

  deleteDocument: async (id: string) => {
    const res = await api.delete(`/vault/documents/${id}`);
    return res.data;
  },

  getEmergencyContacts: async () => {
    const res = await api.get('/vault/emergency-contacts');
    return res.data;
  },

  createEmergencyContact: async (contact: any) => {
    const res = await api.post('/vault/emergency-contacts', contact);
    return res.data;
  },

  updateEmergencyContact: async (id: string, updates: any) => {
    const res = await api.put(`/vault/emergency-contacts/${id}`, updates);
    return res.data;
  },

  deleteEmergencyContact: async (id: string) => {
    const res = await api.delete(`/vault/emergency-contacts/${id}`);
    return res.data;
  },

  getTrustedContacts: async () => {
    const res = await api.get('/vault/trusted-contacts');
    return res.data;
  },

  toggleTrustedContactAccess: async (id: string) => {
    const res = await api.put(`/vault/trusted-contacts/${id}/toggle`);
    return res.data;
  },

  getSharedAccess: async () => {
    const res = await api.get('/vault/shared-access');
    return res.data;
  },

  createSharedAccess: async (record: any) => {
    const res = await api.post('/vault/shared-access', record);
    return res.data;
  },

  revokeSharedAccess: async (id: string) => {
    const res = await api.delete(`/vault/shared-access/${id}`);
    return res.data;
  },

  searchEligibleContacts: async (query: string = '') => {
    const res = await api.get('/vault/contacts/search', query.trim() ? { q: query.trim() } : undefined);
    return res.data;
  },

  getSharedWithMe: async () => {
    const res = await api.get('/vault/shared-with-me');
    return res.data;
  },

  uploadFile: async (file: File, scope: 'upload' | 'vault' = 'upload') => {
    const res = await api.upload<{
      url: string;
      filename: string;
      originalName: string;
      mimetype: string;
      size: number;
    }>(file, scope);
    return res.data;
  },

  getSettings: async () => {
    const res = await api.get('/vault/settings');
    return res.data;
  },

  updateEmergencyConfig: async (config: any) => {
    const res = await api.put('/vault/emergency-config', config);
    return res.data;
  },

  clearEmergencyConfig: async () => {
    const res = await api.delete('/vault/emergency-config');
    return res.data;
  },

  updateSecuritySettings: async (settings: any) => {
    const res = await api.put('/vault/security-settings', settings);
    return res.data;
  },
};

// ============================================================================
// 9. TRUST & SAFETY APIS
// ============================================================================
export const safetyApi = {
  // Mobile Phone OTP
  requestPhoneOtp: async (phone: string) => {
    const res = await api.post('/safety/phone/request-otp', { phone });
    return res.data;
  },

  verifyPhoneOtp: async (phone: string, otp: string) => {
    const res = await api.post('/safety/phone/verify-otp', { phone, otp });
    return res.data;
  },

  // Email Change OTP
  requestEmailChangeOtp: async (newEmail: string) => {
    const res = await api.post('/safety/email/request-otp', { newEmail });
    return res.data;
  },

  verifyEmailChangeOtp: async (newEmail: string, otp: string) => {
    const res = await api.post('/safety/email/verify-otp', { newEmail, otp });
    if (res.data?.token) {
      localStorage.setItem('tripzobox_token', res.data.token);
    }
    return res.data;
  },

  // Government ID Verification
  initiateIdentityVerification: async (documentType: string, consentGiven: boolean = true) => {
    const res = await api.post('/safety/identity/initiate', { documentType, consentGiven });
    return res.data;
  },

  getIdentityStatus: async () => {
    const res = await api.get('/safety/identity/status');
    return res.data;
  },

  simulateIdentityResult: async (status: 'VERIFIED' | 'REJECTED' | 'FAILED', rejectionReason?: string) => {
    const res = await api.post('/safety/identity/simulate-result', { status, rejectionReason });
    return res.data;
  },

  // Traveller Ratings & Reviews
  submitTravellerReview: async (reviewData: {
    tripId: string;
    revieweeId: string;
    ratings: {
      overall?: number;
      friendliness?: number;
      communication: number;
      punctuality: number;
      cooperation: number;
      responsibility?: number;
      respectfulBehaviour?: number;
    };
    tags?: string[];
    comment?: string;
  }) => {
    const res = await api.post('/reviews', reviewData);
    return res.data;
  },

  getUserReviews: async (userId: string) => {
    const res = await api.get(`/reviews/user/${userId}`);
    return res.data;
  },

  reportReview: async (reviewId: string, reason: string) => {
    const res = await api.post(`/reviews/${reviewId}/report`, { reason });
    return res.data;
  },

  getReviewableCompanions: async () => {
    const res = await api.get('/safety/reviews/companions');
    return res.data?.companions || [];
  },

  getTripEligibility: async (tripId: string) => {
    const res = await api.get(`/reviews/trip/${tripId}`);
    return res.data;
  },

  getUserSummary: async (userId: string) => {
    const res = await api.get(`/reviews/summary/${userId}`);
    return res.data;
  },

  // Reports
  submitReport: async (reportData: {
    targetType: 'user' | 'trip' | 'message';
    targetId: string;
    targetName?: string;
    category: string;
    description: string;
    evidenceUrl?: string;
  }) => {
    const res = await api.post('/safety/reports', reportData);
    return res.data;
  },

  getMyReports: async () => {
    const res = await api.get('/safety/reports/my');
    return res.data?.reports || [];
  },

  // Blocks
  blockUser: async (targetUserId: string, reason?: string) => {
    const res = await api.post('/safety/block', { targetUserId, reason });
    return res.data;
  },

  unblockUser: async (targetUserId: string) => {
    const res = await api.post('/safety/unblock', { targetUserId });
    return res.data;
  },

  getBlockedUsers: async () => {
    const res = await api.get('/safety/blocked-users');
    return res.data?.blockedUsers || [];
  },

  // Emergency & Safety Guidelines
  getEmergencyInfo: async () => {
    const res = await api.get('/safety/emergency-info');
    return res.data;
  },

  shareTripWithEmergencyContact: async (data: {
    tripId?: string;
    contactPhone?: string;
    contactEmail?: string;
    shareLocationConsent?: boolean;
    location?: { lat: number; lng: number };
  }) => {
    const res = await api.post('/safety/emergency-share', data);
    return {
      ...(res.data || {}),
      message: res.message,
    };
  },

  // Admin Moderation
  getAdminReports: async (params?: { status?: string; category?: string }) => {
    const res = await api.get('/safety/admin/reports', params);
    return res.data;
  },

  getAdminReportById: async (reportId: string) => {
    const res = await api.get(`/safety/admin/reports/${reportId}`);
    return res.data?.report;
  },

  updateReportStatus: async (reportId: string, status: string, moderatorNotes?: string) => {
    const res = await api.put(`/safety/admin/reports/${reportId}/status`, { status, moderatorNotes });
    return res.data;
  },

  suspendUser: async (userId: string, reason: string, reportId?: string) => {
    const res = await api.post(`/safety/admin/users/${userId}/suspend`, { reason, reportId });
    return res.data;
  },

  restoreUser: async (userId: string, reason?: string) => {
    const res = await api.post(`/safety/admin/users/${userId}/restore`, { reason });
    return res.data;
  },

  getAuditLogs: async () => {
    const res = await api.get('/safety/admin/audit-logs');
    return res.data?.logs || [];
  },
};

// ============================================================================
// 10. PUBLIC CMS CONTENT APIS
// ============================================================================
export const contentApi = {
  getHomepageContent: async () => {
    try {
      const res = await api.get('/content/homepage');
      return res.data;
    } catch {
      return null;
    }
  },

  getPageContent: async (slug: string) => {
    try {
      const res = await api.get(`/content/pages/${slug}`);
      return res.data;
    } catch {
      return null;
    }
  },
};

// ============================================================================
// 11. TRAVELLER REVIEWS ALIAS API
// ============================================================================
export const reviewsApi = {
  submitReview: safetyApi.submitTravellerReview,
  getUserReviews: safetyApi.getUserReviews,
  getUserSummary: safetyApi.getUserSummary,
  getTripEligibility: safetyApi.getTripEligibility,
  reportReview: safetyApi.reportReview,
  getReviewableCompanions: safetyApi.getReviewableCompanions,
};

// ============================================================================
// 12. ACCOUNT DELETION & LIFECYCLE APIS
// ============================================================================
export interface AccountDeletionPreflight {
  canDelete: boolean;
  blockingTrips: Array<{
    id: string;
    name: string;
    destination: string;
    startDate: string;
    endDate: string;
    status: string;
    eligibleNewLeaders: Array<{
      id: string;
      name: string;
      avatarUrl?: string;
      city?: string;
    }>;
  }>;
  authMethods: {
    hasPassword: boolean;
    isGoogleConnected: boolean;
    isAppleConnected: boolean;
    requiresEmailOtp: boolean;
    maskedEmail: string | null;
    hasRecentReauth: boolean;
  };
  impactSummary: {
    activeLedTrips: number;
    joinedTrips: number;
    pendingJoinRequests: number;
    vaultDocuments: number;
    diaryEntries: number;
    publicStories: number;
    privateOrDraftStories: number;
    reviewsAuthored: number;
    notifications: number;
  };
  retentionPolicy: {
    deleted: string[];
    anonymized: string[];
    retainedForCompliance: string[];
  };
}

export const accountDeletionApi = {
  getPreflight: async (): Promise<AccountDeletionPreflight> => {
    const res = await api.get<AccountDeletionPreflight>('/users/me/deletion-preflight');
    return res.data;
  },

  verifyPasswordReauth: async (currentPassword: string) => {
    const res = await api.post('/users/me/deletion-reauth', { currentPassword });
    return res.data;
  },

  verifyOAuthFallbackReauth: async (
    provider: 'apple' | 'passwordless',
    confirmationPhrase: string
  ) => {
    const res = await api.post('/users/me/deletion-reauth', {
      provider,
      confirmationPhrase,
    });
    return res.data;
  },

  requestDeletionOtp: async (currentPassword?: string) => {
    const res = await api.post('/users/me/deletion-otp', {
      ...(currentPassword ? { currentPassword } : {}),
    });
    return res.data as {
      otpRequired: boolean;
      maskedEmail: string | null;
      expiresInSeconds?: number;
      resendCooldownSeconds?: number;
    };
  },

  deleteCurrentAccount: async (payload: {
    currentPassword?: string;
    otp?: string;
    confirmationText?: string;
    confirmDeletion: boolean;
    reason?: string;
  }) => {
    const res = await api.delete<{
      deleted: boolean;
      deletedAt: string;
      confirmationEmailSent: boolean;
    }>('/users/me', payload);
    return res;
  },
};

// ============================================================================
// 14. DYNAMIC CONFIGURATION APIS
// ============================================================================
export const configApi = {
  getAuthConfig: async () => {
    const res = await api.get<{
      google: boolean;
      emailOtp: boolean;
      smsOtp: boolean;
      apple: boolean;
    }>('/config/auth');
    return res.data;
  },
};

// ============================================================================
// 15. TRAVELLER PROFILES & FOLLOW GRAPH APIS
// ============================================================================
export const usersApi = {
  getPublicProfile: async (userId: string) => {
    const res = await api.get(`/users/${encodeURIComponent(userId)}/profile`);
    return res.data;
  },

  getFollowStatus: async (userId: string) => {
    const res = await api.get<{
      userId: string;
      isFollowing: boolean;
      followsYou: boolean;
      followersCount: number;
      followingCount: number;
    }>(`/users/${encodeURIComponent(userId)}/follow-status`);
    return res.data;
  },

  followUser: async (userId: string) => {
    const res = await api.post<{
      userId: string;
      isFollowing: boolean;
      followersCount: number;
      followingCount: number;
      viewerFollowingCount: number;
      viewerFollowersCount: number;
    }>(`/users/${encodeURIComponent(userId)}/follow`);
    return res.data;
  },

  unfollowUser: async (userId: string) => {
    const res = await api.delete<{
      userId: string;
      isFollowing: boolean;
      followersCount: number;
      followingCount: number;
      viewerFollowingCount: number;
      viewerFollowersCount: number;
    }>(`/users/${encodeURIComponent(userId)}/follow`);
    return res.data;
  },

  getFollowers: async (userId: string) => {
    const res = await api.get<{ users: any[]; total: number }>(
      `/users/${encodeURIComponent(userId)}/followers`
    );
    return res.data;
  },

  getFollowing: async (userId: string) => {
    const res = await api.get<{ users: any[]; total: number }>(
      `/users/${encodeURIComponent(userId)}/following`
    );
    return res.data;
  },
};




