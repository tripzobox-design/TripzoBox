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
    minBytesToCompress = 80 * 1024,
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

export const buildResponsiveImage = (
  rawUrl?: string | null,
  options: { widthHint?: number; sizes?: string } = {}
): { src: string; srcSet?: string; sizes?: string } => {
  const resolved = resolveImageUrl(rawUrl);
  if (!resolved || resolved.startsWith('data:') || resolved.startsWith('blob:')) {
    return { src: resolved };
  }

  const widthHint = options.widthHint || 800;

  try {
    const parsed = new URL(resolved, typeof window !== 'undefined' ? window.location.origin : 'https://tripzobox.com');
    const pathLower = parsed.pathname.toLowerCase();

    if (
      pathLower.endsWith('.svg') ||
      pathLower.endsWith('.gif') ||
      pathLower.endsWith('.pdf') ||
      STATIC_PUBLIC_ASSET_RE.test(pathLower.replace(/^\//, ''))
    ) {
      return { src: resolved };
    }

    // 1. Self-hosted TripzoBox /uploads/* assets — serve resized WebP variants on demand
    if (pathLower.includes('/uploads/')) {
      const makeUploadUrl = (w: number, q: number): string => {
        const variantUrl = new URL(parsed.toString());
        variantUrl.searchParams.set('w', String(w));
        variantUrl.searchParams.set('q', String(q));
        variantUrl.searchParams.set('fmt', 'webp');
        return variantUrl.toString();
      };

      const snapped = widthHint <= 160 ? 120 : widthHint <= 300 ? 240 : widthHint <= 500 ? 400 : widthHint <= 900 ? 800 : 1200;
      const src = makeUploadUrl(snapped, snapped >= 800 ? 80 : 78);
      const widths = snapped <= 240 ? [120, 240] : snapped <= 800 ? [400, 800] : [400, 800, 1200];
      const srcSet = widths.map((w) => `${makeUploadUrl(w, w >= 800 ? 80 : 76)} ${w}w`).join(', ');
      const defaultSizes =
        options.sizes ||
        (snapped <= 240
          ? '120px'
          : '(max-width: 640px) 92vw, (max-width: 1024px) 50vw, 420px');

      return { src, srcSet, sizes: defaultSizes };
    }

    // 2. Unsplash CDN — request WebP/AVIF auto-format and responsive widths instead of 2400px originals
    if (parsed.hostname === 'images.unsplash.com') {
      const makeUnsplashUrl = (w: number, q: number): string => {
        const u = new URL(parsed.toString());
        u.searchParams.set('auto', 'format');
        u.searchParams.set('fit', u.searchParams.get('fit') || 'crop');
        u.searchParams.set('w', String(w));
        u.searchParams.set('q', String(q));
        return u.toString();
      };

      const snapped = widthHint <= 160 ? 160 : widthHint <= 300 ? 320 : widthHint <= 520 ? 480 : widthHint <= 950 ? 800 : widthHint <= 1300 ? 1200 : 1600;
      const src = makeUnsplashUrl(snapped, snapped >= 1000 ? 80 : 78);
      const widths = snapped <= 320 ? [160, 320] : snapped <= 800 ? [400, 800] : [480, 800, 1200];
      const srcSet = widths.map((w) => `${makeUnsplashUrl(w, w >= 1000 ? 80 : 76)} ${w}w`).join(', ');
      const defaultSizes =
        options.sizes ||
        (snapped <= 240
          ? '96px'
          : '(max-width: 640px) 94vw, (max-width: 1024px) 50vw, 600px');

      return { src, srcSet, sizes: defaultSizes };
    }
  } catch {
    return { src: resolved };
  }

  return { src: resolved };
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
    const res = await api.upload<{ url?: string }>(preparedFile, scope, 45000);
    const uploadedUrl = res?.data?.url;
    if (uploadedUrl) {
      return resolveImageUrl(uploadedUrl) || uploadedUrl;
    }
  } catch (err) {
    if (!allowDataUrlFallback) {
      throw err;
    }
  }

  // Tighten offline fallback resolution so inline Data URLs never bloat JSON payloads
  const compactFallback =
    scope === 'vault'
      ? preparedFile
      : await optimizeImageForUpload(preparedFile, {
          maxDimension: Math.min(maxDimension, 960),
          quality: 0.72,
          minBytesToCompress: 60 * 1024,
        });
  return readFileAsDataUrl(compactFallback);
};

export const uploadMediaBatch = async (
  files: File[],
  options: {
    scope?: 'upload' | 'vault';
    concurrency?: number;
    maxDimension?: number;
    allowDataUrlFallback?: boolean;
    onProgress?: (completed: number, total: number, url?: string) => void;
  } = {}
): Promise<string[]> => {
  const {
    scope = 'upload',
    concurrency = 3,
    maxDimension = 1440,
    allowDataUrlFallback = true,
    onProgress,
  } = options;

  // Deduplicate identical files before compressing or uploading
  const seenKeys = new Set<string>();
  const uniqueFiles: File[] = [];
  for (const file of files) {
    const key = `${file.name}:${file.size}:${file.lastModified}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      uniqueFiles.push(file);
    }
  }

  const total = uniqueFiles.length;
  if (total === 0) return [];

  const results: Array<string | null> = new Array(total).fill(null);
  let nextIndex = 0;
  let completed = 0;

  const worker = async () => {
    while (nextIndex < total) {
      const currentIdx = nextIndex++;
      const file = uniqueFiles[currentIdx];
      let url: string | undefined;
      try {
        url = await uploadMediaFile(file, { scope, maxDimension, allowDataUrlFallback });
        if (url) {
          results[currentIdx] = url;
        }
      } catch {
        // Skip failed file without stalling the rest of the batch
      } finally {
        completed += 1;
        onProgress?.(completed, total, url);
      }
    }
  };

  const workerCount = Math.min(concurrency, total);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return Array.from(new Set(results.filter((u): u is string => Boolean(u))));
};
