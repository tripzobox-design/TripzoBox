import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Request, Response } from 'express';
import { config } from '../config/env.js';
import { MediaAsset, IMediaAsset } from '../models/MediaAsset.js';
import { resolvePublicUploadUrl } from '../middleware/upload.js';
import {
  buildImageVariant,
  getVariantCachePath,
  optimizeUploadedImage,
  parseVariantQuery,
  readCachedVariant,
} from './imageOptimizer.js';

const DATA_URI_IMAGE_RE = /^data:(image\/(?:jpeg|jpg|png|webp|gif|avif));base64,([A-Za-z0-9+/=\s]+)$/i;

const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
};

export interface ParsedDataUri {
  mimetype: string;
  buffer: Buffer;
}

export const parseImageDataUri = (value: unknown): ParsedDataUri | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed.toLowerCase().startsWith('data:image/')) return null;

  const match = trimmed.match(DATA_URI_IMAGE_RE);
  if (!match) return null;

  const rawMime = match[1].toLowerCase();
  const mimetype = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const cleanB64 = match[2].replace(/\s+/g, '');
  if (!cleanB64) return null;

  try {
    const buffer = Buffer.from(cleanB64, 'base64');
    if (!buffer.length) return null;
    return { mimetype, buffer };
  } catch {
    return null;
  }
};

/**
 * MongoDB aggregation expression that replaces large inline `data:...` Base64 fields
 * inside MongoDB server memory before BSON leaves Atlas over the network.
 */
export const mongoInlineProjectExpr = (fieldExpr: any, fallbackUrlExpr: any) => ({
  $cond: [
    {
      $eq: [
        { $substrCP: [{ $toLower: { $ifNull: [fieldExpr, ''] } }, 0, 5] },
        'data:',
      ],
    },
    fallbackUrlExpr,
    fieldExpr,
  ],
});

/**
 * Converts an incoming `data:image/...` payload into a compressed MediaAsset file URL
 * so new documents never store megabytes of inline Base64 inside MongoDB collections.
 */
export const persistDataUriToMediaAsset = async (
  rawValue: string,
  options: { req: Request; source?: IMediaAsset['source']; uploadedBy?: string }
): Promise<string> => {
  const parsed = parseImageDataUri(rawValue);
  if (!parsed) return rawValue;

  const ext = MIME_EXT[parsed.mimetype] || '.jpg';
  const filename = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}${ext}`;
  const source: IMediaAsset['source'] = options.source || 'upload';
  const buffer = await optimizeUploadedImage(parsed.buffer, parsed.mimetype, { source });

  await MediaAsset.create({
    filename,
    originalName: filename,
    mimetype: parsed.mimetype,
    size: buffer.length,
    data: buffer,
    source,
    uploadedBy: options.uploadedBy,
  });

  if (source !== 'vault') {
    try {
      await fs.promises.mkdir(config.uploadDir, { recursive: true });
      await fs.promises.writeFile(path.join(config.uploadDir, filename), buffer);
    } catch {
      // Ephemeral disk failure is non-fatal
    }
  }

  return resolvePublicUploadUrl(options.req, filename);
};

/**
 * Serves legacy inline `data:image/...` strings as compressed, ETag-cached WebP/JPEG variants.
 */
export const serveInlineDataUriImage = async (
  req: Request,
  res: Response,
  cacheKeyPrefix: string,
  rawValue: unknown,
  defaultWidth = 800
): Promise<boolean> => {
  const parsed = parseImageDataUri(rawValue);
  if (!parsed) return false;

  const { width: queryW, quality, format } = parseVariantQuery(
    req.query,
    String(req.headers.accept || '')
  );
  const width = queryW > 0 ? queryW : defaultWidth;
  const targetFmt =
    format ||
    (parsed.mimetype === 'image/png'
      ? 'png'
      : parsed.mimetype === 'image/jpeg'
        ? 'jpeg'
        : 'webp');

  const sourceHash = crypto
    .createHash('sha1')
    .update(parsed.buffer)
    .digest('hex')
    .slice(0, 12);
  const cacheBaseKey = `inline_${cacheKeyPrefix}_${sourceHash}`;
  const cachePath = getVariantCachePath(config.uploadDir, cacheBaseKey, width, quality, targetFmt);

  const cached = await readCachedVariant(cachePath);
  const etag = `W/"tbi-${cacheBaseKey}-${width}-${quality}-${targetFmt}"`;

  if (req.headers['if-none-match'] === etag) {
    res.status(304).end();
    return true;
  }

  const variant = cached
    ? { buffer: cached.buffer, mimetype: `image/${targetFmt}` }
    : await buildImageVariant(parsed.buffer, parsed.mimetype, {
        width,
        quality,
        format: targetFmt,
        cachePath,
        allowDiskCache: true,
      });

  if (String(req.query.fmt || '').toLowerCase() === 'auto') {
    res.setHeader('Vary', 'Accept');
  }
  res.setHeader('Content-Type', variant.mimetype);
  res.setHeader('Content-Length', String(variant.buffer.length));
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(200).send(variant.buffer);
  return true;
};
