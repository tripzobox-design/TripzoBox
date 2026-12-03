import React, { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { buildResponsiveImage } from '../../lib/media';

export interface SafeImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string | null;
  fallback?: React.ReactNode;
  containerClassName?: string;
  widthHint?: number;
  responsive?: boolean;
  fetchPriority?: 'high' | 'low' | 'auto';
}

export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  alt = '',
  className = '',
  containerClassName = '',
  fallback,
  onError,
  onLoad,
  loading = 'lazy',
  decoding = 'async',
  widthHint,
  sizes,
  responsive = true,
  fetchPriority,
  ...rest
}) => {
  const responsiveImg = responsive
    ? buildResponsiveImage(src, { widthHint, sizes })
    : { src: buildResponsiveImage(src, { widthHint: 1600 }).src };
  const resolvedSrc = responsiveImg.src;
  const [failed, setFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0 && resolvedSrc) {
      setFailed(true);
    }
  }, [resolvedSrc]);

  if (!resolvedSrc || failed) {
    if (fallback !== undefined) {
      return <>{fallback}</>;
    }
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-emerald-50 to-slate-100 text-emerald-700/60 ${containerClassName || className}`}
        role="img"
        aria-label={alt || 'Image unavailable'}
      >
        <ImageIcon className="w-6 h-6 shrink-0" />
      </div>
    );
  }

  const priorityProps = fetchPriority ? ({ fetchpriority: fetchPriority } as Record<string, string>) : {};

  return (
    <img
      ref={imgRef}
      src={resolvedSrc}
      srcSet={responsive ? responsiveImg.srcSet : undefined}
      sizes={responsive ? (sizes || responsiveImg.sizes) : undefined}
      alt={alt}
      loading={loading}
      decoding={decoding}
      className={className}
      onLoad={(e) => {
        if (e.currentTarget.naturalWidth === 0) {
          setFailed(true);
        }
        onLoad?.(e);
      }}
      onError={(e) => {
        setFailed(true);
        onError?.(e);
      }}
      {...priorityProps}
      {...rest}
    />
  );
};
