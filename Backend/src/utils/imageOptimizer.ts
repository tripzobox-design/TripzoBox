import fs from 'fs';
import path from 'path';

export type SupportedVariantFormat = 'webp' | 'avif' | 'jpeg' | 'png';

const WIDTH_BUCKETS = [120, 240, 400, 640, 800, 1200, 1600] as const;
const OPTIMIZABLE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MIN_UPLOAD_OPTIMIZE_BYTES = 48 * 1024; // Preserve tiny images/tests verbatim

let sharpPromise: Promise<any> | null = null;
const getSharp = async (): Promise<any | null> => {
  if (!sharpPromise) {
    sharpPromise = import('sharp')
      .then((mod) => mod.default || mod)
      .catch(() => null);
  }
  return sharpPromise;
};

export const snapWidthBucket = (rawWidth: number): number => {
  if (!Number.isFinite(rawWidth) || rawWidth <= 0) return 0;
  for (const bucket of WIDTH_BUCKETS) {
    if (rawWidth <= bucket) return bucket;
  }
  return 1600;
};

export const parseVariantQuery = (
  query: Record<string, any>,
  acceptHeader: string = ''
): { width: number; quality: number; format: SupportedVariantFormat | null } => {
  const rawW = Number(query.w || query.width || 0);
  const width = rawW > 0 ? snapWidthBucket(rawW) : 0;

  const rawQ = Number(query.q || query.quality || 78);
  const quality = Number.isFinite(rawQ) ? Math.min(90, Math.max(45, Math.round(rawQ))) : 78;

  const rawFmt = String(query.fmt || query.format || '').trim().toLowerCase();
  let format: SupportedVariantFormat | null = null;
  if (rawFmt === 'webp' || rawFmt === 'avif' || rawFmt === 'jpeg' || rawFmt === 'png') {
    format = rawFmt;
  } else if (rawFmt === 'jpg') {
    format = 'jpeg';
  } else if (rawFmt === 'auto') {
    if (acceptHeader.includes('image/webp')) {
      format = 'webp';
    } else if (acceptHeader.includes('image/avif')) {
      format = 'avif';
    }
  }

  return { width, quality, format };
};

export const optimizeUploadedImage = async (
  buffer: Buffer,
  mimetype: string,
  options: { source?: string; maxDimension?: number } = {}
): Promise<Buffer> => {
  if (
    !buffer.length ||
    options.source === 'vault' ||
    !OPTIMIZABLE_MIMES.has(mimetype) ||
    buffer.length < MIN_UPLOAD_OPTIMIZE_BYTES
  ) {
    return buffer;
  }

  const sharp = await getSharp();
  if (!sharp) return buffer;

  try {
    const maxDim = options.maxDimension || 1600;
    let pipeline = sharp(buffer)
      .rotate()
      .resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true });

    if (mimetype === 'image/jpeg') {
      pipeline = pipeline.jpeg({ quality: 82, mozjpeg: true, progressive: true });
    } else if (mimetype === 'image/png') {
      pipeline = pipeline.png({ compressionLevel: 9, palette: true, quality: 84, effort: 7 });
    } else if (mimetype === 'image/webp') {
      pipeline = pipeline.webp({ quality: 80, effort: 4 });
    }

    const optimized: Buffer = await pipeline.toBuffer();
    if (optimized.length > 0 && optimized.length < buffer.length) {
      return optimized;
    }
    return buffer;
  } catch {
    return buffer;
  }
};

export const getVariantCachePath = (
  uploadDir: string,
  filename: string,
  width: number,
  quality: number,
  format: SupportedVariantFormat | 'orig'
): string => {
  const safeBase = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  return path.join(uploadDir, '.cache', `${safeBase}__w${width || 'orig'}_q${quality}.${format}`);
};

export const readCachedVariant = async (
  cachePath: string
): Promise<{ buffer: Buffer; mtime: Date } | null> => {
  try {
    const [buffer, stat] = await Promise.all([
      fs.promises.readFile(cachePath),
      fs.promises.stat(cachePath),
    ]);
    return { buffer, mtime: stat.mtime };
  } catch {
    return null;
  }
};

export const buildImageVariant = async (
  sourceBuffer: Buffer,
  sourceMime: string,
  options: {
    width: number;
    quality: number;
    format: SupportedVariantFormat | null;
    cachePath?: string;
    allowDiskCache?: boolean;
  }
): Promise<{ buffer: Buffer; mimetype: string }> => {
  if (!OPTIMIZABLE_MIMES.has(sourceMime)) {
    return { buffer: sourceBuffer, mimetype: sourceMime };
  }

  const sharp = await getSharp();
  if (!sharp) {
    return { buffer: sourceBuffer, mimetype: sourceMime };
  }

  const targetFormat: SupportedVariantFormat =
    options.format ||
    (sourceMime === 'image/webp'
      ? 'webp'
      : sourceMime === 'image/png'
        ? 'png'
        : 'jpeg');

  try {
    let pipeline = sharp(sourceBuffer).rotate();
    if (options.width > 0) {
      pipeline = pipeline.resize(options.width, undefined, {
        fit: 'inside',
        withoutEnlargement: true,
      });
    }

    let outMime = sourceMime;
    if (targetFormat === 'webp') {
      pipeline = pipeline.webp({ quality: options.quality, effort: 4 });
      outMime = 'image/webp';
    } else if (targetFormat === 'avif') {
      pipeline = pipeline.avif({ quality: Math.max(40, options.quality - 12), effort: 3 });
      outMime = 'image/avif';
    } else if (targetFormat === 'jpeg') {
      pipeline = pipeline.jpeg({ quality: options.quality, mozjpeg: true, progressive: true });
      outMime = 'image/jpeg';
    } else {
      pipeline = pipeline.png({ compressionLevel: 9, palette: true, quality: options.quality });
      outMime = 'image/png';
    }

    const outBuffer: Buffer = await pipeline.toBuffer();

    // If resizing didn't happen and the converted buffer isn't smaller than source PNG/JPG/WebP, return original
    if (options.width === 0 && targetFormat === options.format && outBuffer.length >= sourceBuffer.length && targetFormat === sourceMime.replace('image/', '')) {
      return { buffer: sourceBuffer, mimetype: sourceMime };
    }

    if (options.allowDiskCache && options.cachePath) {
      const cacheDir = path.dirname(options.cachePath);
      fs.promises
        .mkdir(cacheDir, { recursive: true })
        .then(() => fs.promises.writeFile(options.cachePath!, outBuffer))
        .catch(() => {});
    }

    return { buffer: outBuffer, mimetype: outMime };
  } catch {
    return { buffer: sourceBuffer, mimetype: sourceMime };
  }
};

export const purgeCachedVariantsForFile = async (uploadDir: string, filename: string): Promise<void> => {
  try {
    const cacheDir = path.join(uploadDir, '.cache');
    const safePrefix = `${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}__`;
    const entries = await fs.promises.readdir(cacheDir).catch(() => [] as string[]);
    await Promise.all(
      entries
        .filter((name) => name.startsWith(safePrefix))
        .map((name) => fs.promises.unlink(path.join(cacheDir, name)).catch(() => undefined))
    );
  } catch {
    // Best-effort cleanup
  }
};
