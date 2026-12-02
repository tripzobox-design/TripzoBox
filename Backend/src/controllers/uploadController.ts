import { Response, NextFunction } from 'express';
import { sendSuccess, sendError } from '../utils/response.js';
import { AuthRequest } from '../middleware/auth.js';
import { resolvePublicUploadUrl, saveUploadedFile } from '../middleware/upload.js';
import { IMediaAsset } from '../models/MediaAsset.js';

export const uploadFile = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.file) {
      sendError(res, 'No file uploaded', 400);
      return;
    }

    const scopeParam = typeof req.query.scope === 'string' ? req.query.scope : '';
    const scopeHeader = typeof req.headers['x-upload-scope'] === 'string' ? req.headers['x-upload-scope'] : '';
    let source: IMediaAsset['source'] = 'upload';
    if (req.originalUrl.includes('/admin/media')) {
      source = 'media';
    } else if (scopeParam === 'vault' || scopeHeader === 'vault') {
      source = 'vault';
    }

    const asset = await saveUploadedFile(req.file, {
      source,
      uploadedBy: req.user?.id,
    });
    const fileUrl = resolvePublicUploadUrl(req, asset.filename);

    sendSuccess(
      res,
      {
        url: fileUrl,
        filename: asset.filename,
        originalName: asset.originalName,
        mimetype: asset.mimetype,
        size: asset.size,
      },
      'File uploaded successfully',
      201
    );
  } catch (error) {
    next(error);
  }
};

