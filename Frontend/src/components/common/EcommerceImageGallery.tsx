import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, X, Image as ImageIcon } from 'lucide-react';
import { buildResponsiveImage, resolveImageUrl } from '../../lib/media';

interface EcommerceImageGalleryProps {
  images: string[];
  title?: string;
  aspectRatio?: string;
  className?: string;
}

export const EcommerceImageGallery: React.FC<EcommerceImageGalleryProps> = ({
  images: rawImages,
  title = 'Gallery Image',
  className = '',
}) => {
  // Resolve, deduplicate, and filter valid image URLs
  const images = Array.from(
    new Set(rawImages.map((img) => resolveImageUrl(img)).filter(Boolean))
  );
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [isLightboxOpen, setIsLightboxOpen] = useState<boolean>(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [touchStartY, setTouchStartY] = useState<number | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);

  const activeIndex = Math.min(Math.max(0, selectedIndex), Math.max(0, images.length - 1));

  const markImageFailed = useCallback((url: string) => {
    setFailedImages((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  }, []);

  const handlePrev = useCallback(() => {
    if (images.length <= 1) return;
    setSelectedIndex((prev) => (prev - 1 + images.length) % images.length);
  }, [images.length]);

  const handleNext = useCallback(() => {
    if (images.length <= 1) return;
    setSelectedIndex((prev) => (prev + 1) % images.length);
  }, [images.length]);

  const scrollStrip = (direction: 'left' | 'right') => {
    if (!stripRef.current) return;
    const offset = direction === 'left' ? -220 : 220;
    stripRef.current.scrollBy({ left: offset, behavior: 'smooth' });
  };

  // Touch Swipe Handlers inside Fullscreen Lightbox
  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStartX(e.touches[0].clientX);
    setTouchStartY(e.touches[0].clientY);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX === null || touchStartY === null) return;
    const deltaX = touchStartX - e.changedTouches[0].clientX;
    const deltaY = touchStartY - e.changedTouches[0].clientY;

    if (Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY) * 1.5) {
      if (deltaX > 0) {
        handleNext();
      } else {
        handlePrev();
      }
    }
    setTouchStartX(null);
    setTouchStartY(null);
  };

  // Keyboard navigation when Lightbox is active
  useEffect(() => {
    if (!isLightboxOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsLightboxOpen(false);
      if (e.key === 'ArrowLeft') handlePrev();
      if (e.key === 'ArrowRight') handleNext();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isLightboxOpen, handlePrev, handleNext]);

  if (images.length === 0) {
    return (
      <div className={`rounded-2xl border border-dashed border-gray-300 p-6 text-center bg-gray-50 text-gray-400 ${className}`}>
        <ImageIcon className="w-8 h-8 mx-auto mb-1.5 text-gray-300" />
        <p className="text-xs font-medium">No images available for this trip yet.</p>
      </div>
    );
  }

  const activeImage = images[activeIndex];
  const isLightboxImageFailed = Boolean(failedImages[activeImage]);

  return (
    <div className={`w-full min-w-0 select-none ${className}`}>
      {/* Compact Sideways-Scrollable Photo Strip */}
      <div className="relative group/gallery">
        {images.length > 2 && (
          <button
            type="button"
            onClick={() => scrollStrip('left')}
            className="hidden sm:flex absolute left-1.5 top-1/2 -translate-y-1/2 z-10 w-7 h-7 rounded-full bg-white/95 hover:bg-white text-slate-700 shadow-card border border-gray-200 items-center justify-center opacity-0 group-hover/gallery:opacity-100 transition-opacity cursor-pointer"
            aria-label="Scroll photos left"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}

        <div
          ref={stripRef}
          data-testid="trip-images-scroll-strip"
          className="flex items-center gap-2.5 sm:gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth touch-pan-x pb-1.5 no-scrollbar"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {images.map((img, idx) => {
            const hasFailed = Boolean(failedImages[img]);
            return (
              <button
                key={`${img}-${idx}`}
                type="button"
                onClick={() => {
                  setSelectedIndex(idx);
                  setIsLightboxOpen(true);
                }}
                className="group relative shrink-0 snap-start w-36 h-24 sm:w-44 sm:h-28 rounded-xl sm:rounded-2xl overflow-hidden bg-slate-100 border border-gray-200/90 hover:border-primary/60 shadow-2xs hover:shadow-sm transition-all cursor-pointer text-left"
                aria-label={`View ${title} photo ${idx + 1} of ${images.length}`}
              >
                {hasFailed ? (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-gradient-to-br from-emerald-50 to-slate-100 text-slate-400 px-2 text-center">
                    <ImageIcon className="w-5 h-5 text-emerald-600/60" />
                    <span className="text-[10px] font-medium text-slate-500 leading-tight">
                      Image unavailable
                    </span>
                  </div>
                ) : (
                  <img
                    src={buildResponsiveImage(img, { widthHint: 240 }).src}
                    alt={`${title} — Photo ${idx + 1}`}
                    onError={() => markImageFailed(img)}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    loading="lazy"
                    decoding="async"
                    width={176}
                    height={112}
                  />
                )}

                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/55 backdrop-blur-xs text-white text-[10px] font-semibold leading-none">
                  {idx + 1}/{images.length}
                </span>

                <span className="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-full bg-black/50 text-white flex items-center justify-center opacity-85 group-hover:opacity-100 transition-opacity">
                  <Maximize2 className="w-3 h-3" />
                </span>
              </button>
            );
          })}
        </div>

        {images.length > 2 && (
          <button
            type="button"
            onClick={() => scrollStrip('right')}
            className="hidden sm:flex absolute right-1.5 top-1/2 -translate-y-1/2 z-10 w-7 h-7 rounded-full bg-white/95 hover:bg-white text-slate-700 shadow-card border border-gray-200 items-center justify-center opacity-0 group-hover/gallery:opacity-100 transition-opacity cursor-pointer"
            aria-label="Scroll photos right"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Fullscreen Lightbox Modal (tap/click any small image to inspect full size) */}
      {isLightboxOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex flex-col justify-between p-3 sm:p-6 animate-in fade-in duration-200 select-none"
          onClick={() => setIsLightboxOpen(false)}
        >
          <div
            className="w-full max-w-6xl mx-auto flex items-center justify-between text-white py-2 px-1 z-30"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <span className="text-xs sm:text-sm font-semibold text-emerald-400 bg-emerald-950/80 border border-emerald-500/30 px-3 py-1 rounded-full">
                {activeIndex + 1} of {images.length}
              </span>
              <span className="text-xs sm:text-sm font-medium text-gray-300 hidden sm:inline truncate max-w-md">
                {title}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setIsLightboxOpen(false)}
              className="p-2 sm:p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
              aria-label="Close fullscreen"
            >
              <X className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>
          </div>

          <div
            className="relative flex-1 flex items-center justify-center p-2 sm:p-4 min-h-0"
            onClick={(e) => e.stopPropagation()}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            {isLightboxImageFailed ? (
              <div className="flex flex-col items-center justify-center gap-2 text-gray-400 p-8 rounded-2xl bg-white/5 border border-white/10">
                <ImageIcon className="w-10 h-10 text-emerald-400/60" />
                <p className="text-xs sm:text-sm">Image unavailable</p>
              </div>
            ) : (
              <img
                key={`lightbox-${activeImage}`}
                src={activeImage}
                alt={`${title} — full size`}
                onError={() => markImageFailed(activeImage)}
                className="max-h-[75vh] max-w-full object-contain rounded-2xl shadow-2xl transition-all duration-300"
              />
            )}

            {images.length > 1 && (
              <button
                type="button"
                onClick={handlePrev}
                className="absolute left-2 sm:left-6 top-1/2 -translate-y-1/2 p-2.5 sm:p-3.5 rounded-full bg-white/15 hover:bg-white/30 text-white backdrop-blur-md transition-all cursor-pointer"
                aria-label="Previous image"
              >
                <ChevronLeft className="w-6 h-6 sm:w-8 sm:h-8" />
              </button>
            )}

            {images.length > 1 && (
              <button
                type="button"
                onClick={handleNext}
                className="absolute right-2 sm:right-6 top-1/2 -translate-y-1/2 p-2.5 sm:p-3.5 rounded-full bg-white/15 hover:bg-white/30 text-white backdrop-blur-md transition-all cursor-pointer"
                aria-label="Next image"
              >
                <ChevronRight className="w-6 h-6 sm:w-8 sm:h-8" />
              </button>
            )}
          </div>

          {images.length > 1 && (
            <div
              className="w-full max-w-4xl mx-auto flex items-center justify-center gap-2 overflow-x-auto py-2 px-4 no-scrollbar z-30"
              onClick={(e) => e.stopPropagation()}
            >
              {images.map((img, idx) => {
                const isSelected = idx === activeIndex;
                return (
                  <button
                    key={`lb-thumb-${idx}`}
                    type="button"
                    onClick={() => setSelectedIndex(idx)}
                    className={`relative shrink-0 w-12 h-12 sm:w-16 sm:h-16 rounded-xl overflow-hidden transition-all duration-150 cursor-pointer ${
                      isSelected
                        ? 'border-2 border-emerald-400 ring-2 ring-emerald-400/40 scale-105'
                        : 'border border-white/20 opacity-50 hover:opacity-100'
                    }`}
                  >
                    {failedImages[img] ? (
                      <div className="w-full h-full flex items-center justify-center bg-white/10 text-white/50">
                        <ImageIcon className="w-4 h-4" />
                      </div>
                    ) : (
                      <img
                        src={buildResponsiveImage(img, { widthHint: 120 }).src}
                        alt={`Thumbnail ${idx + 1}`}
                        onError={() => markImageFailed(img)}
                        loading="lazy"
                        decoding="async"
                        width={64}
                        height={64}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

