import { api, getBackendOrigin } from './api';

const STATIC_PUBLIC_ASSET_RE = /^(?:favicon\.png|logo\.png|logo-icon\.png|logo-horizontal\.png|robots\.txt|sitemap\.xml)$/i;

const isLocalHostname = (hostname: string): boolean => {
  const h = (hostname || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0';
};

const extractUploadPath = (pathname: string): string | null => {
  const cleaned = pathname.replace(/\/api\/(?:v1\/)?uploads\//i, '/uploads/');
  const idx = cleaned.toLowerCase().indexOf('/uploads/');
  if (idx !== -1) {
    return cleaned.slice(idx);
  }
  if (/^uploads\/[^?#]+/i.test(cleaned)) {
    return `/${cleaned}`;
  }
  return null;
};

/**
 * Resolves any stored or API-returned image/media reference to a valid browser URL:
 * - Normalizes `/uploads/...`, `uploads/...`, `/api/v1/uploads/...`, and Render `/uploads/...`
 * - Routes production uploads same-origin via `https://tripzobox.com/uploads/...`
 * - Upgrades insecure `http://` links to `https://` in HTTPS environments
 * - Filters empty strings, `"null"`, `"undefined"`, and cross-origin dead localhost blobs
 */
export const resolveImageUrl = (rawUrl?: string | null): string => {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return '';

  if (trimmed.startsWith('data:')) {
    return trimmed;
  }

  const isBrowser = typeof window !== 'undefined';
  const currentHost = isBrowser ? window.location.hostname : '';
  const currentOrigin = isBrowser ? window.location.origin : '';
  const currentProtocol = isBrowser ? window.location.protocol : 'https:';
  const onLocalhost = isLocalHostname(currentHost);
  const onTripzoboxDomain = currentHost.endsWith('tripzobox.com');

  if (trimmed.startsWith('blob:')) {
    // Discard stale local-dev blob URLs if rendered in production
    if (!onLocalhost && /^blob:https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)/i.test(trimmed)) {
      return '';
    }
    return trimmed;
  }

  if (STATIC_PUBLIC_ASSET_RE.test(trimmed)) {
    return `/${trimmed}`;
  }

  const directUploadPath = !/^[a-z]+:\/\//i.test(trimmed) && !trimmed.startsWith('//')
    ? extractUploadPath(trimmed.startsWith('/') ? trimmed : `/${trimmed}`)
    : null;
  if (directUploadPath) {
    if (onTripzoboxDomain && currentOrigin) {
      return `${currentOrigin}${directUploadPath}`;
    }
    return `${getBackendOrigin()}${directUploadPath}`;
  }

  if (trimmed.startsWith('/')) {
    return trimmed;
  }

  const candidate = trimmed.startsWith('//') ? `${currentProtocol}${trimmed}` : trimmed;
  if (/^https?:\/\//i.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      const uploadPath = extractUploadPath(parsed.pathname);

      // Rewrite Render / localhost / duplicate-API /uploads/... URLs to canonical host
      if (uploadPath) {
        const hostLower = parsed.hostname.toLowerCase();
        if (onTripzoboxDomain && (hostLower === 'tripzobox-api.onrender.com' || hostLower.endsWith('tripzobox.com') || isLocalHostname(hostLower))) {
          return `${currentOrigin}${uploadPath}${parsed.search}`;
        }
        if (!onLocalhost && isLocalHostname(hostLower)) {
          return `${getBackendOrigin()}${uploadPath}${parsed.search}`;
        }
        parsed.pathname = uploadPath;
      }

      if (
        parsed.protocol === 'http:' &&
        (currentProtocol === 'https:' ||
          parsed.hostname.endsWith('tripzobox.com') ||
          parsed.hostname === 'tripzobox-api.onrender.com' ||
          parsed.hostname === 'images.unsplash.com' ||
          parsed.hostname.endsWith('googleusercontent.com') ||
          parsed.hostname === 'api.dicebear.com')
      ) {
        parsed.protocol = 'https:';
      }

      return parsed.toString();
    } catch {
      return trimmed;
    }
  }

  return '';
};

export const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

/**
 * Uploads an image/media file persistently to the backend (MongoDB MediaAsset + disk cache),
 * falling back to a Data URL (never an ephemeral `blob:` URL) if the device is offline.
 */
export const uploadMediaFile = async (
  file: File,
  options: { scope?: 'upload' | 'vault'; allowDataUrlFallback?: boolean } = {}
): Promise<string> => {
  const { scope = 'upload', allowDataUrlFallback = true } = options;

  try {
    const res = await api.upload<{ url?: string }>(file, scope);
    const uploadedUrl = res?.data?.url;
    if (uploadedUrl) {
      return resolveImageUrl(uploadedUrl) || uploadedUrl;
    }
  } catch (err) {
    if (!allowDataUrlFallback) {
      throw err;
    }
  }

  return readFileAsDataUrl(file);
};
