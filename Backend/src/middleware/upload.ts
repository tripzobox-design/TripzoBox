import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { Request } from 'express';
import { config } from '../config/env.js';
import { MediaAsset, IMediaAsset } from '../models/MediaAsset.js';
import { optimizeUploadedImage } from '../utils/imageOptimizer.js';

let uploadDirEnsured = false;
const ensureUploadDir = async (): Promise<void> => {
  if (uploadDirEnsured) return;
  await fs.promises.mkdir(config.uploadDir, { recursive: true });
  uploadDirEnsured = true;
};

const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'application/pdf': '.pdf',
};

const fileFilter = (req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
  const allowedMimes = Object.keys(MIME_EXT);

  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Invalid file format. Only JPG, PNG, WEBP, GIF, and PDF are supported.'));
  }
};

export const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: {
    fileSize: config.maxFileSizeMb * 1024 * 1024, // 10MB
  },
});

export const resolvePublicUploadUrl = (req: Request, filename: string): string => {
  const forwardedHost = (req.get('x-forwarded-host') || '').split(',')[0].trim();
  const rawHost = forwardedHost || (req.get('host') || '').trim() || `localhost:${config.port || 5000}`;
  const isLocal = rawHost.startsWith('localhost') || rawHost.startsWith('127.0.0.1');
  const forwardedProto = (req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  const protocol =
    config.nodeEnv === 'production' || forwardedProto === 'https'
      ? 'https'
      : req.protocol || (isLocal ? 'http' : 'https');

  return `${protocol}://${rawHost}/uploads/${filename}`;
};

export const saveUploadedFile = async (
  file: Express.Multer.File,
  options: { source?: IMediaAsset['source']; uploadedBy?: string } = {}
): Promise<IMediaAsset> => {
  const rawExt = path.extname(file.originalname || '').toLowerCase();
  const safeExt = rawExt && /^[a-z0-9.]+$/.test(rawExt) ? rawExt : MIME_EXT[file.mimetype] || '';
  const filename = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}${safeExt}`;

  const rawBuffer = file.buffer
    ? file.buffer
    : file.path
      ? await fs.promises.readFile(file.path)
      : Buffer.alloc(0);

  const source: IMediaAsset['source'] = options.source || 'upload';
  const buffer = await optimizeUploadedImage(rawBuffer, file.mimetype, { source });

  // Persist to MongoDB so uploads survive container restarts and redeployments
  const asset = await MediaAsset.create({
    filename,
    originalName: file.originalname || filename,
    mimetype: file.mimetype,
    size: buffer.length,
    data: buffer,
    source,
    uploadedBy: options.uploadedBy,
  });

  // Best-effort write to local disk cache (never cache private Travel Vault docs to shared uploadDir)
  if (asset.source !== 'vault') {
    try {
      await ensureUploadDir();
      await fs.promises.writeFile(path.join(config.uploadDir, filename), buffer);
    } catch {
      // Ephemeral disk write failure is safe because MongoDB holds the source of truth
    }
  }

  return asset;
};

