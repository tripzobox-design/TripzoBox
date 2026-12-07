import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { VaultDocument, EmergencyContact, SharedAccessRecord, SharedWithMeItem, TrustedContact } from '../types';
import { useAuth } from './AuthContext';
import { saveVaultFile, deleteVaultFile, validateVaultFile } from '../lib/vaultFiles';
import { ApiError, vaultApi, subscribeBackendReconnected } from '../lib/api';
import { safeStorage } from '../lib/storage';
import {
  OfflineEmergencyMetadata,
  OfflineEmergencyPayload,
  UnlockedOfflineEmergencySession,
  deleteOfflineEmergencyRecord,
  enableAndEncryptOfflineEmergency,
  getOfflineEmergencyMetadata,
  isOfflineCryptoSupported,
  purgeLegacyPlaintextEmergencyStorage,
  saveEncryptedOfflineEmergencyWithKey,
  unlockOfflineEmergency,
} from '../lib/offlineEmergencyCrypto';

export interface EmergencyAccessConfig {
  includedDocTypes: string[];
  primaryContact: string;
  secondaryContact: string;
  updatedAt?: string;
}

export interface OfflineSyncConflict {
  serverConfig: EmergencyAccessConfig;
  localPending: {
    includedDocTypes: string[];
    primaryContact: string;
    secondaryContact: string;
    editedAt: string;
    baseServerUpdatedAt?: string;
  };
}

export interface SecuritySettingsState {
  twoFactorEnabled: boolean;
  autoLockTime: string;
}

interface VaultContextType {
  documents: VaultDocument[];
  emergencyContacts: EmergencyContact[];
  trustedContacts: TrustedContact[];
  sharedAccessRecords: SharedAccessRecord[];
  sharedWithMe: SharedWithMeItem[];
  emergencyAccessConfig: EmergencyAccessConfig;
  securitySettings: SecuritySettingsState;
  offlineAccessSettings: Record<string, boolean>;
  addDocument: (doc: Omit<VaultDocument, 'id' | 'uploadedAt'>) => Promise<VaultDocument>;
  updateDocument: (id: string, updates: Partial<VaultDocument>) => Promise<void>;
  deleteDocument: (id: string) => void;
  attachDocumentFile: (id: string, file: File) => Promise<void>;
  addDocumentWithFile: (
    doc: Omit<VaultDocument, 'id' | 'uploadedAt'>,
    file: File
  ) => Promise<VaultDocument>;
  addEmergencyContact: (contact: Omit<EmergencyContact, 'id'>) => EmergencyContact;
  updateEmergencyContact: (id: string, updates: Partial<EmergencyContact>) => Promise<void>;
  deleteEmergencyContact: (id: string) => void;
  toggleTrustedContactVaultAccess: (id: string) => void;
  toggleOfflineDocType: (type: string) => void;
  addSharedAccess: (
    record: Omit<SharedAccessRecord, 'id' | 'createdAt' | 'active'>
  ) => Promise<SharedAccessRecord>;
  revokeSharedAccess: (id: string) => void;
  refreshSharedWithMe: () => Promise<void>;
  refreshVaultSettings: () => Promise<void>;
  updateEmergencyAccessConfig: (
    config: Partial<EmergencyAccessConfig>
  ) => Promise<EmergencyAccessConfig>;
  clearEmergencyAccessConfig: () => Promise<void>;
  updateSecuritySettings: (settings: Partial<SecuritySettingsState>) => void;
  offlineCryptoSupported: boolean;
  offlineEmergencyMeta: OfflineEmergencyMetadata;
  unlockedOfflineEmergency: OfflineEmergencyPayload | null;
  isOfflineVaultUnlocked: boolean;
  offlineSyncConflict: OfflineSyncConflict | null;
  enableOfflineEmergency: (passcode: string) => Promise<void>;
  unlockOfflineEmergencyVault: (passcode: string) => Promise<OfflineEmergencyPayload>;
  lockOfflineEmergencyVault: () => void;
  syncOfflineEmergencyNow: () => Promise<void>;
  queueOfflineEmergencyUpdate: (draft: {
    includedDocTypes: string[];
    primaryContact: string;
    secondaryContact: string;
  }) => Promise<void>;
  disableAndEraseOfflineEmergency: () => Promise<void>;
  resolveOfflineSyncConflict: (choice: 'keep-server' | 'apply-offline') => Promise<void>;
}

const DEFAULT_EMERGENCY_CONFIG: EmergencyAccessConfig = {
  includedDocTypes: [],
  primaryContact: '',
  secondaryContact: '',
};

const DEFAULT_SECURITY_SETTINGS: SecuritySettingsState = {
  twoFactorEnabled: true,
  autoLockTime: '15 minutes',
};

const DEFAULT_OFFLINE_ACCESS: Record<string, boolean> = {
  Passport: true,
  DrivingLicense: true,
  Insurance: false,
  Tickets: true,
  Other: false,
};

const scopedKey = (base: string, userId?: string): string =>
  userId ? `${base}:${userId}` : base;

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const saved = localStorage.getItem(key);
    return saved ? (JSON.parse(saved) as T) : fallback;
  } catch {
    return fallback;
  }
};

const VaultContext = createContext<VaultContextType | undefined>(undefined);

export const VaultProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoggedIn } = useAuth();

  const [documents, setDocuments] = useState<VaultDocument[]>(() => {
    if (!isLoggedIn) return [];
    return readJson<VaultDocument[]>(scopedKey('tripzobox_vault_documents', user?.id), []);
  });

  const [emergencyContacts, setEmergencyContacts] = useState<EmergencyContact[]>([]);

  const [trustedContacts, setTrustedContacts] = useState<TrustedContact[]>(() => {
    if (!isLoggedIn) return [];
    return readJson<TrustedContact[]>(scopedKey('tripzobox_trusted_contacts', user?.id), []);
  });

  const [sharedAccessRecords, setSharedAccessRecords] = useState<SharedAccessRecord[]>(() => {
    if (!isLoggedIn) return [];
    return readJson<SharedAccessRecord[]>(scopedKey('tripzobox_shared_access', user?.id), []);
  });

  const [sharedWithMe, setSharedWithMe] = useState<SharedWithMeItem[]>([]);

  // Sensitive emergency info is NEVER read from or stored in plaintext localStorage
  const [emergencyAccessConfig, setEmergencyAccessConfig] = useState<EmergencyAccessConfig>(
    DEFAULT_EMERGENCY_CONFIG
  );

  const [offlineEmergencyMeta, setOfflineEmergencyMeta] = useState<OfflineEmergencyMetadata>({
    enabled: false,
    lastSyncedAt: null,
    hasPendingOfflineUpdate: false,
  });
  const [unlockedOfflineEmergency, setUnlockedOfflineEmergency] =
    useState<OfflineEmergencyPayload | null>(null);
  const [offlineSyncConflict, setOfflineSyncConflict] = useState<OfflineSyncConflict | null>(null);
  const offlineSessionRef = useRef<UnlockedOfflineEmergencySession | null>(null);
  const offlineCryptoSupported = isOfflineCryptoSupported();

  const [securitySettings, setSecuritySettings] = useState<SecuritySettingsState>(() =>
    readJson<SecuritySettingsState>(
      scopedKey('tripzobox_vault_security_settings', user?.id),
      DEFAULT_SECURITY_SETTINGS
    )
  );

  const [offlineAccessSettings, setOfflineAccessSettings] = useState<Record<string, boolean>>(() =>
    readJson<Record<string, boolean>>(
      scopedKey('tripzobox_offline_access_settings', user?.id),
      DEFAULT_OFFLINE_ACCESS
    )
  );

  const { pathname } = useLocation();
  const loadedVaultUserRef = useRef<string>('');
  const activeVaultUserIdRef = useRef<string>('');

  const sanitizeDocsForStorage = (docs: VaultDocument[]): VaultDocument[] =>
    docs.map((doc) => ({
      ...doc,
      fileUrl: doc.fileUrl?.startsWith('data:') ? undefined : doc.fileUrl,
      thumbnailUrl: doc.thumbnailUrl?.startsWith('data:') ? undefined : doc.thumbnailUrl,
    }));

  // Sync Vault data lazily only when visiting Vault / Profile / Security routes (avoids 6 global API calls on Explore/Trips)
  useEffect(() => {
    let active = true;
    const currentUserId = isLoggedIn && user?.id ? user.id : '';

    if (activeVaultUserIdRef.current !== currentUserId) {
      activeVaultUserIdRef.current = currentUserId;
      loadedVaultUserRef.current = '';
      offlineSessionRef.current = null;
      setUnlockedOfflineEmergency(null);
      setOfflineSyncConflict(null);
      setOfflineEmergencyMeta({ enabled: false, lastSyncedAt: null, hasPendingOfflineUpdate: false });
      setEmergencyContacts([]);
      setEmergencyAccessConfig(DEFAULT_EMERGENCY_CONFIG);
      setSharedAccessRecords([]);
      setSharedWithMe([]);
    }

    if (!currentUserId) {
      purgeLegacyPlaintextEmergencyStorage();
      setDocuments([]);
      setTrustedContacts([]);
      setSecuritySettings(DEFAULT_SECURITY_SETTINGS);
      setOfflineAccessSettings(DEFAULT_OFFLINE_ACCESS);
      return;
    }

    purgeLegacyPlaintextEmergencyStorage(user.id);
    setDocuments(readJson<VaultDocument[]>(scopedKey('tripzobox_vault_documents', user.id), []));
    setTrustedContacts(
      readJson<TrustedContact[]>(scopedKey('tripzobox_trusted_contacts', user.id), [])
    );
    setSharedAccessRecords(
      readJson<SharedAccessRecord[]>(scopedKey('tripzobox_shared_access', user.id), [])
    );
    setSecuritySettings(
      readJson<SecuritySettingsState>(
        scopedKey('tripzobox_vault_security_settings', user.id),
        DEFAULT_SECURITY_SETTINGS
      )
    );
    setOfflineAccessSettings(
      readJson<Record<string, boolean>>(
        scopedKey('tripzobox_offline_access_settings', user.id),
        DEFAULT_OFFLINE_ACCESS
      )
    );

    void getOfflineEmergencyMetadata(user.id).then((meta) => {
      if (active) setOfflineEmergencyMeta(meta);
    });

    const needsVaultData =
      pathname.includes('/vault') ||
      pathname.includes('/account-security') ||
      pathname.includes('/profile');

    if (!needsVaultData || loadedVaultUserRef.current === user.id) {
      return;
    }
    loadedVaultUserRef.current = user.id;

    vaultApi
      .getDocuments()
      .then((serverDocs) => {
        if (active && Array.isArray(serverDocs)) {
          setDocuments(serverDocs);
        }
      })
      .catch(() => {});

    vaultApi
      .getEmergencyContacts()
      .then((serverContacts) => {
        if (active && Array.isArray(serverContacts)) {
          setEmergencyContacts(serverContacts);
        }
      })
      .catch(() => {});

    vaultApi
      .getTrustedContacts()
      .then((serverTrusted) => {
        if (active && Array.isArray(serverTrusted)) {
          setTrustedContacts(serverTrusted);
        }
      })
      .catch(() => {});

    vaultApi
      .getSharedAccess()
      .then((serverShared) => {
        if (active && Array.isArray(serverShared)) {
          setSharedAccessRecords(serverShared);
        }
      })
      .catch(() => {});

    vaultApi
      .getSettings()
      .then((serverSettings) => {
        if (active && serverSettings) {
          if (serverSettings.emergencyConfig) {
            setEmergencyAccessConfig({
              includedDocTypes: Array.isArray(serverSettings.emergencyConfig.includedDocTypes)
                ? serverSettings.emergencyConfig.includedDocTypes
                : [],
              primaryContact: serverSettings.emergencyConfig.primaryContact || '',
              secondaryContact: serverSettings.emergencyConfig.secondaryContact || '',
              updatedAt:
                serverSettings.emergencyConfig.updatedAt ||
                serverSettings.updatedAt ||
                undefined,
            });
          }
          if (serverSettings.securitySettings) setSecuritySettings(serverSettings.securitySettings);
        }
      })
      .catch(() => {});

    vaultApi
      .getSharedWithMe()
      .then((items) => {
        if (active && Array.isArray(items)) {
          setSharedWithMe(items);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [isLoggedIn, user?.id, pathname]);

  useEffect(() => {
    if (!isLoggedIn || !user?.id) return;
    safeStorage.setJSON(
      scopedKey('tripzobox_vault_documents', user.id),
      sanitizeDocsForStorage(documents)
    );
  }, [documents, isLoggedIn, user?.id]);

  // Note: emergencyContacts & emergencyAccessConfig are intentionally NOT persisted to plaintext localStorage.

  useEffect(() => {
    if (!isLoggedIn || !user?.id) return;
    safeStorage.setJSON(
      scopedKey('tripzobox_trusted_contacts', user.id),
      trustedContacts
    );
  }, [trustedContacts, isLoggedIn, user?.id]);

  useEffect(() => {
    if (!isLoggedIn || !user?.id) return;
    safeStorage.setJSON(
      scopedKey('tripzobox_shared_access', user.id),
      sharedAccessRecords
    );
  }, [sharedAccessRecords, isLoggedIn, user?.id]);

  // Keep only non-sensitive Vault preferences in localStorage; keep emergency info encrypted in IndexedDB only
  useEffect(() => {
    if (!isLoggedIn || !user?.id) return;
    purgeLegacyPlaintextEmergencyStorage(user.id);
  }, [isLoggedIn, user?.id]);

  useEffect(() => {
    if (!isLoggedIn || !user?.id) return;
    safeStorage.setJSON(
      scopedKey('tripzobox_vault_security_settings', user.id),
      securitySettings
    );
  }, [securitySettings, isLoggedIn, user?.id]);

  useEffect(() => {
    if (!isLoggedIn || !user?.id) return;
    safeStorage.setJSON(
      scopedKey('tripzobox_offline_access_settings', user.id),
      offlineAccessSettings
    );
  }, [offlineAccessSettings, isLoggedIn, user?.id]);

  const addDocument = async (
    doc: Omit<VaultDocument, 'id' | 'uploadedAt'>
  ): Promise<VaultDocument> => {
    const generatedId = `doc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const newDoc: VaultDocument = {
      ...doc,
      id: generatedId,
      uploadedAt: new Date().toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
      isVerified: doc.isVerified ?? false,
    };
    setDocuments((prev) => [newDoc, ...prev]);

    try {
      const savedDoc = await vaultApi.createDocument(newDoc);
      if (savedDoc && savedDoc.id) {
        setDocuments((prev) =>
          prev.map((d) => (d.id === generatedId ? { ...newDoc, ...savedDoc } : d))
        );
        return { ...newDoc, ...savedDoc };
      }
    } catch (err) {
      console.warn('[VaultContext] Server createDocument sync note:', err);
    }

    return newDoc;
  };

  const updateDocument = async (id: string, updates: Partial<VaultDocument>): Promise<void> => {
    setDocuments((prev) =>
      prev.map((doc) => (doc.id === id ? { ...doc, ...updates } : doc))
    );
    try {
      const saved = await vaultApi.updateDocument(id, updates);
      if (saved && saved.id) {
        setDocuments((prev) => prev.map((doc) => (doc.id === id ? { ...doc, ...saved } : doc)));
      }
    } catch {
      // Offline / local cache fallback already updated
    }
  };

  const deleteDocument = (id: string) => {
    const document = documents.find((item) => item.id === id);
    if (document?.fileKey?.startsWith(`${user.id}:`)) {
      void deleteVaultFile(document.fileKey).catch(() => {});
    }
    setDocuments((prev) => prev.filter((d) => d.id !== id));
    vaultApi.deleteDocument(id).catch(() => {});
  };

  const attachDocumentFile = async (id: string, file: File) => {
    validateVaultFile(file);
    const fileKey = `${user.id}:${id}:${crypto.randomUUID()}`;
    const previousKey = documents.find((doc) => doc.id === id)?.fileKey;
    await saveVaultFile(fileKey, file);

    // Also upload online so it is accessible across devices & eligible shared contacts
    let uploadedFileUrl: string | undefined;
    try {
      const uploadRes = await vaultApi.uploadFile(file, 'vault');
      if (uploadRes?.url) uploadedFileUrl = uploadRes.url;
    } catch (err) {
      if (err instanceof ApiError && err.statusCode >= 400 && err.statusCode < 500 && err.statusCode !== 408) {
        throw err;
      }
      // Device offline or backend waking — IndexedDB offline cache still works
    }

    const fileUpdates: Partial<VaultDocument> = {
      fileKey,
      fileName: file.name,
      fileMime: file.type,
      ...(uploadedFileUrl ? { fileUrl: uploadedFileUrl } : {}),
      ...(uploadedFileUrl && file.type.startsWith('image/') ? { thumbnailUrl: uploadedFileUrl } : {}),
    };

    const next = documents.map((doc) => (doc.id === id ? { ...doc, ...fileUpdates } : doc));
    safeStorage.setJSON(
      scopedKey('tripzobox_vault_documents', user.id),
      sanitizeDocsForStorage(next)
    );
    setDocuments(next);
    await vaultApi.updateDocument(id, fileUpdates).catch(() => {});
    if (previousKey?.startsWith(`${user.id}:`)) {
      void deleteVaultFile(previousKey).catch(() => {});
    }
    void navigator.storage?.persist?.().catch(() => {});
  };

  const addDocumentWithFile = async (
    doc: Omit<VaultDocument, 'id' | 'uploadedAt'>,
    file: File
  ) => {
    validateVaultFile(file);
    const id = `doc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const fileKey = `${user.id}:${id}`;
    await saveVaultFile(fileKey, file);

    let uploadedFileUrl: string | undefined = doc.fileUrl;
    try {
      const uploadRes = await vaultApi.uploadFile(file, 'vault');
      if (uploadRes?.url) uploadedFileUrl = uploadRes.url;
    } catch (err) {
      if (err instanceof ApiError && err.statusCode >= 400 && err.statusCode < 500 && err.statusCode !== 408) {
        throw err;
      }
      // Offline cache preserved
    }

    const newDoc: VaultDocument = {
      ...doc,
      id,
      fileKey,
      fileName: file.name,
      fileMime: file.type,
      ...(uploadedFileUrl ? { fileUrl: uploadedFileUrl } : {}),
      ...(uploadedFileUrl && file.type.startsWith('image/')
        ? { thumbnailUrl: uploadedFileUrl }
        : {}),
      uploadedAt: new Date().toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
      isVerified: doc.isVerified ?? false,
    };
    const next = [newDoc, ...documents];
    safeStorage.setJSON(
      scopedKey('tripzobox_vault_documents', user.id),
      sanitizeDocsForStorage(next)
    );
    setDocuments(next);
    await vaultApi.createDocument(newDoc).catch(() => {});
    void navigator.storage?.persist?.().catch(() => {});
    return newDoc;
  };

  const addEmergencyContact = (contact: Omit<EmergencyContact, 'id'>): EmergencyContact => {
    const newContact: EmergencyContact = {
      ...contact,
      id: `em_${Date.now()}`,
    };
    setEmergencyContacts((prev) => [...prev, newContact]);
    vaultApi.createEmergencyContact(newContact).catch(() => {});
    return newContact;
  };

  const updateEmergencyContact = async (id: string, updates: Partial<EmergencyContact>) => {
    setEmergencyContacts((prev) =>
      prev.map((c) => (c.id === id ? { ...c, ...updates } : c))
    );
    try {
      const saved = await vaultApi.updateEmergencyContact(id, updates);
      if (saved && saved.id) {
        setEmergencyContacts((prev) =>
          prev.map((c) => (c.id === id ? { ...c, ...saved } : c))
        );
      }
    } catch {
      // Offline cache already updated
    }
  };

  const deleteEmergencyContact = (id: string) => {
    setEmergencyContacts((prev) => prev.filter((c) => c.id !== id));
    vaultApi.deleteEmergencyContact(id).catch(() => {});
  };

  const toggleTrustedContactVaultAccess = (id: string) => {
    setTrustedContacts((prev) =>
      prev.map((c) => (c.id === id ? { ...c, canViewVault: !c.canViewVault } : c))
    );
    vaultApi.toggleTrustedContactAccess(id).catch(() => {});
  };

  const toggleOfflineDocType = (type: string) => {
    setOfflineAccessSettings((prev) => ({
      ...prev,
      [type]: !prev[type],
    }));
  };

  const addSharedAccess = async (
    record: Omit<SharedAccessRecord, 'id' | 'createdAt' | 'active'>
  ): Promise<SharedAccessRecord> => {
    const newShare: SharedAccessRecord = {
      ...record,
      id: `share_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      createdAt: new Date().toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
      active: true,
    };

    const serverShare = await vaultApi.createSharedAccess(newShare);
    const resolvedShare = serverShare && serverShare.id ? serverShare : newShare;

    setSharedAccessRecords((prev) => {
      const filtered = prev.filter((item) => item.id !== resolvedShare.id);
      return [resolvedShare, ...filtered];
    });
    return resolvedShare;
  };

  const refreshSharedWithMe = async () => {
    if (!isLoggedIn || !user?.id) {
      setSharedWithMe([]);
      return;
    }
    try {
      const items = await vaultApi.getSharedWithMe();
      if (Array.isArray(items)) {
        setSharedWithMe(items);
      }
    } catch {
      // Ignore transient network errors
    }
  };

  const revokeSharedAccess = (id: string) => {
    setSharedAccessRecords((prev) => prev.filter((r) => r.id !== id));
    vaultApi.revokeSharedAccess(id).catch(() => {});
  };

  const syncOfflineSnapshotFromState = async (
    config: EmergencyAccessConfig,
    contactsList: EmergencyContact[],
    serverUpdatedAt?: string
  ) => {
    const session = offlineSessionRef.current;
    if (!isLoggedIn || !user?.id || !session) return;
    const syncedAt = new Date().toISOString();
    const updatedSession = await saveEncryptedOfflineEmergencyWithKey(
      user.id,
      {
        userId: user.id,
        includedDocTypes: config.includedDocTypes || [],
        primaryContact: config.primaryContact || '',
        secondaryContact: config.secondaryContact || '',
        emergencyContacts: contactsList,
        lastSyncedAt: syncedAt,
        serverUpdatedAt: serverUpdatedAt || config.updatedAt || syncedAt,
        pendingOfflineUpdate: null,
      },
      session.cryptoKey,
      session.salt
    );
    offlineSessionRef.current = updatedSession;
    setUnlockedOfflineEmergency(updatedSession.payload);
    setOfflineEmergencyMeta({
      enabled: true,
      lastSyncedAt: updatedSession.payload.lastSyncedAt,
      hasPendingOfflineUpdate: false,
    });
  };

  const reconcilePendingOfflineWithServer = async (session: UnlockedOfflineEmergencySession) => {
    if (!isLoggedIn || !user?.id) return;
    const pending = session.payload.pendingOfflineUpdate;
    if (!pending) return;

    const serverSettings = await vaultApi.getSettings();
    const serverConfig: EmergencyAccessConfig = {
      includedDocTypes: Array.isArray(serverSettings?.emergencyConfig?.includedDocTypes)
        ? serverSettings.emergencyConfig.includedDocTypes
        : [],
      primaryContact: serverSettings?.emergencyConfig?.primaryContact || '',
      secondaryContact: serverSettings?.emergencyConfig?.secondaryContact || '',
      updatedAt:
        serverSettings?.emergencyConfig?.updatedAt || serverSettings?.updatedAt || undefined,
    };

    const serverMs = serverConfig.updatedAt ? Date.parse(serverConfig.updatedAt) : 0;
    const baseMs = pending.baseServerUpdatedAt ? Date.parse(pending.baseServerUpdatedAt) : 0;

    if (serverMs > baseMs && baseMs > 0) {
      // Newer server data exists — NEVER silently overwrite! Surface conflict to the user.
      setEmergencyAccessConfig(serverConfig);
      setOfflineSyncConflict({
        serverConfig,
        localPending: pending,
      });
      return;
    }

    const saved = await vaultApi.updateEmergencyConfig({
      includedDocTypes: pending.includedDocTypes,
      primaryContact: pending.primaryContact,
      secondaryContact: pending.secondaryContact,
    });
    const normalized: EmergencyAccessConfig = {
      includedDocTypes: Array.isArray(saved?.includedDocTypes)
        ? saved.includedDocTypes
        : pending.includedDocTypes,
      primaryContact: typeof saved?.primaryContact === 'string' ? saved.primaryContact : pending.primaryContact,
      secondaryContact:
        typeof saved?.secondaryContact === 'string' ? saved.secondaryContact : pending.secondaryContact,
      updatedAt: saved?.updatedAt || new Date().toISOString(),
    };
    setEmergencyAccessConfig(normalized);
    setOfflineSyncConflict(null);
    await syncOfflineSnapshotFromState(normalized, emergencyContacts, normalized.updatedAt);
  };

  const refreshVaultSettings = async () => {
    if (!isLoggedIn || !user?.id) return;
    const serverSettings = await vaultApi.getSettings();
    if (serverSettings) {
      let latestEmergency: EmergencyAccessConfig | null = null;
      if (serverSettings.emergencyConfig) {
        latestEmergency = {
          includedDocTypes: Array.isArray(serverSettings.emergencyConfig.includedDocTypes)
            ? serverSettings.emergencyConfig.includedDocTypes
            : [],
          primaryContact: serverSettings.emergencyConfig.primaryContact || '',
          secondaryContact: serverSettings.emergencyConfig.secondaryContact || '',
          updatedAt:
            serverSettings.emergencyConfig.updatedAt || serverSettings.updatedAt || undefined,
        };
        setEmergencyAccessConfig(latestEmergency);
      }
      if (serverSettings.securitySettings) {
        setSecuritySettings(serverSettings.securitySettings);
      }
      if (offlineSessionRef.current && latestEmergency) {
        if (offlineSessionRef.current.payload.pendingOfflineUpdate) {
          await reconcilePendingOfflineWithServer(offlineSessionRef.current).catch(() => {});
        } else {
          await syncOfflineSnapshotFromState(
            latestEmergency,
            emergencyContacts,
            latestEmergency.updatedAt
          ).catch(() => {});
        }
      }
    }
  };

  useEffect(() => {
    return subscribeBackendReconnected(() => {
      if (isLoggedIn && user?.id) {
        void refreshVaultSettings().catch(() => {});
      }
    });
  }, [isLoggedIn, user?.id]);

  const updateEmergencyAccessConfig = async (
    config: Partial<EmergencyAccessConfig>
  ): Promise<EmergencyAccessConfig> => {
    const payloadToSave: Partial<EmergencyAccessConfig> = {};
    if (Array.isArray(config.includedDocTypes)) {
      payloadToSave.includedDocTypes = config.includedDocTypes.map((d) => d.trim()).filter(Boolean);
    }
    if (typeof config.primaryContact === 'string') {
      payloadToSave.primaryContact = config.primaryContact.trim();
    }
    if (typeof config.secondaryContact === 'string') {
      payloadToSave.secondaryContact = config.secondaryContact.trim();
    }

    // Wait strictly for backend confirmation BEFORE mutating committed state or reporting success
    const saved = await vaultApi.updateEmergencyConfig(payloadToSave);
    const normalized: EmergencyAccessConfig = {
      includedDocTypes: Array.isArray(saved?.includedDocTypes)
        ? saved.includedDocTypes
        : Array.isArray(payloadToSave.includedDocTypes)
          ? payloadToSave.includedDocTypes
          : emergencyAccessConfig.includedDocTypes,
      primaryContact:
        typeof saved?.primaryContact === 'string'
          ? saved.primaryContact
          : typeof payloadToSave.primaryContact === 'string'
            ? payloadToSave.primaryContact
            : emergencyAccessConfig.primaryContact,
      secondaryContact:
        typeof saved?.secondaryContact === 'string'
          ? saved.secondaryContact
          : typeof payloadToSave.secondaryContact === 'string'
            ? payloadToSave.secondaryContact
            : emergencyAccessConfig.secondaryContact,
      updatedAt: saved?.updatedAt || new Date().toISOString(),
    };
    setEmergencyAccessConfig(normalized);
    await syncOfflineSnapshotFromState(normalized, emergencyContacts, normalized.updatedAt).catch(
      () => {}
    );
    return normalized;
  };

  const clearEmergencyAccessConfig = async () => {
    const saved = await vaultApi.clearEmergencyConfig();
    const emptyConfig: EmergencyAccessConfig = {
      includedDocTypes: [],
      primaryContact: '',
      secondaryContact: '',
      updatedAt: saved?.updatedAt || new Date().toISOString(),
    };
    setEmergencyAccessConfig(emptyConfig);
    await syncOfflineSnapshotFromState(emptyConfig, [], emptyConfig.updatedAt).catch(() => {});
  };

  const enableOfflineEmergency = async (passcode: string) => {
    if (!isLoggedIn || !user?.id) {
      throw new Error('Please log in to enable offline emergency access.');
    }
    const syncedAt = new Date().toISOString();
    const session = await enableAndEncryptOfflineEmergency(user.id, passcode, {
      userId: user.id,
      includedDocTypes: emergencyAccessConfig.includedDocTypes || [],
      primaryContact: emergencyAccessConfig.primaryContact || '',
      secondaryContact: emergencyAccessConfig.secondaryContact || '',
      emergencyContacts,
      lastSyncedAt: syncedAt,
      serverUpdatedAt: emergencyAccessConfig.updatedAt || syncedAt,
      pendingOfflineUpdate: null,
    });
    offlineSessionRef.current = session;
    setUnlockedOfflineEmergency(session.payload);
    setOfflineEmergencyMeta({
      enabled: true,
      lastSyncedAt: session.payload.lastSyncedAt,
      hasPendingOfflineUpdate: false,
    });
  };

  const unlockOfflineEmergencyVault = async (passcode: string) => {
    if (!isLoggedIn || !user?.id) {
      throw new Error('Sign in with your account on this device to unlock offline emergency info.');
    }
    const session = await unlockOfflineEmergency(user.id, passcode);
    offlineSessionRef.current = session;
    setUnlockedOfflineEmergency(session.payload);
    setOfflineEmergencyMeta({
      enabled: true,
      lastSyncedAt: session.payload.lastSyncedAt,
      hasPendingOfflineUpdate: Boolean(session.payload.pendingOfflineUpdate),
    });
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      if (session.payload.pendingOfflineUpdate) {
        await reconcilePendingOfflineWithServer(session).catch(() => {});
      }
    }
    return session.payload;
  };

  const lockOfflineEmergencyVault = () => {
    offlineSessionRef.current = null;
    setUnlockedOfflineEmergency(null);
  };

  const syncOfflineEmergencyNow = async () => {
    const session = offlineSessionRef.current;
    if (!session || !user?.id) {
      throw new Error('Unlock your offline emergency vault first.');
    }
    await refreshVaultSettings();
  };

  const queueOfflineEmergencyUpdate = async (draft: {
    includedDocTypes: string[];
    primaryContact: string;
    secondaryContact: string;
  }) => {
    const session = offlineSessionRef.current;
    if (!isLoggedIn || !user?.id || !session) {
      throw new Error('Unlock your encrypted offline vault first before staging an offline edit.');
    }
    const editedAt = new Date().toISOString();
    const pending: OfflineEmergencyPayload['pendingOfflineUpdate'] = {
      includedDocTypes: draft.includedDocTypes.map((d) => d.trim()).filter(Boolean),
      primaryContact: draft.primaryContact.trim(),
      secondaryContact: draft.secondaryContact.trim(),
      editedAt,
      baseServerUpdatedAt: session.payload.serverUpdatedAt || emergencyAccessConfig.updatedAt,
    };
    const nextPayload: OfflineEmergencyPayload = {
      ...session.payload,
      pendingOfflineUpdate: pending,
    };
    const updated = await saveEncryptedOfflineEmergencyWithKey(
      user.id,
      nextPayload,
      session.cryptoKey,
      session.salt
    );
    offlineSessionRef.current = updated;
    setUnlockedOfflineEmergency(updated.payload);
    setOfflineEmergencyMeta({
      enabled: true,
      lastSyncedAt: updated.payload.lastSyncedAt,
      hasPendingOfflineUpdate: true,
    });
  };

  const disableAndEraseOfflineEmergency = async () => {
    if (user?.id) {
      await deleteOfflineEmergencyRecord(user.id);
    }
    offlineSessionRef.current = null;
    setUnlockedOfflineEmergency(null);
    setOfflineSyncConflict(null);
    setOfflineEmergencyMeta({ enabled: false, lastSyncedAt: null, hasPendingOfflineUpdate: false });
  };

  const resolveOfflineSyncConflict = async (choice: 'keep-server' | 'apply-offline') => {
    const conflict = offlineSyncConflict;
    if (!conflict || !user?.id) return;
    if (choice === 'keep-server') {
      setOfflineSyncConflict(null);
      await syncOfflineSnapshotFromState(
        conflict.serverConfig,
        emergencyContacts,
        conflict.serverConfig.updatedAt
      );
      return;
    }
    const saved = await updateEmergencyAccessConfig({
      includedDocTypes: conflict.localPending.includedDocTypes,
      primaryContact: conflict.localPending.primaryContact,
      secondaryContact: conflict.localPending.secondaryContact,
    });
    setOfflineSyncConflict(null);
    await syncOfflineSnapshotFromState(saved, emergencyContacts, saved.updatedAt);
  };

  const updateSecuritySettings = (settings: Partial<SecuritySettingsState>) => {
    setSecuritySettings((prev) => ({ ...prev, ...settings }));
    vaultApi.updateSecuritySettings(settings).catch(() => {});
  };

  return (
    <VaultContext.Provider
      value={{
        documents,
        emergencyContacts,
        trustedContacts,
        sharedAccessRecords,
        sharedWithMe,
        emergencyAccessConfig,
        securitySettings,
        offlineAccessSettings,
        addDocument,
        updateDocument,
        deleteDocument,
        attachDocumentFile,
        addDocumentWithFile,
        addEmergencyContact,
        updateEmergencyContact,
        deleteEmergencyContact,
        toggleTrustedContactVaultAccess,
        toggleOfflineDocType,
        addSharedAccess,
        revokeSharedAccess,
        refreshSharedWithMe,
        refreshVaultSettings,
        updateEmergencyAccessConfig,
        clearEmergencyAccessConfig,
        updateSecuritySettings,
        offlineCryptoSupported,
        offlineEmergencyMeta,
        unlockedOfflineEmergency,
        isOfflineVaultUnlocked: Boolean(unlockedOfflineEmergency),
        offlineSyncConflict,
        enableOfflineEmergency,
        unlockOfflineEmergencyVault,
        lockOfflineEmergencyVault,
        syncOfflineEmergencyNow,
        queueOfflineEmergencyUpdate,
        disableAndEraseOfflineEmergency,
        resolveOfflineSyncConflict,
      }}
    >
      {children}
    </VaultContext.Provider>
  );
};

export const useVault = () => {
  const context = useContext(VaultContext);
  if (!context) throw new Error('useVault must be used within VaultProvider');
  return context;
};
