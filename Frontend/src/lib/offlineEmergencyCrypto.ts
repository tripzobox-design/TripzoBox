import { EmergencyContact } from '../types';

const DB_NAME = 'tripzobox-secure-offline';
const DB_VERSION = 1;
const STORE_NAME = 'emergency_records';
const KDF_ITERATIONS = 250_000;
const RECORD_VERSION = 1;

export interface PendingOfflineEmergencyUpdate {
  includedDocTypes: string[];
  primaryContact: string;
  secondaryContact: string;
  editedAt: string;
  baseServerUpdatedAt?: string;
}

export interface OfflineEmergencyPayload {
  userId: string;
  includedDocTypes: string[];
  primaryContact: string;
  secondaryContact: string;
  emergencyContacts: EmergencyContact[];
  lastSyncedAt: string;
  serverUpdatedAt?: string;
  pendingOfflineUpdate?: PendingOfflineEmergencyUpdate | null;
}

interface EncryptedEmergencyRecord {
  userId: string;
  version: number;
  kdfIterations: number;
  salt: Uint8Array;
  iv: Uint8Array;
  ciphertext: ArrayBuffer;
  lastSyncedAt: string;
  hasPendingOfflineUpdate: boolean;
}

export interface OfflineEmergencyMetadata {
  enabled: boolean;
  lastSyncedAt: string | null;
  hasPendingOfflineUpdate: boolean;
}

export interface UnlockedOfflineEmergencySession {
  payload: OfflineEmergencyPayload;
  cryptoKey: CryptoKey;
  salt: Uint8Array;
}

export const isOfflineCryptoSupported = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.indexedDB !== 'undefined' &&
  typeof window.crypto !== 'undefined' &&
  typeof window.crypto.subtle !== 'undefined';

const utf8Encode = (text: string): Uint8Array => new TextEncoder().encode(text);
const utf8Decode = (bytes: ArrayBuffer): string => new TextDecoder().decode(bytes);
const buildAad = (userId: string): Uint8Array =>
  utf8Encode(`tripzobox-emergency-v${RECORD_VERSION}:${userId}`);

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
};

const openOfflineDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (!isOfflineCryptoSupported()) {
      reject(
        new Error(
          'Encrypted offline storage requires a secure HTTPS browser context with Web Crypto and IndexedDB support.'
        )
      );
      return;
    }

    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'userId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error || new Error('Unable to open encrypted offline emergency database.'));
  });

const readRecord = async (userId: string): Promise<EncryptedEmergencyRecord | undefined> => {
  if (!userId || !isOfflineCryptoSupported()) return undefined;
  const db = await openOfflineDb();
  try {
    return await new Promise<EncryptedEmergencyRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(userId);
      req.onsuccess = () => resolve(req.result as EncryptedEmergencyRecord | undefined);
      req.onerror = () => reject(req.error || new Error('Failed to inspect offline emergency storage.'));
    });
  } finally {
    db.close();
  }
};

const writeRecord = async (record: EncryptedEmergencyRecord): Promise<void> => {
  const db = await openOfflineDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to store encrypted emergency snapshot.'));
      tx.onabort = () => reject(tx.error || new Error('Offline emergency save aborted.'));
    });
  } finally {
    db.close();
  }
};

const sanitizeOfflinePayload = (
  userId: string,
  payload: OfflineEmergencyPayload
): OfflineEmergencyPayload => ({
  userId,
  includedDocTypes: Array.isArray(payload.includedDocTypes)
    ? payload.includedDocTypes.map((d) => String(d).trim()).filter(Boolean)
    : [],
  primaryContact: String(payload.primaryContact || '').trim(),
  secondaryContact: String(payload.secondaryContact || '').trim(),
  emergencyContacts: Array.isArray(payload.emergencyContacts)
    ? payload.emergencyContacts.map((c) => ({
        id: String(c.id || ''),
        name: String(c.name || ''),
        relation: String(c.relation || ''),
        phone: String(c.phone || ''),
        isPrimary: Boolean(c.isPrimary),
      }))
    : [],
  lastSyncedAt: payload.lastSyncedAt || new Date().toISOString(),
  ...(payload.serverUpdatedAt ? { serverUpdatedAt: payload.serverUpdatedAt } : {}),
  pendingOfflineUpdate: payload.pendingOfflineUpdate
    ? {
        includedDocTypes: Array.isArray(payload.pendingOfflineUpdate.includedDocTypes)
          ? payload.pendingOfflineUpdate.includedDocTypes.map((d) => String(d).trim()).filter(Boolean)
          : [],
        primaryContact: String(payload.pendingOfflineUpdate.primaryContact || '').trim(),
        secondaryContact: String(payload.pendingOfflineUpdate.secondaryContact || '').trim(),
        editedAt: payload.pendingOfflineUpdate.editedAt || new Date().toISOString(),
        ...(payload.pendingOfflineUpdate.baseServerUpdatedAt
          ? { baseServerUpdatedAt: payload.pendingOfflineUpdate.baseServerUpdatedAt }
          : {}),
      }
    : null,
});

async function deriveAesGcmKey(
  passcode: string,
  salt: Uint8Array,
  iterations: number,
  usages: KeyUsage[]
): Promise<CryptoKey> {
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    toArrayBuffer(utf8Encode(passcode)),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usages
  );
}

export const getOfflineEmergencyMetadata = async (
  userId: string
): Promise<OfflineEmergencyMetadata> => {
  if (!userId || !isOfflineCryptoSupported()) {
    return { enabled: false, lastSyncedAt: null, hasPendingOfflineUpdate: false };
  }
  try {
    const rec = await readRecord(userId);
    if (!rec) {
      return { enabled: false, lastSyncedAt: null, hasPendingOfflineUpdate: false };
    }
    return {
      enabled: true,
      lastSyncedAt: rec.lastSyncedAt || null,
      hasPendingOfflineUpdate: Boolean(rec.hasPendingOfflineUpdate),
    };
  } catch {
    return { enabled: false, lastSyncedAt: null, hasPendingOfflineUpdate: false };
  }
};

export const enableAndEncryptOfflineEmergency = async (
  userId: string,
  passcode: string,
  payload: OfflineEmergencyPayload
): Promise<UnlockedOfflineEmergencySession> => {
  if (!isOfflineCryptoSupported()) {
    throw new Error(
      'Encrypted offline storage requires HTTPS and browser Web Crypto support.'
    );
  }
  if (!userId) {
    throw new Error('Authentication required before saving offline emergency info.');
  }
  const cleanPasscode = passcode.trim();
  if (cleanPasscode.length < 6) {
    throw new Error('Choose an offline unlock passcode of at least 6 characters.');
  }

  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const cryptoKey = await deriveAesGcmKey(
    cleanPasscode,
    salt,
    KDF_ITERATIONS,
    ['encrypt', 'decrypt']
  );

  return saveEncryptedOfflineEmergencyWithKey(userId, payload, cryptoKey, salt);
};

export const saveEncryptedOfflineEmergencyWithKey = async (
  userId: string,
  payload: OfflineEmergencyPayload,
  cryptoKey: CryptoKey,
  salt: Uint8Array
): Promise<UnlockedOfflineEmergencySession> => {
  const sanitized = sanitizeOfflinePayload(userId, payload);
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const plaintext = utf8Encode(JSON.stringify(sanitized));

  const ciphertext = await window.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(buildAad(userId)),
    },
    cryptoKey,
    toArrayBuffer(plaintext)
  );

  await writeRecord({
    userId,
    version: RECORD_VERSION,
    kdfIterations: KDF_ITERATIONS,
    salt,
    iv,
    ciphertext,
    lastSyncedAt: sanitized.lastSyncedAt,
    hasPendingOfflineUpdate: Boolean(sanitized.pendingOfflineUpdate),
  });

  return { payload: sanitized, cryptoKey, salt };
};

export const unlockOfflineEmergency = async (
  userId: string,
  passcode: string
): Promise<UnlockedOfflineEmergencySession> => {
  if (!isOfflineCryptoSupported()) {
    throw new Error('Encrypted offline storage is unavailable in this browser context.');
  }
  const rec = await readRecord(userId);
  if (!rec) {
    throw new Error('No offline emergency snapshot exists for this account.');
  }

  const cleanPasscode = passcode.trim();
  if (!cleanPasscode) {
    throw new Error('Enter your offline unlock passcode.');
  }

  const salt = rec.salt instanceof Uint8Array ? rec.salt : new Uint8Array(rec.salt);
  const iv = rec.iv instanceof Uint8Array ? rec.iv : new Uint8Array(rec.iv);
  const cryptoKey = await deriveAesGcmKey(
    cleanPasscode,
    salt,
    rec.kdfIterations || KDF_ITERATIONS,
    ['encrypt', 'decrypt']
  );

  let decryptedBuffer: ArrayBuffer;
  try {
    decryptedBuffer = await window.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(buildAad(userId)),
      },
      cryptoKey,
      rec.ciphertext
    );
  } catch {
    throw new Error('Incorrect offline passcode or damaged encrypted data.');
  }

  const parsed = JSON.parse(utf8Decode(decryptedBuffer)) as OfflineEmergencyPayload;
  if (!parsed || parsed.userId !== userId) {
    throw new Error('Encrypted emergency record does not match the signed-in account.');
  }

  return {
    payload: sanitizeOfflinePayload(userId, parsed),
    cryptoKey,
    salt,
  };
};

export const deleteOfflineEmergencyRecord = async (userId: string): Promise<void> => {
  if (!userId || !isOfflineCryptoSupported()) return;
  try {
    const db = await openOfflineDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(userId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore storage close errors during teardown
  }
};

export const clearAllOfflineEmergencyRecords = async (): Promise<void> => {
  if (!isOfflineCryptoSupported()) return;
  try {
    const db = await openOfflineDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore cleanup errors
  }
};

/**
 * Purges any legacy unencrypted emergency localStorage entries from older builds.
 */
export const purgeLegacyPlaintextEmergencyStorage = (userId?: string): void => {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const prefixes = ['tripzobox_emergency_config', 'tripzobox_emergency_contacts'];
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const matchesPrefix = prefixes.some((p) => key === p || key.startsWith(`${p}:`));
      if (matchesPrefix && (!userId || key.endsWith(`:${userId}`) || !key.includes(':'))) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage read/delete restrictions
  }
};
