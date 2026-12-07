import { confirmAction } from '../../lib/confirmAction';
import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Download, FileText, Globe, Loader2, Upload, WifiOff } from 'lucide-react';
import { VaultDocument } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useVault } from '../../context/VaultContext';
import { resolveImageUrl } from '../../lib/media';
import {
  buildVaultDownloadFilename,
  inferVaultMimeType,
  loadVaultFile,
  triggerBlobDownload,
  validateVaultFile,
} from '../../lib/vaultFiles';
import { formatVaultDateDisplay } from '../../lib/vaultDates';
import { SafeImage } from '../common/SafeImage';
import { Button } from '../ui/Button';

const PdfCanvasViewer = React.lazy(() =>
  import('./PdfCanvasViewer').then((mod) => ({ default: mod.PdfCanvasViewer }))
);

const resolveOnlineFileUrl = (rawUrl?: string): string | null => {
  const resolved = resolveImageUrl(rawUrl);
  return resolved || null;
};

export interface VaultFileViewerProps {
  document: VaultDocument;
  readOnly?: boolean;
  allowDownload?: boolean;
}

export const VaultFileViewer: React.FC<VaultFileViewerProps> = ({
  document,
  readOnly = false,
  allowDownload = true,
}) => {
  const { user } = useAuth();
  const { attachDocumentFile } = useVault();
  const input = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<{
    url: string;
    type: string;
    name: string;
    mode: 'offline' | 'online';
    blob?: Blob;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setSource(null);
    setMessage('');
    setBusy(true);

    (async () => {
      try {
        // 1. Check local offline IndexedDB original if owned by current user
        if (!readOnly && document.fileKey?.startsWith(`${user.id}:`)) {
          const stored = await loadVaultFile(document.fileKey).catch(() => undefined);
          if (stored && active) {
            objectUrl = URL.createObjectURL(stored.blob);
            const resolvedMime =
              stored.type ||
              inferVaultMimeType(document, stored.name || document.fileName || document.name);
            setSource({
              url: objectUrl,
              type: resolvedMime,
              name: buildVaultDownloadFilename(
                { ...document, fileName: stored.name || document.fileName },
                resolvedMime
              ),
              mode: 'offline',
              blob: stored.blob,
            });
            return;
          }
        }

        // 2. Fallback / Online viewing: check remote backend fileUrl (or fallback thumbnailUrl)
        const remoteUrl =
          resolveOnlineFileUrl(document.fileUrl) || resolveOnlineFileUrl(document.thumbnailUrl);
        if (remoteUrl && active) {
          if (remoteUrl.startsWith('data:') || remoteUrl.startsWith('blob:')) {
            const blob = await (await fetch(remoteUrl)).blob();
            objectUrl = URL.createObjectURL(blob);
            const resolvedMime =
              blob.type && blob.type !== 'application/octet-stream'
                ? blob.type
                : inferVaultMimeType(document, remoteUrl);
            if (active) {
              setSource({
                url: objectUrl,
                type: resolvedMime,
                name: buildVaultDownloadFilename(document, resolvedMime),
                mode: 'online',
                blob,
              });
            }
          } else {
            const resolvedMime = inferVaultMimeType(document, remoteUrl);
            setSource({
              url: remoteUrl,
              type: resolvedMime,
              name: buildVaultDownloadFilename(document, resolvedMime),
              mode: 'online',
            });
          }
        }
      } catch {
        if (active) {
          setMessage('Unable to load the document preview right now. Please try again.');
        }
      } finally {
        if (active) setBusy(false);
      }
    })();

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [
    document.id,
    document.fileKey,
    document.fileUrl,
    document.thumbnailUrl,
    document.fileName,
    document.fileMime,
    document.name,
    user.id,
    readOnly,
  ]);

  const handleDownload = async () => {
    if (!source || !allowDownload || downloading) return;
    setDownloading(true);
    setMessage('');
    try {
      if (source.blob) {
        triggerBlobDownload(source.blob, source.name);
        return;
      }
      const res = await fetch(source.url);
      if (!res.ok) {
        throw new Error(`Unable to download file (${res.status}).`);
      }
      const fetchedBlob = await res.blob();
      const headerMime = (res.headers.get('content-type') || '').split(';')[0].trim();
      const mime =
        fetchedBlob.type && fetchedBlob.type !== 'application/octet-stream'
          ? fetchedBlob.type
          : headerMime || source.type;
      const typedBlob =
        fetchedBlob.type === mime ? fetchedBlob : new Blob([fetchedBlob], { type: mime });
      triggerBlobDownload(typedBlob, buildVaultDownloadFilename(document, mime));
    } catch {
      // Fallback: open direct file URL if fetch blob download fails
      window.open(source.url, '_blank', 'noopener,noreferrer');
    } finally {
      setDownloading(false);
    }
  };

  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || readOnly) return;
    if (
      (document.fileKey || document.fileUrl) &&
      !(await confirmAction('replace', 'the original for ' + document.name))
    ) {
      return;
    }
    setMessage('');
    try {
      validateVaultFile(file);
      setBusy(true);
      await attachDocumentFile(document.id, file);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Could not save this file. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Document Summary Metadata */}
      {(document.referenceNumber ||
        document.validTill ||
        document.issuingCountry ||
        (document.details && Object.keys(document.details).length > 0)) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5 rounded-2xl bg-gray-50 border border-gray-200 text-xs text-left">
          {document.issuingCountry && (
            <div>
              <span className="text-gray-400 block">Issuing Country / Authority</span>
              <span className="font-semibold text-gray-900">
                {document.details?.issuingAuthority
                  ? `${document.details.issuingAuthority} (${document.issuingCountry})`
                  : document.issuingCountry}
              </span>
            </div>
          )}
          {document.referenceNumber && (
            <div>
              <span className="text-gray-400 block">Document Reference / Number</span>
              <span className="font-semibold text-gray-900 font-mono">
                {document.referenceNumber}
              </span>
            </div>
          )}
          {document.validTill && (
            <div>
              <span className="text-gray-400 block">Validity / Expiry</span>
              <span className="font-semibold text-gray-900">
                {formatVaultDateDisplay(document.validTill)}
              </span>
            </div>
          )}
          {document.details?.idSubType && (
            <div>
              <span className="text-gray-400 block">Document Subtype</span>
              <span className="font-semibold text-gray-900">{document.details.idSubType}</span>
            </div>
          )}
        </div>
      )}

      {busy && <p role="status" className="text-sm text-text-muted">Loading document…</p>}

      {source ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs font-semibold text-primary">
            <div className="flex flex-wrap items-center gap-3">
              {source.mode === 'offline' ? (
                <span className="inline-flex items-center gap-1.5">
                  <WifiOff className="w-4 h-4" />
                  Saved on this device · Available offline
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <Globe className="w-4 h-4" />
                  Available online via TripzoBox Vault
                </span>
              )}
              {document.fileUrl && source.mode === 'offline' && (
                <span className="inline-flex items-center gap-1.5 text-emerald-700">
                  <Globe className="w-4 h-4" />
                  Synced online
                </span>
              )}
            </div>

            {allowDownload && (
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary text-white text-xs font-semibold hover:bg-primary-hover cursor-pointer disabled:opacity-60"
              >
                {downloading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{downloading ? 'Downloading...' : 'Download'}</span>
              </button>
            )}
          </div>

          {source.type === 'application/pdf' ? (
            <Suspense
              fallback={
                <div className="rounded-xl border border-border bg-gray-50 p-10 text-center text-xs text-gray-500 flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-primary" />
                  <span>Loading PDF viewer...</span>
                </div>
              }
            >
              <PdfCanvasViewer
                url={source.url}
                fileName={source.name}
                allowDownload={allowDownload}
              />
            </Suspense>
          ) : (
            <SafeImage
              key={source.url}
              src={source.url}
              alt={`Document: ${document.name}`}
              containerClassName="w-full"
              className="w-full max-h-[60dvh] object-contain rounded-xl bg-light-bg border border-border"
              fallback={
                <div className="w-full py-10 px-4 text-center rounded-xl bg-light-bg border border-border text-sm text-text-muted">
                  Document preview could not be loaded. Re-upload or download the file to view it.
                </div>
              }
            />
          )}

          {allowDownload && (
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-white hover:bg-primary-hover cursor-pointer disabled:opacity-60"
            >
              {downloading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>{downloading ? 'Downloading...' : 'Download document'}</span>
            </button>
          )}
        </>
      ) : (
        !busy && (
          <div className="rounded-2xl border border-dashed border-border bg-light-bg p-5 text-center">
            <FileText className="w-9 h-9 text-primary mx-auto mb-3" />
            <h3 className="font-heading font-bold text-base text-text">
              {readOnly ? 'No online file attached yet' : 'Attach the original document'}
            </h3>
            <p className="text-sm text-text-muted mt-2">
              {readOnly
                ? 'The document owner only shared the metadata details without uploading a file.'
                : 'Upload your real ID image or PDF so it is available both online and offline.'}
            </p>
          </div>
        )
      )}

      {message && (
        <p role="alert" className="text-sm text-red-600">
          {message}
        </p>
      )}

      {!readOnly && (
        <>
          <input
            ref={input}
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            onChange={upload}
            aria-label="Attach original document"
            className="hidden"
          />
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            icon={<Upload className="w-4 h-4" />}
            onClick={() => input.current?.click()}
          >
            {source ? 'Replace original file' : 'Upload ID image or PDF'}
          </Button>
          <p className="text-xs text-text-muted">
            PDF, JPG, PNG, or WebP · Up to 10 MB. Stored securely online in TripzoBox Vault and cached offline on your device.
          </p>
        </>
      )}
    </div>
  );
};
