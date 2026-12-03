import mongoose, { Schema, Document, Model } from 'mongoose';
import bcrypt from 'bcryptjs';

export interface IUser extends Document {
  id: string;
  name: string;
  username: string;
  email?: string;
  phone?: string;
  password?: string;
  avatarUrl: string;
  coverUrl?: string;
  gender?: 'female' | 'male' | 'non-binary' | 'prefer-not-to-say';
  city: string;
  country?: string;
  languages: string[];
  bio: string;
  birthDate?: string;
  travelStyle?: string;
  emergencyContact?: {
    name?: string;
    phone?: string;
    email?: string;
    relationship?: string;
  };
  securityQuestion?: string;
  securityAnswer?: string;
  recoveryCodes?: Array<string | { codeHash: string; used?: boolean; usedAt?: Date }>;
  emailVerified: boolean;
  phoneVerified: boolean;
  phoneVerifiedAt?: Date;
  emailVerifiedAt?: Date;
  // Trust & Safety Identity Verification
  identityVerificationStatus: 'NOT_STARTED' | 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED' | 'FAILED';
  identityVerifiedAt?: Date;
  identityProviderRef?: string;
  identityRejectionReason?: string;
  // OAuth Connections
  googleId?: string;
  isGoogleConnected: boolean;
  isAppleConnected?: boolean;
  hasPassword?: boolean;
  // Traveller Reputation (Calculated on backend from completed trip reviews)
  reputation: {
    averageRating: number;
    reviewCount: number;
    friendlinessRating: number;
    communicationRating: number;
    punctualityRating: number;
    cooperationRating: number;
    responsibilityRating: number;
    respectfulRating: number;
    completedTripsCount: number;
    ratingDistribution?: {
      1: number;
      2: number;
      3: number;
      4: number;
      5: number;
    };
    topTags?: string[];
  };
  // Account Status & Moderation
  isSuspended: boolean;
  suspensionReason?: string;
  suspendedAt?: Date;
  suspendedBy?: string;
  isDeleted: boolean;
  deletedAt?: Date;
  deletionReason?: string;
  deletionInProgress?: boolean;
  recentReauthAt?: Date;
  mustResetPassword?: boolean;
  tokenVersion?: number;
  lastLoginAt?: Date;
  lastLoginIp?: string;
  internalNotes?: Array<{
    note: string;
    author: string;
    createdAt: Date;
  }>;
  travelInterests: string[];
  budgetStyle: 'budget' | 'mid-range' | 'comfort';
  travelPace?: string;
  preferredGroupSize?: string;
  dreamDestination?: string;
  stats: {
    trips: number;
    stories: number;
    followers: number;
    following: number;
  };
  role: 'user' | 'admin' | 'superadmin' | 'moderator' | 'support' | 'content_manager';
  createdAt: Date;
  updatedAt: Date;
  comparePassword(candidatePassword: string): Promise<boolean>;
  toSafeUser(): Record<string, any>;
}

const UserSchema = new Schema<IUser>(
  {
    id: { type: String, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    username: { type: String, unique: true, index: true, lowercase: true, trim: true },
    email: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    phone: { type: String, sparse: true, trim: true, index: true },
    password: { type: String, select: false },
    hasPassword: { type: Boolean, default: false },
    avatarUrl: {
      type: String,
      default: '',
    },
    coverUrl: {
      type: String,
      default:
        'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1600&q=80',
    },
    gender: {
      type: String,
      enum: ['female', 'male', 'non-binary', 'prefer-not-to-say'],
      default: 'prefer-not-to-say',
    },
    city: { type: String, default: '' },
    country: { type: String, default: '' },
    languages: { type: [String], default: ['English', 'Hindi'] },
    bio: { type: String, default: 'Travel enthusiast exploring mountains and misty hills.' },
    birthDate: { type: String },
    travelStyle: { type: String, default: 'Solo' },
    securityQuestion: { type: String },
    securityAnswer: { type: String, select: false },
    recoveryCodes: {
      type: [Schema.Types.Mixed],
      select: false,
    },
    emailVerified: { type: Boolean, default: false },
    emailVerifiedAt: { type: Date },
    phoneVerified: { type: Boolean, default: false },
    phoneVerifiedAt: { type: Date },
    // Trust & Safety Verification
    identityVerificationStatus: {
      type: String,
      enum: ['NOT_STARTED', 'PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED', 'FAILED'],
      default: 'NOT_STARTED',
      index: true,
    },
    identityVerifiedAt: { type: Date },
    identityProviderRef: { type: String },
    identityRejectionReason: { type: String },
    // OAuth Connections
    googleId: { type: String, index: true, sparse: true },
    isGoogleConnected: { type: Boolean, default: false },
    isAppleConnected: { type: Boolean, default: false },
    // Traveller Reputation
    reputation: {
      averageRating: { type: Number, default: 0, min: 0, max: 5 },
      reviewCount: { type: Number, default: 0, min: 0 },
      friendlinessRating: { type: Number, default: 0 },
      communicationRating: { type: Number, default: 0 },
      punctualityRating: { type: Number, default: 0 },
      cooperationRating: { type: Number, default: 0 },
      responsibilityRating: { type: Number, default: 0 },
      respectfulRating: { type: Number, default: 0 },
      completedTripsCount: { type: Number, default: 0 },
      ratingDistribution: {
        1: { type: Number, default: 0 },
        2: { type: Number, default: 0 },
        3: { type: Number, default: 0 },
        4: { type: Number, default: 0 },
        5: { type: Number, default: 0 },
      },
      topTags: { type: [String], default: [] },
    },
    // Account Status & Moderation
    isSuspended: { type: Boolean, default: false, index: true },
    suspensionReason: { type: String },
    suspendedAt: { type: Date },
    suspendedBy: { type: String },
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date },
    deletionReason: { type: String },
    deletionInProgress: { type: Boolean, default: false },
    recentReauthAt: { type: Date },
    mustResetPassword: { type: Boolean, default: false },
    tokenVersion: { type: Number, default: 0 },
    lastLoginAt: { type: Date },
    lastLoginIp: { type: String },
    internalNotes: [
      {
        note: { type: String, required: true },
        author: { type: String, required: true },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    travelInterests: { type: [String], default: ['Hiking', 'Nature', 'Photography', 'Food'] },
    budgetStyle: {
      type: String,
      enum: ['budget', 'mid-range', 'comfort'],
      default: 'comfort',
    },
    travelPace: { type: String, default: 'Balanced' },
    preferredGroupSize: { type: String, default: '4-8 travellers' },
    dreamDestination: { type: String, default: 'Ladakh' },
    emergencyContact: {
      name: { type: String, trim: true, default: '' },
      phone: { type: String, trim: true, default: '' },
      email: { type: String, lowercase: true, trim: true, default: '' },
      relationship: { type: String, trim: true, default: '' },
    },
    stats: {
      trips: { type: Number, default: 0 },
      stories: { type: Number, default: 0 },
      followers: { type: Number, default: 0 },
      following: { type: Number, default: 0 },
    },
    role: {
      type: String,
      enum: ['user', 'admin', 'superadmin', 'moderator', 'support', 'content_manager'],
      default: 'user',
    },
  },
  {
    timestamps: true,
  }
);

// Hash password before saving
UserSchema.pre('save', async function (next) {
  if (this.isModified('id') && !this.id) {
    this.id = `user_${Date.now()}`;
  }
  if (!this.id) {
    this.id = `user_${Date.now()}`;
  }
  if (!this.username) {
    this.username = `user_${Math.random().toString(36).substring(2, 9)}`;
  }
  if (this.password) {
    this.hasPassword = true;
  }
  if (!this.isModified('password') || !this.password) {
    return next();
  }
  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    this.hasPassword = true;
    next();
  } catch (err: any) {
    next(err);
  }
});

// Method to verify password
UserSchema.methods.comparePassword = async function (candidatePassword: string): Promise<boolean> {
  if (!this.password) return false;
  return bcrypt.compare(candidatePassword, this.password);
};

// Method to return safe user object (stripping password, security answers)
UserSchema.methods.toSafeUser = function (): Record<string, any> {
  const userObj = this.toObject();
  delete userObj.password;
  delete userObj.securityAnswer;
  delete userObj.recoveryCodes;
  delete userObj.__v;
  delete userObj._id;
  userObj.hasPassword = typeof this.hasPassword === 'boolean' ? this.hasPassword : Boolean(this.password);
  return userObj;
};

UserSchema.index({ role: 1, isDeleted: 1, isSuspended: 1, createdAt: -1 });
UserSchema.index({ createdAt: -1 });

export const User: Model<IUser> = mongoose.model<IUser>('User', UserSchema);
