import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Globe,
  Loader2,
  Lock,
  Plus,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { Trip } from '../../types';
import { useTrips } from '../../context/TripsContext';
import { useToast } from '../../context/ToastContext';
import { uploadMediaBatch, resolveImageUrl } from '../../lib/media';
import { sanitizeItinerary, ItineraryDayInput } from '../../lib/itinerary';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { SafeImage } from '../common/SafeImage';
import { DeleteTripModal } from './DeleteTripModal';
import {
  TripRulesEditor,
  DEFAULT_TRIP_RULES,
  normalizeTripRules,
} from './TripRulesEditor';

export interface EditTripModalProps {
  isOpen: boolean;
  onClose: () => void;
  trip: Trip;
  onSaved?: (updates: Partial<Trip>) => void;
  onDeleted?: () => void;
}

const INTEREST_OPTIONS = [
  'Adventure',
  'Nature',
  'Culture',
  'Food',
  'Beaches',
  'Mountains',
  'Cities',
  'Photography',
];

export const EditTripModal: React.FC<EditTripModalProps> = ({
  isOpen,
  onClose,
  trip,
  onSaved,
  onDeleted,
}) => {
  const { updateTripDetails, refreshTrips } = useTrips();
  const { success, error: toastError } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);

  const [name, setName] = useState(trip.name || '');
  const [destination, setDestination] = useState(trip.destination || '');
  const [startCity, setStartCity] = useState(trip.startCity || '');
  const [startDate, setStartDate] = useState(trip.startDate || '');
  const [endDate, setEndDate] = useState(trip.endDate || '');
  const [durationDays, setDurationDays] = useState(String(trip.durationDays || 1));
  const [budgetPerPerson, setBudgetPerPerson] = useState(String(trip.budgetPerPerson ?? 0));
  const [maxMembers, setMaxMembers] = useState(String(trip.maxMembers || 6));
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>(
    trip.difficulty || 'medium'
  );
  const [roomType, setRoomType] = useState<'public' | 'private'>(trip.roomType || 'public');
  const [description, setDescription] = useState(trip.description || '');
  const [preferences, setPreferences] = useState<string[]>(trip.preferences || []);
  const [rules, setRules] = useState<string[]>(
    Array.isArray(trip.rules) && trip.rules.length > 0 ? trip.rules : DEFAULT_TRIP_RULES
  );
  const [itineraryDays, setItineraryDays] = useState<ItineraryDayInput[]>(
    Array.isArray(trip.itinerary) && trip.itinerary.length > 0
      ? trip.itinerary.map((d, idx) => ({ day: idx + 1, title: d.title || '', desc: d.desc || '' }))
      : []
  );
  const [photos, setPhotos] = useState<string[]>([]);
  const [coverUrl, setCoverUrl] = useState('');
  const [customPhotoUrl, setCustomPhotoUrl] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setName(trip.name || '');
    setDestination(trip.destination || '');
    setStartCity(trip.startCity || '');
    setStartDate(trip.startDate || '');
    setEndDate(trip.endDate || '');
    setDurationDays(String(trip.durationDays || 1));
    setBudgetPerPerson(String(trip.budgetPerPerson ?? 0));
    setMaxMembers(String(trip.maxMembers || 6));
    setDifficulty(trip.difficulty || 'medium');
    setRoomType(trip.roomType || 'public');
    setDescription(trip.description || '');
    setPreferences(Array.isArray(trip.preferences) ? trip.preferences : []);
    setRules(
      Array.isArray(trip.rules) && trip.rules.length > 0 ? trip.rules : DEFAULT_TRIP_RULES
    );
    setItineraryDays(
      Array.isArray(trip.itinerary) && trip.itinerary.length > 0
        ? trip.itinerary.map((d, idx) => ({
            day: idx + 1,
            title: d.title || '',
            desc: d.desc || '',
          }))
        : []
    );

    const existingPhotos = Array.from(
      new Set([trip.coverImageUrl, ...(trip.galleryImages || [])].filter(Boolean))
    );
    setPhotos(existingPhotos);
    setCoverUrl(trip.coverImageUrl || existingPhotos[0] || '');
    setCustomPhotoUrl('');
  }, [isOpen, trip]);

  const minAllowedSeats = Math.max(2, (trip.members || []).length || 1);

  const togglePreference = (pref: string) => {
    setPreferences((prev) =>
      prev.includes(pref) ? prev.filter((p) => p !== pref) : [...prev, pref]
    );
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (fileList.length === 0) return;

    const imageFiles = fileList.filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      toastError('Please select valid image files (JPG, PNG, WebP).', 'Invalid Image');
      return;
    }

    setIsUploading(true);
    try {
      const uploaded = await uploadMediaBatch(imageFiles, {
        concurrency: 3,
        allowDataUrlFallback: false,
      });

      if (uploaded.length > 0) {
        setPhotos((prev) => Array.from(new Set([...uploaded, ...prev])));
        // Promote newly uploaded photo as cover so broken/stale thumbnails heal immediately
        setCoverUrl(uploaded[0]);
        success(
          `${uploaded.length} photo${uploaded.length > 1 ? 's' : ''} uploaded persistently.`,
          'Photos Added'
        );
      } else {
        toastError('Failed to upload image. Please try again.');
      }
    } catch (err: any) {
      toastError(err?.message || 'Failed to upload image. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleAddImageUrl = () => {
    const trimmed = customPhotoUrl.trim();
    if (!trimmed) return;
    const normalized = resolveImageUrl(trimmed) || trimmed;
    setPhotos((prev) => Array.from(new Set([normalized, ...prev])));
    setCoverUrl(normalized);
    setCustomPhotoUrl('');
  };

  const handleRemovePhoto = (targetUrl: string) => {
    const remaining = photos.filter((p) => p !== targetUrl);
    setPhotos(remaining);
    if (coverUrl === targetUrl) {
      setCoverUrl(remaining[0] || '');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toastError('Trip name is required.');
      return;
    }
    if (!destination.trim()) {
      toastError('Destination is required.');
      return;
    }
    const parsedSeats = Math.max(minAllowedSeats, parseInt(maxMembers, 10) || minAllowedSeats);
    const parsedDuration = Math.max(1, parseInt(durationDays, 10) || 1);
    const parsedBudget = Math.max(0, parseInt(budgetPerPerson, 10) || 0);

    const activeCover = (coverUrl || photos[0] || '').trim();
    const orderedGallery = activeCover
      ? Array.from(new Set([activeCover, ...photos]))
      : [...photos];

    const cleanedItinerary = sanitizeItinerary(itineraryDays);
    const cleanedRules = normalizeTripRules(rules);

    const updates: Partial<Trip> = {
      name: name.trim(),
      destination: destination.trim(),
      startCity: startCity.trim() || trip.startCity,
      startDate: startDate.trim() || trip.startDate,
      endDate: endDate.trim() || trip.endDate,
      durationDays: parsedDuration,
      budgetPerPerson: parsedBudget,
      maxMembers: parsedSeats,
      difficulty,
      roomType,
      description: description.trim() || trip.description,
      preferences,
      highlights: preferences,
      rules: cleanedRules,
      coverImageUrl: activeCover,
      galleryImages: orderedGallery,
      itinerary: cleanedItinerary,
    };

    setIsSaving(true);
    try {
      await updateTripDetails(trip.id, updates);
      await refreshTrips();
      onSaved?.(updates);
      success('Trip details & photos updated successfully!', 'Trip Updated');
      onClose();
    } catch (err: any) {
      toastError(err?.message || 'Failed to update trip. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Edit Trip & Photos"
      description="Update trip details, itinerary basics, visibility, and cover/gallery photos."
      maxWidth="2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5 pt-1 text-left">
        {/* Photos & Cover Manager */}
        <div className="p-4 rounded-2xl bg-light-bg/60 border border-border space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-text flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-primary" />
                <span>Trip Cover &amp; Gallery Photos ({photos.length})</span>
              </h4>
              <p className="text-[11px] text-text-muted mt-0.5">
                Upload a persistent image file so it displays reliably everywhere on TripzoBox.
              </p>
            </div>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                onChange={handlePhotoUpload}
                className="hidden"
              />
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
                icon={
                  isUploading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )
                }
                className="text-xs font-semibold"
              >
                {isUploading ? 'Uploading...' : 'Upload Photo'}
              </Button>
            </div>
          </div>

          <div className="flex gap-2">
            <input
              type="url"
              value={customPhotoUrl}
              onChange={(e) => setCustomPhotoUrl(e.target.value)}
              placeholder="Or paste an image URL..."
              className="flex-1 min-w-0 text-xs font-medium bg-white border border-border rounded-xl px-3 py-2 outline-none focus:border-primary"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleAddImageUrl}
              icon={<Plus className="w-3.5 h-3.5" />}
              className="text-xs shrink-0"
            >
              Add URL
            </Button>
          </div>

          {photos.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {photos.map((url, idx) => {
                const isCover = coverUrl === url;
                return (
                  <div
                    key={`${url}-${idx}`}
                    className={`relative rounded-xl overflow-hidden border bg-white ${
                      isCover ? 'border-primary ring-2 ring-primary/25' : 'border-border'
                    }`}
                  >
                    <div className="aspect-video w-full bg-gray-100">
                      <SafeImage
                        src={url}
                        alt={`Trip photo ${idx + 1}`}
                        containerClassName="w-full h-full"
                        className="w-full h-full object-cover"
                        fallback={
                          <div className="w-full h-full flex flex-col items-center justify-center p-2 bg-amber-50 text-amber-800 text-center">
                            <Camera className="w-4 h-4 mb-1" />
                            <span className="text-[10px] font-semibold">Unavailable — upload new</span>
                          </div>
                        }
                      />
                    </div>
                    <div className="p-2 flex items-center justify-between gap-1 bg-white">
                      {isCover ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                          <Star className="w-3 h-3 fill-emerald-600 text-emerald-600" />
                          Cover
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setCoverUrl(url)}
                          className="text-[10px] font-semibold text-primary hover:underline cursor-pointer"
                        >
                          Set as Cover
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(url)}
                        className="p-1.5 rounded-lg text-text-muted hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                        aria-label="Remove photo"
                        title="Remove photo"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-4 rounded-xl border border-dashed border-border bg-white text-center text-xs text-text-muted">
              No photos added yet. Click <strong>Upload Photo</strong> above to add a cover photo.
            </div>
          )}
        </div>

        {/* Basic Trip Details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-text uppercase tracking-wider mb-1">
              Trip Name *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full text-sm border border-border rounded-xl px-3.5 py-2 outline-none focus:border-primary"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-text uppercase tracking-wider mb-1">
              Destination *
            </label>
            <input
              type="text"
              required
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              className="w-full text-sm border border-border rounded-xl px-3.5 py-2 outline-none focus:border-primary"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-text uppercase tracking-wider mb-1">
              Starting City *
            </label>
            <input
              type="text"
              required
              value={startCity}
              onChange={(e) => setStartCity(e.target.value)}
              className="w-full text-sm border border-border rounded-xl px-3.5 py-2 outline-none focus:border-primary"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-text uppercase tracking-wider mb-1">
                Start Date
              </label>
              <input
                type="text"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full text-xs sm:text-sm border border-border rounded-xl px-3 py-2 outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-text uppercase tracking-wider mb-1">
                End Date
              </label>
              <input
                type="text"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full text-xs sm:text-sm border border-border rounded-xl px-3 py-2 outline-none focus:border-primary"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 min-[420px]:grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] font-bold text-text uppercase tracking-wider mb-1">
                Days
              </label>
              <input
                type="number"
                min={1}
                value={durationDays}
                onChange={(e) => setDurationDays(e.target.value)}
                className="w-full text-sm border border-border rounded-xl px-3 py-2 outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-text uppercase tracking-wider mb-1">
                Budget (₹)
              </label>
              <input
                type="number"
                min={0}
                value={budgetPerPerson}
                onChange={(e) => setBudgetPerPerson(e.target.value)}
                className="w-full text-sm border border-border rounded-xl px-3 py-2 outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-text uppercase tracking-wider mb-1">
                Max Seats
              </label>
              <input
                type="number"
                min={minAllowedSeats}
                value={maxMembers}
                onChange={(e) => setMaxMembers(e.target.value)}
                className="w-full text-sm border border-border rounded-xl px-3 py-2 outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-text uppercase tracking-wider mb-1">
                Difficulty
              </label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as 'easy' | 'medium' | 'hard')}
                className="w-full text-sm border border-border rounded-xl px-3 py-2 bg-white outline-none focus:border-primary"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-text uppercase tracking-wider mb-1">
                Visibility
              </label>
              <button
                type="button"
                onClick={() => setRoomType((prev) => (prev === 'public' ? 'private' : 'public'))}
                className={`w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                  roomType === 'public'
                    ? 'bg-emerald-50 border-primary text-primary'
                    : 'bg-amber-50 border-amber-400 text-amber-800'
                }`}
              >
                {roomType === 'public' ? (
                  <>
                    <Globe className="w-3.5 h-3.5" />
                    <span>Public</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>Private</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Description */}
        <div>
          <label className="block text-xs font-bold text-text uppercase tracking-wider mb-1">
            Trip Description
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full text-sm border border-border rounded-xl p-3 outline-none focus:border-primary resize-y"
          />
        </div>

        {/* Day-by-Day Plan Editor */}
        <div className="p-4 rounded-2xl bg-light-bg/60 border border-border space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-text">
                Day-by-Day Plan ({itineraryDays.length})
              </h4>
              <p className="text-[11px] text-text-muted mt-0.5">
                Write your exact daily itinerary for travellers.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setItineraryDays((prev) => [
                  ...prev,
                  { day: prev.length + 1, title: '', desc: '' },
                ])
              }
              icon={<Plus className="w-3.5 h-3.5" />}
              className="text-xs shrink-0"
            >
              Add Day
            </Button>
          </div>

          {itineraryDays.length === 0 ? (
            <p className="text-xs text-text-muted bg-white border border-dashed border-border rounded-xl p-3 text-center">
              No days added yet. Click <strong>Add Day</strong> to write your Day-by-Day Plan.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {itineraryDays.map((dayItem, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-white border border-border space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-primary">Day {idx + 1}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setItineraryDays((prev) =>
                          prev
                            .filter((_, i) => i !== idx)
                            .map((d, i) => ({ ...d, day: i + 1 }))
                        )
                      }
                      className="text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                  <input
                    type="text"
                    value={dayItem.title}
                    onChange={(e) => {
                      const value = e.target.value;
                      setItineraryDays((prev) =>
                        prev.map((d, i) => (i === idx ? { ...d, title: value } : d))
                      );
                    }}
                    placeholder={`Day ${idx + 1} title (e.g. Covai to Ooty Resort)`}
                    className="w-full text-xs font-semibold border border-border rounded-lg px-2.5 py-1.5 outline-none focus:border-primary"
                  />
                  <textarea
                    rows={2}
                    value={dayItem.desc}
                    onChange={(e) => {
                      const value = e.target.value;
                      setItineraryDays((prev) =>
                        prev.map((d, i) => (i === idx ? { ...d, desc: value } : d))
                      );
                    }}
                    placeholder="Planned stops, activities, and timings..."
                    className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 outline-none focus:border-primary resize-y"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Interests / Preferences */}
        <div>
          <label className="block text-xs font-bold text-text uppercase tracking-wider mb-2">
            Trip Highlights &amp; Preferences
          </label>
          <div className="flex flex-wrap gap-2">
            {INTEREST_OPTIONS.map((opt) => {
              const selected = preferences.includes(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => togglePreference(opt)}
                  className={`inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-full border transition-all cursor-pointer ${
                    selected
                      ? 'bg-primary text-white border-primary'
                      : 'bg-white text-text-muted border-border hover:text-text'
                  }`}
                >
                  {selected && <Check className="w-3 h-3" />}
                  <span>{opt}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Trip Rules Editor */}
        <div className="p-4 rounded-2xl bg-light-bg/60 border border-border space-y-2.5">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-text">
              Trip Rules ({normalizeTripRules(rules).length})
            </h4>
            <p className="text-[11px] text-text-muted mt-0.5">
              Customize group expectations shown on your trip page.
            </p>
          </div>
          <TripRulesEditor rules={rules} onChange={setRules} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-border">
          <button
            type="button"
            disabled={isSaving}
            onClick={() => setIsDeleteConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Trip</span>
          </button>
          <div className="flex items-center gap-2.5 ml-auto">
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={isSaving || isUploading}
            icon={
              isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4 text-accent" />
              )
            }
            className="px-5 font-bold"
          >
            {isSaving ? 'Saving Changes...' : 'Save Trip Changes'}
          </Button>
          </div>
        </div>
      </form>
    </Modal>

    <DeleteTripModal
      isOpen={isDeleteConfirmOpen}
      onClose={() => setIsDeleteConfirmOpen(false)}
      trip={trip}
      onDeleted={() => {
        onClose();
        onDeleted?.();
      }}
    />
    </>
  );
};
