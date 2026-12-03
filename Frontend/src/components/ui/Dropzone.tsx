import React, { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, X } from 'lucide-react';
import { uploadMediaBatch, resolveImageUrl } from '../../lib/media';
import { SafeImage } from '../common/SafeImage';

export interface DropzoneProps {
  label?: string;
  subtext?: string;
  accept?: string;
  multiple?: boolean;
  onFilesSelected: (fileUrls: string[]) => void;
  previewUrls?: string[];
  className?: string;
}

export const Dropzone: React.FC<DropzoneProps> = ({
  label = 'Add photos or videos',
  subtext = 'Drag and drop or click to upload',
  accept = 'image/*',
  multiple = true,
  onFilesSelected,
  previewUrls = [],
  className = '',
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [previews, setPreviews] = useState<string[]>(previewUrls);
  const previewsRef = useRef<string[]>(previewUrls);

  useEffect(() => {
    previewsRef.current = previewUrls;
    setPreviews(previewUrls);
  }, [previewUrls]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || isUploading) return;
    const list = Array.from(files);
    setIsUploading(true);
    setUploadProgress({ done: 0, total: list.length });
    try {
      await uploadMediaBatch(list, {
        concurrency: 3,
        onProgress: (done, total, url) => {
          setUploadProgress({ done, total });
          if (url) {
            const base = previewsRef.current;
            const updated = multiple ? (base.includes(url) ? base : [...base, url]) : [url];
            previewsRef.current = updated;
            setPreviews(updated);
            onFilesSelected(updated);
          }
        },
      });
    } finally {
      setUploadProgress({ done: 0, total: 0 });
      setIsUploading(false);
    }
  };

  const handleRemove = (index: number) => {
    const updated = previews.filter((_, i) => i !== index);
    setPreviews(updated);
    onFilesSelected(updated);
  };

  return (
    <div className={`w-full flex flex-col gap-3 ${className}`}>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          void handleFiles(e.dataTransfer.files);
        }}
        onClick={() => !isUploading && fileInputRef.current?.click()}
        className={`w-full flex flex-col items-center justify-center p-8 rounded-2xl border-2 border-dashed cursor-pointer transition-all duration-200 text-center select-none
          ${
            isDragOver
              ? 'border-primary bg-accent/20 scale-[0.99]'
              : 'border-border hover:border-primary/60 hover:bg-light-bg'
          }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          className="hidden"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="w-12 h-12 rounded-full bg-accent/30 text-primary flex items-center justify-center mb-3">
          {isUploading ? <Loader2 className="w-6 h-6 animate-spin" /> : <Camera className="w-6 h-6" />}
        </div>
        <p className="text-sm font-semibold text-text">
          {isUploading
            ? uploadProgress.total > 1
              ? `Uploading photos ${uploadProgress.done}/${uploadProgress.total} (${Math.round((uploadProgress.done / uploadProgress.total) * 100)}%)...`
              : 'Uploading photo...'
            : label}
        </p>
        {isUploading && uploadProgress.total > 0 && (
          <div className="w-40 h-1.5 bg-gray-200 rounded-full overflow-hidden mt-2">
            <div
              className="h-full bg-primary transition-all duration-200"
              style={{ width: `${Math.max(12, Math.round((uploadProgress.done / uploadProgress.total) * 100))}%` }}
            />
          </div>
        )}
        <p className="text-xs text-text-muted mt-1">{subtext}</p>
      </div>

      {/* Thumbnails preview */}
      {previews.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 mt-1">
          {previews.map((url, idx) => (
            <div
              key={`${resolveImageUrl(url)}-${idx}`}
              className="relative aspect-video sm:aspect-square rounded-xl overflow-hidden border border-border group bg-gray-50"
            >
              <SafeImage src={url} alt={`Preview ${idx + 1}`} className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemove(idx);
                }}
                className="absolute top-1.5 right-1.5 p-1 rounded-full bg-text/70 text-white hover:bg-text transition-colors"
                aria-label="Remove image"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
