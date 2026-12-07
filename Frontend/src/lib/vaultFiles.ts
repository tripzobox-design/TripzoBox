import { resolveImageUrl } from './media';

const databaseName = 'tripzobox-vault-files';
const storeName = 'originals';
export interface StoredVaultFile { blob: Blob; name: string; type: string }

const database = () => new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open(databaseName, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(storeName);
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('Local file storage is unavailable.'));
});

export const saveVaultFile = async (key: string, file: File) => {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readwrite');
      transaction.objectStore(storeName).put({ blob: file, name: file.name, type: file.type }, key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Could not save this file on your device.'));
      transaction.onabort = () => reject(transaction.error || new Error('File storage was interrupted.'));
    });
  } finally { db.close(); }
};

export const loadVaultFile = async (key: string): Promise<StoredVaultFile | undefined> => {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(storeName).objectStore(storeName).get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
};

export const deleteVaultFile = async (key: string) => {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readwrite');
      transaction.objectStore(storeName).delete(key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } finally { db.close(); }
};

export const validateVaultFile = (file: File) => {
  if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a PDF, JPG, PNG, or WebP file.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Choose a file up to 10 MB.');
  }
};

export interface VaultFileMeta {
  id?: string;
  name?: string;
  fileKey?: string;
  fileUrl?: string;
  thumbnailUrl?: string;
  fileName?: string;
  fileMime?: string;
}

export const inferVaultMimeType = (doc: VaultFileMeta, resolvedUrl?: string): string => {
  if (doc.fileMime) return doc.fileMime;
  const candidate = resolvedUrl || doc.fileUrl || doc.thumbnailUrl || '';
  if (
    candidate.startsWith('data:application/pdf') ||
    /\.pdf(\?|$)/i.test(candidate) ||
    /\.pdf$/i.test(doc.fileName || '')
  ) {
    return 'application/pdf';
  }
  if (candidate.startsWith('data:image/png') || /\.png(\?|$)/i.test(candidate)) return 'image/png';
  if (candidate.startsWith('data:image/webp') || /\.webp(\?|$)/i.test(candidate)) return 'image/webp';
  return 'image/jpeg';
};

export const buildVaultDownloadFilename = (doc: VaultFileMeta, mime?: string): string => {
  const resolvedMime = (mime || doc.fileMime || '').toLowerCase();
  const extFromMime =
    resolvedMime === 'application/pdf'
      ? '.pdf'
      : resolvedMime === 'image/png'
        ? '.png'
        : resolvedMime === 'image/webp'
          ? '.webp'
          : '.jpg';

  const preferred = (doc.fileName || '').trim();
  if (preferred) {
    if (/\.[a-z0-9]{2,5}$/i.test(preferred)) return preferred;
    return `${preferred}${extFromMime}`;
  }

  const sanitizedBase = (doc.name || 'tripzobox-document')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_');
  return `${sanitizedBase || 'tripzobox-document'}${extFromMime}`;
};

export const triggerBlobDownload = (blob: Blob, filename: string): void => {
  const blobUrl = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  link.rel = 'noreferrer';
  link.style.display = 'none';
  window.document.body.appendChild(link);
  link.click();
  window.document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
};

export const downloadVaultDocument = async (
  doc: VaultFileMeta,
  ownerUserId?: string
): Promise<string> => {
  if (ownerUserId && doc.fileKey?.startsWith(`${ownerUserId}:`)) {
    const stored = await loadVaultFile(doc.fileKey).catch(() => undefined);
    if (stored?.blob) {
      const resolvedMime = stored.type || inferVaultMimeType(doc, stored.name);
      const filename = buildVaultDownloadFilename(
        { ...doc, fileName: stored.name || doc.fileName },
        resolvedMime
      );
      triggerBlobDownload(stored.blob, filename);
      return filename;
    }
  }

  const resolvedUrl = resolveImageUrl(doc.fileUrl) || resolveImageUrl(doc.thumbnailUrl);
  if (!resolvedUrl) {
    throw new Error('No document file is attached to download yet.');
  }

  const response = await fetch(resolvedUrl);
  if (!response.ok) {
    throw new Error(`Unable to download document (${response.status}).`);
  }

  const blob = await response.blob();
  const headerMime = (response.headers.get('content-type') || '').split(';')[0].trim();
  const resolvedMime =
    blob.type && blob.type !== 'application/octet-stream'
      ? blob.type
      : headerMime && headerMime !== 'application/octet-stream'
        ? headerMime
        : inferVaultMimeType(doc, resolvedUrl);

  const filename = buildVaultDownloadFilename(doc, resolvedMime);
  const typedBlob = blob.type === resolvedMime ? blob : new Blob([blob], { type: resolvedMime });
  triggerBlobDownload(typedBlob, filename);
  return filename;
};
