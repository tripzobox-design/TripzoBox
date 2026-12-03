export interface User {
  id: string;
  name: string;
  username: string;
  avatarUrl: string;
  coverUrl?: string;
  gender?: 'female' | 'male' | 'non-binary' | 'prefer-not-to-say';
  city: string;
  country?: string;
  languages: string[];
  bio: string;
  email?: string;
  phone?: string;
  birthDate?: string;
  travelStyle?: 'Solo' | 'Group' | 'Couple' | 'Family' | string;
  securityQuestion?: string;
  securityAnswer?: string;
  recoveryCodes?: string[];
  emailVerified?: boolean;
  emailVerifiedAt?: string;
  phoneVerified?: boolean;
  phoneVerifiedAt?: string;
  identityVerificationStatus?: 'NOT_STARTED' | 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED' | 'FAILED';
  identityVerifiedAt?: string;
  identityRejectionReason?: string;
  isGoogleConnected?: boolean;
  isAppleConnected?: boolean;
  hasPassword?: boolean;
  isDeleted?: boolean;
  deletedAt?: string;
  deletionReason?: string;
  emergencyContact?: {
    name?: string;
    phone?: string;
    email?: string;
    relationship?: string;
  };
  reputation?: {
    averageRating: number;
    reviewCount: number;
    communicationRating?: number;
    punctualityRating?: number;
    cooperationRating?: number;
    respectfulRating?: number;
    completedTripsCount?: number;
  };
  role?: 'user' | 'admin' | 'superadmin' | 'moderator' | 'support' | 'content_manager';
  isSuspended?: boolean;
  suspensionReason?: string;
  suspendedAt?: string;
  suspendedBy?: string;
  mustResetPassword?: boolean;
  lastLoginAt?: string;
  lastLoginIp?: string;
  internalNotes?: Array<{
    note: string;
    author: string;
    createdAt: string;
  }>;
  createdAt?: string;
  travelInterests: string[];
  budgetStyle: 'budget' | 'mid-range' | 'comfort';
  travelPace?: 'Relaxed' | 'Balanced' | 'Action-packed' | string;
  preferredGroupSize?: string;
  dreamDestination?: string;
  stats: {
    trips: number;
    stories: number;
    followers: number;
    following: number;
  };
}

export interface Trip {
  id: string;
  name: string;
  destination: string;
  startCity: string;
  startDate: string;
  endDate: string;
  durationDays: number;
  budgetPerPerson: number;
  tripType: 'solo' | 'group' | 'couple' | 'family' | 'women-only' | string;
  preferences: string[]; // Hiking, Nature, Food, Photography, Culture, Beaches
  description: string;
  highlights: string[];
  leader: User;
  members: User[];
  maxMembers: number;
  difficulty: 'easy' | 'medium' | 'hard';
  coverImageUrl: string;
  galleryImages?: string[];
  contactInformation?: { email?: string; phone?: string };
  inclusions?: string[];
  rules?: string[];
  languages?: string[];
  travelStyle?: string;
  status: 'open' | 'full' | 'closed' | 'draft';
  roomType?: 'public' | 'private';
  roomCode?: string;
  pendingJoinRequests?: { id: string; user: User; message?: string; requestedAt: string }[];
  compatibilityScore?: number;
  itinerary?: { day: number; title: string; desc: string; icon?: string }[];
  chatMessages?: { id: string; sender: User; text: string; time: string }[];
  reviews?: { id: string; author: User; rating: number; date: string; comment: string }[];
  rating?: number;
  reviewCount?: number;
  badge?: string;
  tags?: string[];
  spotsLeft?: number;
  organizerName?: string;
}

export interface JoinRequest {
  id: string;
  tripId: string;
  userId: string;
  status: 'pending' | 'accepted' | 'declined';
  requestedAt: string;
}

export interface DiaryEntry {
  id: string;
  userId: string;
  place: string;
  date: string;
  category: 'Nature' | 'Food' | 'Culture' | 'Beach' | 'Adventure' | 'City' | 'Wildlife' | 'Other';
  text: string;
  photos: string[];
  price?: number;
  rating?: number;
  tips?: string;
  isPublished: boolean;
  storyId?: string;
}

export interface StoryComment {
  id: string;
  author: {
    id: string;
    name: string;
    avatarUrl?: string;
    city?: string;
  };
  text: string;
  createdAt: string;
}

export interface Story {
  id: string;
  slug: string;
  title: string;
  destination: string;
  dates: string;
  summary: string;
  fullContent?: string[];
  coverImageUrl: string;
  galleryImages?: string[];
  author: User;
  entries?: DiaryEntry[];
  likes: number;
  likedBy?: string[];
  comments: number;
  commentsList?: StoryComment[];
  views: number;
  readTimeMins: number;
  visibility?: 'public' | 'private';
  badge?: string;
  days?: number;
  photosCount?: number;
  placesCount?: number;
  timeAgo?: string;
  rating?: number;
  reviewCount?: number;
  tripType?: 'Solo' | 'Group' | 'Family' | string;
  travelStyle?: string[];
  languages?: string[];
  tags?: string[];
  category?: string;
}

export interface Destination {
  id: string;
  slug: string;
  name: string;
  state: string;
  category: 'Mountains' | 'Beaches' | 'Cities' | 'Culture' | 'Nature' | 'Hidden Spots';
  imageUrl: string;
  galleryImages?: string[];
  shortDescription: string;
  longDescription?: string;
  bestTimeToVisit?: string;
  topAttractions?: string[];
  isHiddenSpot?: boolean;
  isPublic?: boolean;
  createdBy?: {
    id: string;
    name: string;
    avatarUrl?: string;
  };
  createdAt?: string;
  locationDetails?: string;
  rating?: number;
  reviewCount?: string | number;
  estimatedCostPerDay?: string;
  badge?: string;
  tags?: string[];
}

export interface VaultDocument {
  id: string;
  type: 'Passport' | 'Aadhaar' | 'DrivingLicense' | 'Insurance' | 'FlightTicket' | 'HotelBooking' | 'Other';
  name: string;
  validTill?: string;
  referenceNumber?: string;
  fileUrl?: string;
  fileKey?: string;
  fileName?: string;
  fileMime?: string;
  visibility: 'private' | 'trusted-contacts' | 'offline-available';
  uploadedAt: string;
  isVerified?: boolean;
  issuingCountry?: string;
  thumbnailUrl?: string;
  category?: string;
  details?: Record<string, string>;
}

export interface SharedAccessRecord {
  id: string;
  documentId: string;
  documentName: string;
  documentType: VaultDocument['type'];
  ownerName?: string;
  ownerAvatarUrl?: string;
  sharedWithUserId?: string;
  sharedWithUsername?: string;
  sharedWithName: string;
  sharedWithRole?: string;
  sharedWithAvatar?: string;
  permission: 'View' | 'View • Download';
  expires: string;
  expiresAt?: string;
  createdAt?: string;
  active: boolean;
}

export interface TripzoBoxVaultContact {
  id: string;
  name: string;
  username: string;
  avatarUrl: string;
  city: string;
  emailVerified: boolean;
  identityVerified: boolean;
  isCoTraveler: boolean;
  role: string;
  maskedEmail?: string;
}

export interface SharedWithMeItem {
  shareId: string;
  permission: 'View' | 'View • Download';
  expires: string;
  expiresAt?: string | null;
  sharedAt?: string;
  owner: {
    id: string;
    name: string;
    username?: string;
    avatarUrl?: string;
  };
  document: VaultDocument;
}

export interface EmergencyContact {
  id: string;
  name: string;
  relation: string;
  phone: string;
  isPrimary: boolean;
}

export interface NotificationItem {
  id: string;
  type: 'trip_invite' | 'join_request' | 'trip_update' | 'story_like' | 'system';
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  link?: string;
}

export interface ChatMessage {
  id: string;
  tripId: string;
  sender: User;
  text: string;
  timestamp: string;
}

// ============================================================================
// TRUST & SAFETY SYSTEM TYPES
// ============================================================================

export type IdentityStatus = 'NOT_STARTED' | 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED' | 'FAILED';

export interface TravellerReviewItem {
  id: string;
  tripId: string;
  tripName: string;
  reviewerId: string;
  reviewerName: string;
  reviewerAvatar: string;
  revieweeId: string;
  revieweeName: string;
  ratings: {
    overall: number;
    communication: number;
    punctuality: number;
    cooperation: number;
    respectfulBehaviour: number;
  };
  comment: string;
  createdAt: string;
}

export type ReportCategory =
  | 'harassment'
  | 'inappropriate_behaviour'
  | 'suspicious_account'
  | 'scam_fraud'
  | 'fake_identity'
  | 'threatening_behaviour'
  | 'inappropriate_messages'
  | 'safety_concern'
  | 'other';

export type ReportStatus = 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED' | 'DISMISSED';

export interface UserReportItem {
  id: string;
  reporterId: string;
  reporterName: string;
  targetType: 'user' | 'trip' | 'message';
  targetId: string;
  targetName?: string;
  category: ReportCategory;
  description: string;
  evidenceUrl?: string;
  status: ReportStatus;
  moderatorNotes?: string;
  resolvedAt?: string;
  createdAt: string;
}

export interface BlockedUserItem {
  id: string;
  blockerId: string;
  blockedUserId: string;
  blockedUserName: string;
  reason?: string;
  createdAt: string;
}

export interface ModerationAuditLog {
  id: string;
  adminId: string;
  adminName: string;
  reportId?: string;
  targetUserId?: string;
  targetType?: string;
  targetId?: string;
  action: string;
  reason: string;
  notes?: string;
  createdAt: string;
}

export interface ChatThread {
  id: string;
  tripId: string;
  tripName: string;
  coverImage: string;
  lastMessage: string;
  time: string;
  unreadCount: number;
  membersCount: number;
  messages: { id: string; senderName: string; avatarUrl: string; isCurrentUser: boolean; text: string; time: string }[];
}

export interface TrustedContact {
  id: string;
  name: string;
  relation: string;
  canViewVault: boolean;
  canTrackTripLocation: boolean;
  avatarUrl: string;
  isTripMember?: boolean;
}

