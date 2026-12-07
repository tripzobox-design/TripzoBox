import mongoose, { Schema, Document, Model } from 'mongoose';

export interface IUserFollow extends Document {
  followerId: string;
  followingId: string;
  createdAt: Date;
  updatedAt: Date;
}

const UserFollowSchema = new Schema<IUserFollow>(
  {
    followerId: { type: String, required: true, index: true },
    followingId: { type: String, required: true, index: true },
  },
  {
    timestamps: true,
  }
);

// Strictly prevent duplicate follow relationships between the same pair of users
UserFollowSchema.index({ followerId: 1, followingId: 1 }, { unique: true });

export const UserFollow: Model<IUserFollow> = mongoose.model<IUserFollow>(
  'UserFollow',
  UserFollowSchema
);
