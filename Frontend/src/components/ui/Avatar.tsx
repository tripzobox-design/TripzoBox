import React from 'react';
import { User } from '../../types';
import { buildResponsiveImage } from '../../lib/media';

export interface AvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  className?: string;
}

const AVATAR_PX: Record<NonNullable<AvatarProps['size']>, number> = {
  xs: 24,
  sm: 32,
  md: 40,
  lg: 48,
  xl: 64,
  '2xl': 96,
};

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  className = '',
}) => {
  const px = AVATAR_PX[size] || 40;
  const resolvedSrc = buildResponsiveImage(src, { widthHint: px <= 48 ? 120 : 240 }).src;
  const [imgError, setImgError] = React.useState(false);

  React.useEffect(() => {
    setImgError(false);
  }, [resolvedSrc]);

  const sizeMap = {
    xs: 'w-6 h-6 text-[10px]',
    sm: 'w-8 h-8 text-xs',
    md: 'w-10 h-10 text-sm',
    lg: 'w-12 h-12 text-base',
    xl: 'w-16 h-16 text-lg',
    '2xl': 'w-24 h-24 text-2xl',
  };

  const getFirstLetter = (str: string) => {
    if (!str || !str.trim()) return 'T';
    return str.trim().charAt(0).toUpperCase();
  };

  const hasPhoto = Boolean(resolvedSrc && !imgError);

  return (
    <div
      className={`relative inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 border-2 border-white shadow-sm select-none ${
        hasPhoto
          ? 'bg-gray-100 text-gray-700'
          : 'bg-gradient-to-tr from-[#0D5A46] to-emerald-600 text-white font-bold'
      } ${sizeMap[size]} ${className}`}
    >
      {hasPhoto ? (
        <img
          src={resolvedSrc}
          alt={name}
          width={px}
          height={px}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover"
          onError={() => setImgError(true)}
        />
      ) : (
        <span>{getFirstLetter(name)}</span>
      )}
    </div>
  );
};

export interface AvatarGroupProps {
  users?: User[];
  max?: number;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

export const AvatarGroup: React.FC<AvatarGroupProps> = ({
  users = [],
  max = 4,
  size = 'sm',
  className = '',
}) => {
  const safeUsers = Array.isArray(users) ? users.filter(Boolean) : [];
  const visible = safeUsers.slice(0, max);
  const remaining = Math.max(0, safeUsers.length - max);

  return (
    <div className={`flex items-center -space-x-2 overflow-hidden ${className}`}>
      {visible.map((u, idx) => (
        <Avatar key={u?.id || idx} src={u?.avatarUrl} name={u?.name || 'Traveler'} size={size} />
      ))}
      {remaining > 0 && (
        <div
          className={`relative inline-flex items-center justify-center rounded-full bg-light-bg text-text font-medium border-2 border-white text-xs ${
            size === 'sm' ? 'w-8 h-8' : size === 'xs' ? 'w-6 h-6 text-[10px]' : 'w-10 h-10'
          }`}
        >
          +{remaining}
        </div>
      )}
    </div>
  );
};
