import { Router } from 'express';
import {
  getDocuments,
  createDocument,
  updateDocument,
  deleteDocument,
  requestDocumentOtp,
  verifyDocumentOtp,
  getEmergencyContacts,
  createEmergencyContact,
  updateEmergencyContact,
  deleteEmergencyContact,
  getTrustedContacts,
  toggleTrustedContactAccess,
  getSharedAccessRecords,
  createSharedAccess,
  revokeSharedAccess,
  getSharedWithMeDocuments,
  searchEligibleContacts,
  getVaultSettings,
  updateEmergencyConfig,
  clearEmergencyConfig,
  updateSecuritySettings,
} from '../controllers/vaultController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth);

// Documents
router.get('/documents', getDocuments);
router.post('/documents', createDocument);
router.post('/documents/request-otp', requestDocumentOtp);
router.post('/documents/verify-otp', verifyDocumentOtp);
router.put('/documents/:id', updateDocument);
router.delete('/documents/:id', deleteDocument);

// Emergency Contacts
router.get('/emergency-contacts', getEmergencyContacts);
router.post('/emergency-contacts', createEmergencyContact);
router.put('/emergency-contacts/:id', updateEmergencyContact);
router.delete('/emergency-contacts/:id', deleteEmergencyContact);

// Trusted Contacts
router.get('/trusted-contacts', getTrustedContacts);
router.put('/trusted-contacts/:id/toggle', toggleTrustedContactAccess);

// Eligible Contacts Lookup
router.get('/contacts/search', searchEligibleContacts);

// Shared Access
router.get('/shared-access', getSharedAccessRecords);
router.post('/shared-access', createSharedAccess);
router.delete('/shared-access/:id', revokeSharedAccess);
router.get('/shared-with-me', getSharedWithMeDocuments);

// Vault Security & Emergency Configuration
router.get('/settings', getVaultSettings);
router.put('/emergency-config', updateEmergencyConfig);
router.delete('/emergency-config', clearEmergencyConfig);
router.put('/security-settings', updateSecuritySettings);

export default router;

