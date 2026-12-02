import mongoose, { Schema, Document, Model } from 'mongoose';

export interface IMediaAsset extends Document {
  filename: string;
  originalName: string;
  mimetype: string;
  size: number;
  data: Buffer;
  source: 'upload' | 'media' | 'vault';
  uploadedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const MediaAssetSchema = new Schema<IMediaAsset>(
  {
    filename: { type: String, required: true, unique: true, index: true },
    originalName: { type: String, required: true },
    mimetype: { type: String, required: true },
    size: { type: Number, required: true },
    data: { type: Buffer, required: true },
    source: {
      type: String,
      enum: ['upload', 'media', 'vault'],
      default: 'upload',
      index: true,
    },
    uploadedBy: { type: String, index: true },
  },
  {
    timestamps: true,
  }
);

export const MediaAsset: Model<IMediaAsset> = mongoose.model<IMediaAsset>(
  'MediaAsset',
  MediaAssetSchema
);
