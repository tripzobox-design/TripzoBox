import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  PhoneCall,
  ShieldAlert,
  Send,
  CheckCircle2,
  Lock,
  Navigation,
  Mail,
  MessageSquare,
  MapPin,
} from 'lucide-react';
import { safetyApi } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';

interface EmergencyAssistanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  tripId?: string;
  tripTitle?: string;
}

interface EmergencyShareResponse {
  tripId?: string | null;
  savedContact?: {
    phone?: string;
    email?: string;
  };
  sharedWith?: string;
  locationSharingActive?: boolean;
  locationUrl?: string | null;
  delivery?: {
    email?: { attempted?: boolean; sent?: boolean; simulated?: boolean; error?: string };
    sms?: { attempted?: boolean; sent?: boolean; simulated?: boolean; status?: string; error?: string };
  };
  message?: string;
}

export const EmergencyAssistanceModal: React.FC<EmergencyAssistanceModalProps> = ({
  isOpen,
  onClose,
  tripId,
  tripTitle,
}) => {
  const { user, isLoggedIn, refreshUser } = useAuth();
  const { success, error, info } = useToast();
  const [contactPhone, setContactPhone] = useState(user?.emergencyContact?.phone || '');
  const [contactEmail, setContactEmail] = useState(user?.emergencyContact?.email || '');
  const [shareLocationConsent, setShareLocationConsent] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareSuccess, setShareSuccess] = useState(false);
  const [dispatchResult, setDispatchResult] = useState<EmergencyShareResponse | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setContactPhone(user?.emergencyContact?.phone || '');
      setContactEmail(user?.emergencyContact?.email || '');
      setShareSuccess(false);
      setDispatchResult(null);
      setSharing(false);
    }
  }, [isOpen, user?.emergencyContact?.phone, user?.emergencyContact?.email]);

  if (!isOpen) return null;

  const captureDeviceLocation = async (): Promise<{
    coords?: { lat: number; lng: number };
    failed: boolean;
  }> => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return { failed: true };
    }
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 4500,
          maximumAge: 60000,
        });
      });
      return {
        coords: {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        },
        failed: false,
      };
    } catch {
      return { failed: true };
    }
  };

  const handleShare = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!isLoggedIn) {
      error('Please sign in first to save & share emergency info with your trusted contacts.');
      return;
    }

    const cleanPhone = contactPhone.trim();
    const cleanEmail = contactEmail.trim();

    if (!cleanPhone && !cleanEmail) {
      error('Please provide either an emergency phone number or email address.');
      return;
    }

    if (cleanPhone && cleanPhone.replace(/\D/g, '').length < 7) {
      error('Please enter a valid emergency phone number.');
      return;
    }

    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      error('Please enter a valid emergency email address.');
      return;
    }

    setSharing(true);
    try {
      let location: { lat: number; lng: number } | undefined;
      let locationFailed = false;

      if (shareLocationConsent) {
        const loc = await captureDeviceLocation();
        location = loc.coords;
        locationFailed = loc.failed;
      }

      const res = await safetyApi.shareTripWithEmergencyContact({
        tripId,
        contactPhone: cleanPhone,
        contactEmail: cleanEmail,
        shareLocationConsent,
        location,
      });

      await refreshUser();

      setDispatchResult(res);
      setShareSuccess(true);
      success(res?.message || 'Emergency info saved and dispatched to your contact!');

      if (locationFailed) {
        info('Device location permission was unavailable; itinerary was shared without live GPS coordinates.');
      }
    } catch (err: any) {
      error(err?.response?.data?.message || err?.message || 'Failed to save or dispatch emergency info');
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl border border-gray-100 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-red-100 bg-red-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-red-500 text-white flex items-center justify-center shadow-sm shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-gray-900 truncate">
                Emergency & Safety Assistance
              </h3>
              <p className="text-xs text-red-600 font-medium truncate">
                Quick Access Help & Itinerary Sharing
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 text-sm">
          {/* Quick Helplines */}
          <div>
            <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2.5">
              Official Indian Emergency Helplines
            </h4>
            <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
              <a
                href="tel:112"
                className="flex items-center justify-between p-2.5 sm:p-3 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl transition-colors group min-w-0"
              >
                <div className="min-w-0">
                  <div className="font-bold text-red-900 text-sm sm:text-base">112</div>
                  <div className="text-[11px] sm:text-xs text-red-700 truncate">All-in-One Emergency</div>
                </div>
                <PhoneCall className="w-4 h-4 text-red-600 group-hover:scale-110 transition-transform shrink-0 ml-1" />
              </a>

              <a
                href="tel:100"
                className="flex items-center justify-between p-2.5 sm:p-3 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl transition-colors group min-w-0"
              >
                <div className="min-w-0">
                  <div className="font-bold text-blue-900 text-sm sm:text-base">100</div>
                  <div className="text-[11px] sm:text-xs text-blue-700 truncate">Police Helpline</div>
                </div>
                <PhoneCall className="w-4 h-4 text-blue-600 group-hover:scale-110 transition-transform shrink-0 ml-1" />
              </a>

              <a
                href="tel:108"
                className="flex items-center justify-between p-2.5 sm:p-3 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors group min-w-0"
              >
                <div className="min-w-0">
                  <div className="font-bold text-emerald-900 text-sm sm:text-base">108</div>
                  <div className="text-[11px] sm:text-xs text-emerald-700 truncate">Ambulance / Medical</div>
                </div>
                <PhoneCall className="w-4 h-4 text-emerald-600 group-hover:scale-110 transition-transform shrink-0 ml-1" />
              </a>

              <a
                href="tel:1091"
                className="flex items-center justify-between p-2.5 sm:p-3 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-xl transition-colors group min-w-0"
              >
                <div className="min-w-0">
                  <div className="font-bold text-purple-900 text-sm sm:text-base">1091 / 181</div>
                  <div className="text-[11px] sm:text-xs text-purple-700 truncate">Women Helpline</div>
                </div>
                <PhoneCall className="w-4 h-4 text-purple-600 group-hover:scale-110 transition-transform shrink-0 ml-1" />
              </a>
            </div>
          </div>

          {/* Share Itinerary & Save Contact Section */}
          <div className="border-t border-gray-100 pt-4 sm:pt-5">
            <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
              Share Trip With Trusted Contact
            </h4>
            <p className="text-xs text-gray-600 mb-3">
              Save your emergency contact details and keep family informed about your itinerary and plans.
            </p>

            {shareSuccess ? (
              <div className="space-y-3">
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2.5 text-emerald-900">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="text-xs space-y-1 min-w-0">
                      <span className="font-bold block text-sm text-emerald-950">
                        Emergency info saved & processed!
                      </span>
                      <p className="text-emerald-800 leading-relaxed">
                        {dispatchResult?.message ||
                          'Your trusted contact has been saved to your profile and trip details were shared.'}
                      </p>
                    </div>
                  </div>

                  {/* Delivery breakdown badges */}
                  <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                    {dispatchResult?.delivery?.email?.attempted && (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-medium border ${dispatchResult.delivery.email.sent
                          ? 'bg-white border-emerald-200 text-emerald-800'
                          : 'bg-red-50 border-red-200 text-red-700'
                          }`}
                      >
                        <Mail className="w-3 h-3" />
                        {dispatchResult.delivery.email.sent
                          ? dispatchResult.delivery.email.simulated
                            ? 'Email Prepared (Dev)'
                            : 'Email Sent'
                          : 'Email Failed'}
                      </span>
                    )}
                    {dispatchResult?.delivery?.sms?.attempted && (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-medium border ${dispatchResult.delivery.sms.sent
                          ? 'bg-white border-emerald-200 text-emerald-800'
                          : 'bg-amber-50 border-amber-200 text-amber-800'
                          }`}
                      >
                        <MessageSquare className="w-3 h-3" />
                        {dispatchResult.delivery.sms.sent
                          ? dispatchResult.delivery.sms.simulated
                            ? 'SMS Logged (Dev)'
                            : 'SMS Dispatched'
                          : 'Phone Saved (SMS Gateway Inactive)'}
                      </span>
                    )}
                    {dispatchResult?.locationUrl && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-medium bg-white border border-emerald-200 text-emerald-800">
                        <MapPin className="w-3 h-3" />
                        Location Pin Attached
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShareSuccess(false)}
                    className="px-3.5 py-2 text-xs font-semibold text-primary hover:bg-primary-light rounded-xl border border-primary/30 transition-colors cursor-pointer"
                  >
                    Edit / Send Again
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 bg-primary hover:bg-primary-hover text-white text-xs font-semibold rounded-xl shadow-sm transition-colors cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleShare} className="space-y-3.5">
                {tripTitle && (
                  <div className="text-xs text-gray-700 bg-gray-50 px-3 py-2 rounded-lg border border-gray-200">
                    <span className="text-gray-500">Selected Trip:</span>{' '}
                    <span className="font-medium text-gray-900">{tripTitle}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Emergency Phone Number
                  </label>
                  <input
                    type="tel"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full px-3.5 py-2 text-sm border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Emergency Email (Optional)
                  </label>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="trustedperson@example.com"
                    className="w-full px-3.5 py-2 text-sm border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-colors"
                  />
                </div>

                {/* Consent checkbox for location */}
                <label className="flex items-start gap-2.5 p-3 bg-gray-50 border border-gray-200 rounded-xl cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shareLocationConsent}
                    onChange={(e) => setShareLocationConsent(e.target.checked)}
                    className="w-4 h-4 accent-primary text-primary border-gray-300 rounded focus:ring-primary mt-0.5 shrink-0 cursor-pointer"
                  />
                  <div className="text-xs text-gray-700">
                    <span className="font-semibold flex items-center gap-1 text-gray-900">
                      <Navigation className="w-3.5 h-3.5 text-primary inline shrink-0" /> Include Current Location Link
                    </span>
                    I explicitly consent to attach my device location with this dispatch. TripzoBox does not continuously track you without your permission.
                  </div>
                </label>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 text-xs sm:text-sm font-medium text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 rounded-xl transition-colors cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={sharing || (!contactPhone.trim() && !contactEmail.trim())}
                    className="px-4 py-2.5 bg-primary hover:bg-primary-hover text-white text-xs sm:text-sm font-semibold rounded-xl shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {sharing
                        ? 'Saving & Sending...'
                        : tripId
                          ? 'Save & Send Itinerary'
                          : 'Save Emergency Info'}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Privacy Note */}
          <div className="p-3 bg-gray-50 border border-gray-200/80 rounded-xl flex items-center gap-2 text-[11px] text-gray-500">
            <Lock className="w-3.5 h-3.5 shrink-0 text-gray-400" />
            <span>Emergency alerts are strictly encrypted and only shared with designated contacts.</span>
          </div>
        </div>
      </div>
    </div>
  );
};
