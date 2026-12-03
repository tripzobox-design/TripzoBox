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

const RASTER_COMPRESS_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Resizes and compresses large raster photos client-side before upload so multi-MB camera photos
 * finish uploading quickly on mobile networks instead of stalling on large payloads.
 */
export const optimizeImageForUpload = async (
  file: File,
  options: { maxDimension?: number; quality?: number; minBytesToCompress?: number } = {}
): Promise<File> => {
  const {
    maxDimension = 1440,
    quality = 0.82,
    minBytesToCompress = 140 * 1024,
  } = options;

  if (
    typeof document === 'undefined' ||
    !RASTER_COMPRESS_TYPES.has(file.type) ||
    file.size <= minBytesToCompress
  ) {
    return file;
  }

  let objectUrl = '';
  try {
    const decoded = await Promise.race([
      (async () => {
        if (typeof createImageBitmap === 'function') {
          const bmp = await createImageBitmap(file);
          return {
            width: bmp.width,
            height: bmp.height,
            draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => ctx.drawImage(bmp, 0, 0, w, h),
            cleanup: () => bmp.close?.(),
          };
        }

        objectUrl = URL.createObjectURL(file);
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Image decode failed'));
          el.src = objectUrl;
        });
        return {
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
          draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => ctx.drawImage(img, 0, 0, w, h),
          cleanup: () => {},
        };
      })(),
      new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error('Decode timeout')), 3000)),
    ]);

    try {
      const { width, height } = decoded;
      if (!width || !height) return file;

      const scale = Math.min(1, maxDimension / Math.max(width, height));
      const targetWidth = Math.max(1, Math.round(width * scale));
      const targetHeight = Math.max(1, Math.round(height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;

      decoded.draw(ctx, targetWidth, targetHeight);

      const encode = (mime: string): Promise<Blob | null> =>
        new Promise((resolve) => canvas.toBlob((b) => resolve(b), mime, quality));

      let blob = await encode('image/webp');
      let targetExt = '.webp';
      let targetMime = 'image/webp';

      if (!blob || blob.type !== 'image/webp') {
        if (file.type === 'image/png') {
          // Composite onto white before JPEG encoding if source might have transparency
          const jpegCanvas = document.createElement('canvas');
          jpegCanvas.width = targetWidth;
          jpegCanvas.height = targetHeight;
          const jCtx = jpegCanvas.getContext('2d');
          if (jCtx) {
            jCtx.fillStyle = '#ffffff';
            jCtx.fillRect(0, 0, targetWidth, targetHeight);
            jCtx.drawImage(canvas, 0, 0);
            blob = await new Promise((resolve) => jCtx && jpegCanvas.toBlob((b) => resolve(b), 'image/jpeg', quality));
          } else {
            blob = await encode('image/jpeg');
          }
        } else {
          blob = await encode('image/jpeg');
        }
        targetExt = '.jpg';
        targetMime = 'image/jpeg';
      }

      if (!blob || blob.size >= file.size * 0.95) {
        return file;
      }

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
      return new File([blob], `${baseName}${targetExt}`, {
        type: targetMime,
        lastModified: Date.now(),
      });
    } finally {
      decoded.cleanup();
    }
  } catch {
    return file;
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
};

/**
 * Uploads an image/media file persistently to the backend (MongoDB MediaAsset + disk cache),
 * automatically compressing large photos first and falling back to a Data URL if offline.
 */
export const uploadMediaFile = async (
  file: File,
  options: { scope?: 'upload' | 'vault'; allowDataUrlFallback?: boolean; maxDimension?: number } = {}
): Promise<string> => {
  const { scope = 'upload', allowDataUrlFallback = true, maxDimension = 1440 } = options;

  const preparedFile =
    scope === 'vault'
      ? file
      : await optimizeImageForUpload(file, { maxDimension });

  try {
    const res = await api.upload<{ url?: string }>(preparedFile, scope, 18000);
    const uploadedUrl = res?.data?.url;
    if (uploadedUrl) {
      return resolveImageUrl(uploadedUrl) || uploadedUrl;
    }
  } catch (err) {
    if (!allowDataUrlFallback) {
      throw err;
    }
  }

  return readFileAsDataUrl(preparedFile);
};
