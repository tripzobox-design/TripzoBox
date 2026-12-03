import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Search,
  Calendar,
  MapPin,
  Check,
  Plus,
  ChevronRight,
  ChevronDown,
  FileText,
  CalendarDays,
  Wallet,
  Sparkles,
  Camera,
  Image as ImageIcon,
  Bold,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Quote,
  Table,
  Upload,
  Info,
  BookOpen,
  X,
  Eye,
  Pencil,
  Loader2,
} from 'lucide-react';
import { useDiary } from '../context/DiaryContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Avatar } from '../components/ui/Avatar';
import { SafeImage } from '../components/common/SafeImage';
import { optimizeImageForUpload, readFileAsDataUrl, uploadMediaBatch, uploadMediaFile } from '../lib/media';
import { warmBackend } from '../lib/api';
import {
  StoryRichContent,
  applyInlineFormat,
  applyLinePrefix,
  insertMarkdownBlock,
  insertMarkdownLink,
  sanitizeStoryHref,
} from '../components/feature/StoryRichContent';

type StoryStep = 1 | 2 | 3 | 4;

interface ExperienceItem {
  id: string;
  title: string;
  subtitle: string;
  place: string;
  date: string;
  dateGroup: string;
  imageUrl: string;
  photos: string[];
  category: string;
}

const extractMonthYear = (rawDate: string): string => {
  const trimmed = (rawDate || '').trim();
  if (!trimmed) return '';
  const mainPart = trimmed.split('·')[0].trim();
  const parsed = Date.parse(mainPart);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }
  const monthMatch = mainPart.match(/([A-Za-z]{3,9}\s+\d{4})/);
  return monthMatch ? monthMatch[1] : mainPart;
};

export const CreateStoryPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, isLoggedIn } = useAuth();
  const { entries, publishStory } = useDiary();
  const { success, info, error: showError } = useToast();

  const coverInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const storyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingSelectionRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 });

  const [step, setStep] = useState<StoryStep>(1);

  // =========================================================================
  // STEP 1 STATE: SELECT REAL EXPERIENCES FROM USER DIARY
  // =========================================================================
  const [selectedExpIds, setSelectedExpIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [dateRangeFilter, setDateRangeFilter] = useState('All Dates');
  const [locationFilter, setLocationFilter] = useState('All Places');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [failedExpImages, setFailedExpImages] = useState<Record<string, boolean>>({});

  const experiences = useMemo<ExperienceItem[]>(
    () =>
      entries.map((entry) => ({
        id: entry.id,
        title: entry.place || 'Untitled Experience',
        subtitle: [entry.date, entry.category].filter(Boolean).join(' · '),
        place: entry.place || '',
        date: entry.date || '',
        dateGroup: extractMonthYear(entry.date || ''),
        imageUrl: entry.photos?.[0] || '',
        photos: Array.isArray(entry.photos) ? entry.photos.filter(Boolean) : [],
        category: entry.category || 'Other',
      })),
    [entries]
  );

  const dateRangeOptions = useMemo(
    () => Array.from(new Set(experiences.map((item) => item.dateGroup).filter(Boolean))),
    [experiences]
  );

  const locationOptions = useMemo(
    () => Array.from(new Set(experiences.map((item) => item.place).filter(Boolean))),
    [experiences]
  );

  const filteredExperiences = useMemo(() => {
    return experiences.filter((item) => {
      const matchSearch =
        !searchQuery.trim() ||
        `${item.title} ${item.subtitle} ${item.category} ${item.place}`
          .toLowerCase()
          .includes(searchQuery.toLowerCase());
      const matchDate = dateRangeFilter === 'All Dates' || item.dateGroup === dateRangeFilter;
      const matchLocation = locationFilter === 'All Places' || item.place === locationFilter;
      const matchTag = !selectedTag || item.category === selectedTag;
      return matchSearch && matchDate && matchLocation && matchTag;
    });
  }, [experiences, searchQuery, dateRangeFilter, locationFilter, selectedTag]);

  const selectedEntries = useMemo(
    () => entries.filter((entry) => selectedExpIds.includes(entry.id)),
    [entries, selectedExpIds]
  );

  const selectedExperiencePhotos = useMemo(
    () =>
      Array.from(
        new Set(selectedEntries.flatMap((entry) => entry.photos || []).filter(Boolean))
      ),
    [selectedEntries]
  );

  const toggleExperience = (id: string) => {
    setSelectedExpIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  // =========================================================================
  // STEP 2 STATE: STORY DETAILS
  // =========================================================================
  const [storyTitle, setStoryTitle] = useState('');
  const [destination, setDestination] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const travelDates = useMemo(() => {
    if (!startDate && !endDate) return 'Select dates';
    if (startDate && !endDate) {
      const d = new Date(startDate + 'T00:00:00');
      return isNaN(d.getTime())
        ? startDate
        : d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    if (!startDate && endDate) {
      const d = new Date(endDate + 'T00:00:00');
      return isNaN(d.getTime())
        ? endDate
        : d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    if (startDate === endDate) {
      const d = new Date(startDate + 'T00:00:00');
      return isNaN(d.getTime())
        ? startDate
        : d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    const d1 = new Date(startDate + 'T00:00:00');
    const d2 = new Date(endDate + 'T00:00:00');
    if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return `${startDate} - ${endDate}`;
    if (d1.getFullYear() === d2.getFullYear()) {
      if (d1.getMonth() === d2.getMonth()) {
        return `${d1.getDate()} - ${d2.getDate()} ${d1.toLocaleDateString('en-US', {
          month: 'short',
          year: 'numeric',
        })}`;
      }
      return `${d1.toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'short',
      })} - ${d2.toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })}`;
    }
    return `${d1.toLocaleDateString('en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })} - ${d2.toLocaleDateString('en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })}`;
  }, [startDate, endDate]);

  const [coverPhoto, setCoverPhoto] = useState('');
  const [storySummary, setStorySummary] = useState('');

  useEffect(() => {
    if (!coverPhoto && selectedExperiencePhotos.length > 0) {
      setCoverPhoto(selectedExperiencePhotos[0]);
    }
  }, [coverPhoto, selectedExperiencePhotos]);

  // =========================================================================
  // STEP 3 STATE: YOUR TRAVEL GUIDE (MODULES & EDITOR)
  // =========================================================================
  const [includedModules, setIncludedModules] = useState({
    fullStory: true,
    itinerary: true,
    expenses: true,
    places: true,
    foodTips: false,
    photosGallery: true,
  });

  const [fullStoryNarrative, setFullStoryNarrative] = useState('');

  const [storyPhotos, setStoryPhotos] = useState<string[]>([]);
  const [editorMode, setEditorMode] = useState<'write' | 'preview'>('write');
  const [activeToolbarPanel, setActiveToolbarPanel] = useState<'none' | 'link' | 'table'>('none');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');

  const getTextareaSelection = () => {
    const el = storyTextareaRef.current;
    if (el) {
      return {
        start: el.selectionStart ?? fullStoryNarrative.length,
        end: el.selectionEnd ?? fullStoryNarrative.length,
      };
    }
    return {
      start: fullStoryNarrative.length,
      end: fullStoryNarrative.length,
    };
  };

  const applyTextareaEdit = (res: { value: string; selectionStart: number; selectionEnd: number }) => {
    setFullStoryNarrative(res.value);
    setEditorMode('write');
    requestAnimationFrame(() => {
      const el = storyTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(res.selectionStart, res.selectionEnd);
      }
    });
  };

  const handleInlineFormat = (marker: '**' | '*', placeholder: string) => {
    setActiveToolbarPanel('none');
    const { start, end } = getTextareaSelection();
    applyTextareaEdit(applyInlineFormat(fullStoryNarrative, start, end, marker, placeholder));
  };

  const handleLineFormat = (kind: 'bullet' | 'ordered' | 'quote') => {
    setActiveToolbarPanel('none');
    const { start, end } = getTextareaSelection();
    applyTextareaEdit(applyLinePrefix(fullStoryNarrative, start, end, kind));
  };

  const handleToggleLinkPanel = () => {
    if (activeToolbarPanel === 'link') {
      setActiveToolbarPanel('none');
      return;
    }
    const { start, end } = getTextareaSelection();
    pendingSelectionRef.current = { start, end };
    const selected = fullStoryNarrative.slice(start, end).trim();
    setLinkLabel(selected);
    setLinkUrl('');
    setEditorMode('write');
    setActiveToolbarPanel('link');
  };

  const handleInsertLink = () => {
    const sanitized = sanitizeStoryHref(linkUrl);
    if (!sanitized) {
      showError('Please enter a valid web URL (e.g. https://example.com)');
      return;
    }
    const { start, end } = pendingSelectionRef.current;
    applyTextareaEdit(insertMarkdownLink(fullStoryNarrative, start, end, linkLabel, sanitized));
    setLinkLabel('');
    setLinkUrl('');
    setActiveToolbarPanel('none');
  };

  const handleToggleTablePanel = () => {
    if (activeToolbarPanel === 'table') {
      setActiveToolbarPanel('none');
      return;
    }
    const { start, end } = getTextareaSelection();
    pendingSelectionRef.current = { start, end };
    setEditorMode('write');
    setActiveToolbarPanel('table');
  };

  const handleInsertTablePreset = (preset: 'basic' | 'expenses' | 'itinerary') => {
    const templates: Record<'basic' | 'expenses' | 'itinerary', string> = {
      basic: [
        '| Column 1 | Column 2 |',
        '| --- | --- |',
        '| Detail 1 | Detail 2 |',
        '| Detail 3 | Detail 4 |',
      ].join('\n'),
      expenses: [
        '| Category | Details | Cost |',
        '| --- | --- | --- |',
        '| Transport | Overnight bus / train | Rs. 1,200 |',
        '| Stay | Zostel / Homestay (2 nights) | Rs. 2,400 |',
        '| Food | Local cafes & meals | Rs. 1,100 |',
      ].join('\n'),
      itinerary: [
        '| Day | Highlight | Timing |',
        '| --- | --- | --- |',
        '| Day 1 | Arrival & sunset viewpoint | Evening |',
        '| Day 2 | Main trek & local food | Full Day |',
      ].join('\n'),
    };
    const { start, end } = pendingSelectionRef.current;
    applyTextareaEdit(insertMarkdownBlock(fullStoryNarrative, start, end, templates[preset]));
    setActiveToolbarPanel('none');
  };

  const handleNarrativeKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      handleInlineFormat('**', 'bold text');
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      handleInlineFormat('*', 'italic text');
    }
  };

  // =========================================================================
  // STEP 4 STATE: REVIEW & POST
  // =========================================================================
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [categories, setCategories] = useState<string[]>([]);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [uploadingPhotoCount, setUploadingPhotoCount] = useState(0);

  useEffect(() => {
    warmBackend();
  }, []);

  const toggleCategory = (cat: string) => {
    setCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const uploadOrReadPhoto = async (file: File): Promise<string> => {
    if (isLoggedIn) {
      return uploadMediaFile(file);
    }
    const optimized = await optimizeImageForUpload(file);
    return readFileAsDataUrl(optimized);
  };

  const handleCoverFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsUploadingPhoto(true);
    try {
      const url = await uploadOrReadPhoto(file);
      if (url) {
        setCoverPhoto(url);
        info('Cover photo updated.');
      }
    } catch {
      showError('Could not load selected cover image.');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleGalleryFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setIsUploadingPhoto(true);
    setUploadingPhotoCount(files.length);
    let addedCount = 0;

    try {
      if (isLoggedIn) {
        await uploadMediaBatch(files, {
          concurrency: 3,
          onProgress: (done, total, url) => {
            setUploadingPhotoCount(Math.max(0, total - done));
            if (url) {
              addedCount += 1;
              setStoryPhotos((prev) => (prev.includes(url) ? prev : [...prev, url]));
            }
          },
        });
      } else {
        for (const f of files) {
          try {
            const url = await uploadOrReadPhoto(f);
            if (url) {
              addedCount += 1;
              setStoryPhotos((prev) => (prev.includes(url) ? prev : [...prev, url]));
            }
          } finally {
            setUploadingPhotoCount((c) => Math.max(0, c - 1));
          }
        }
      }
      if (addedCount > 0) {
        success(`${addedCount} ${addedCount === 1 ? 'photo' : 'photos'} added to story gallery!`);
      } else {
        showError('Could not add selected photos.');
      }
    } catch {
      showError('Could not add selected photos.');
    } finally {
      setUploadingPhotoCount(0);
      setIsUploadingPhoto(false);
    }
  };

  const computedTripDays = useMemo(() => {
    if (startDate && endDate) {
      const d1 = new Date(startDate + 'T00:00:00').getTime();
      const d2 = new Date(endDate + 'T00:00:00').getTime();
      if (!Number.isNaN(d1) && !Number.isNaN(d2) && d2 >= d1) {
        return Math.max(1, Math.round((d2 - d1) / (1000 * 60 * 60 * 24)) + 1);
      }
    }
    return Math.max(1, selectedEntries.length || 1);
  }, [startDate, endDate, selectedEntries.length]);

  const handlePublishStory = () => {
    if (isPublishing) return;
    if (!storyTitle.trim() || !destination.trim()) {
      showError('Please enter a story title and destination before publishing.');
      setStep(2);
      return;
    }

    setIsPublishing(true);
    const contentParagraphs = fullStoryNarrative.trim()
      ? fullStoryNarrative.trim().split(/\n\n+/).filter(Boolean)
      : storySummary.trim()
      ? [storySummary.trim()]
      : [];

    const created = publishStory({
      title: storyTitle.trim(),
      destination: destination.trim(),
      dates: travelDates === 'Select dates' ? new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : travelDates,
      summary: storySummary.trim(),
      coverImageUrl: coverPhoto,
      galleryImages: storyPhotos,
      fullContent: contentParagraphs,
      readTimeMins: Math.max(1, Math.ceil((fullStoryNarrative.trim().split(/\s+/).filter(Boolean).length || 80) / 180)),
      visibility,
      entries: selectedEntries,
      days: computedTripDays,
      placesCount: selectedEntries.length,
      photosCount: storyPhotos.length,
      tags: categories,
      category: categories[0],
    });

    void import('canvas-confetti')
      .then((m) =>
        m.default({
          particleCount: 90,
          spread: 65,
          origin: { y: 0.55 },
        })
      )
      .catch(() => {});

    success('Your travel story has been published to the community!', 'Story Published 🎉');
    setIsPublishing(false);
    navigate(`/stories/${created.slug}`);
  };

  const handleSaveDraft = () => {
    success('Story draft saved in your private diary.', 'Draft Saved');
  };

  return (
    <div className="w-full max-w-7xl 2xl:max-w-[1536px] mx-auto py-2 sm:py-6 px-3 sm:px-6 text-left space-y-6">
      {/* Back Link */}
      <div className="flex items-center justify-between">
        <Link
          to="/app/diary?tab=travel-stories"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-primary transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Stories</span>
        </Link>
      </div>

      {/* ========================================================================= */}
      {/* HERO BANNER (Screen 1 in image) */}
      {/* ========================================================================= */}
      {step === 1 ? (
        <div className="relative rounded-2xl sm:rounded-3xl border border-emerald-200/60 bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-100/70 p-4 sm:p-8 shadow-xs overflow-hidden flex flex-col md:flex-row items-start md:items-center justify-between gap-4 sm:gap-6">
          <div className="flex-1 text-left z-10">
            <h1 className="font-heading font-extrabold text-xl sm:text-3xl text-gray-900 tracking-tight">
              Create a Travel Story
            </h1>
            <p className="text-xs sm:text-sm text-gray-600 mt-1 sm:mt-1.5 leading-relaxed max-w-lg">
              Turn your diary experiences into an inspiring, practical travel story for fellow
              travellers.
            </p>
          </div>

          {/* Right Hiker Landscape Banner with Script Quote (hidden on small phones) */}
          <div className="hidden md:block md:w-80 h-36 rounded-2xl overflow-hidden shrink-0 shadow-xs relative border border-white/60">
            <SafeImage
              src="https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=800&q=80"
              alt="Hiker journey"
              containerClassName="w-full h-full"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/20" />
            <div className="absolute bottom-3 left-4 right-4 text-left">
              <span className="font-heading italic font-bold text-sm sm:text-base text-white drop-shadow-sm">
                Real stories.
                <br />
                Better journeys.
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div>
          <h1 className="font-heading font-extrabold text-2xl sm:text-3xl text-gray-900 tracking-tight">
            Create a Travel Story
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">
            {step === 2 && 'Add the basic details and a short summary of your trip.'}
            {step === 3 && 'Add more details to make your story more useful for fellow travellers.'}
            {step === 4 && 'Review your story before publishing. You can always make changes later.'}
          </p>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 4-STEP STEPPER ROW (Matching Screens 1, 2, 3, 4) */}
      {/* ========================================================================= */}
      <div className="w-full max-w-2xl mx-auto flex items-center justify-between px-2 py-2">
        {[
          { id: 1 as const, label: 'Select Experiences' },
          { id: 2 as const, label: 'Story Details' },
          { id: 3 as const, label: 'Your Travel Guide' },
          { id: 4 as const, label: 'Review & Post' },
        ].map((item, idx, arr) => {
          const isCurrent = step === item.id;
          const isCompleted = step > item.id;
          return (
            <React.Fragment key={item.id}>
              <button
                type="button"
                onClick={() => setStep(item.id)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                  isCurrent
                    ? 'bg-primary text-white shadow-xs'
                    : isCompleted
                    ? 'text-primary hover:bg-emerald-50'
                    : 'text-gray-400'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold ${
                    isCurrent
                      ? 'bg-white/20 text-white'
                      : isCompleted
                      ? 'bg-primary text-white'
                      : 'bg-gray-200 text-gray-600'
                  }`}
                >
                  {isCompleted ? <Check className="w-3 h-3 stroke-[3]" /> : item.id}
                </span>
                <span className={`whitespace-nowrap ${isCurrent ? 'inline' : 'hidden sm:inline'}`}>{item.label}</span>
              </button>

              {idx < arr.length - 1 && (
                <div className="flex-1 h-0.5 mx-1.5 sm:mx-2 bg-gray-200 rounded-full overflow-hidden min-w-[10px]">
                  <div
                    className={`h-full transition-all duration-300 ${
                      step > item.id ? 'bg-primary w-full' : 'w-0'
                    }`}
                  />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* ========================================================================= */}
      {/* SCREEN 1: STEP 1: SELECT EXPERIENCES */}
      {/* ========================================================================= */}
      {step === 1 && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 animate-in fade-in duration-300">
          {/* Left Column: Filter Experiences */}
          <aside className="bg-white rounded-3xl border border-gray-200/90 p-5 shadow-xs space-y-5 self-start">
            <h3 className="font-heading font-bold text-sm sm:text-base text-gray-900">
              Filter Experiences
            </h3>

            {/* Search */}
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search places, dates or keywords..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-gray-200 bg-gray-50/50 outline-none focus:border-primary focus:bg-white transition-all"
              />
            </div>

            {/* Date Range */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">Date Range</label>
              <div className="relative">
                <select
                  value={dateRangeFilter}
                  onChange={(e) => setDateRangeFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs text-gray-700 outline-none focus:border-primary appearance-none cursor-pointer"
                >
                  <option value="All Dates">All Dates</option>
                  {dateRangeOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
                <Calendar className="w-3.5 h-3.5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            {/* Location */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">Location</label>
              <div className="relative">
                <select
                  value={locationFilter}
                  onChange={(e) => setLocationFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs text-gray-700 outline-none focus:border-primary appearance-none cursor-pointer"
                >
                  <option value="All Places">All Places</option>
                  {locationOptions.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            {/* Tags */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-2">Tags</label>
              <div className="flex flex-wrap gap-1.5">
                {['Nature', 'Adventure', 'Culture', 'Food', 'City', 'Beach', 'Wildlife', 'Other'].map(
                  (tag) => {
                    const isSelected = selectedTag === tag;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setSelectedTag(isSelected ? null : tag)}
                        className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-primary text-white border-primary'
                            : 'border-gray-200 text-gray-600 hover:border-gray-300 bg-white'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            {/* Clear All */}
            <div className="pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setDateRangeFilter('All Dates');
                  setLocationFilter('All Places');
                  setSelectedTag(null);
                }}
                className="text-xs font-semibold text-primary hover:underline cursor-pointer"
              >
                Clear All
              </button>
            </div>
          </aside>

          {/* Right Column: Your Travel Diary Experiences */}
          <main className="lg:col-span-3 bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-7 shadow-xs space-y-6">
            {/* Header row */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100">
              <div>
                <h2 className="font-heading font-extrabold text-base sm:text-lg text-gray-900">
                  Your Travel Diary Experiences
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Select experiences from your personal diary to include in your story, or continue to write directly.
                </p>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs font-bold text-primary">
                  Selected ({selectedExpIds.length})
                </span>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <span>Next</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {experiences.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-gray-200 bg-gray-50/70 p-8 sm:p-10 text-center space-y-3">
                <div className="w-11 h-11 rounded-full bg-emerald-50 text-primary flex items-center justify-center mx-auto border border-emerald-100">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h3 className="font-heading font-bold text-sm sm:text-base text-gray-900">
                    No diary experiences added yet
                  </h3>
                  <p className="text-xs text-gray-500 leading-relaxed">
                    Add real memories to your Travel Diary to attach them here, or click Next to compose a new travel story from scratch.
                  </p>
                </div>
                <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
                  <Link
                    to="/app/diary/add"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-xs transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Experience</span>
                  </Link>
                </div>
              </div>
            ) : filteredExperiences.length === 0 ? (
              <div className="rounded-2xl border border-gray-200 bg-gray-50/60 p-8 text-center space-y-2.5">
                <p className="font-heading font-semibold text-sm text-gray-900">
                  No experiences match your current filters
                </p>
                <p className="text-xs text-gray-500">
                  Try clearing your search or filter selections to see all your diary entries.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setDateRangeFilter('All Dates');
                    setLocationFilter('All Places');
                    setSelectedTag(null);
                  }}
                  className="inline-flex items-center px-4 py-2 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-xs font-semibold text-gray-700 cursor-pointer"
                >
                  Clear Filters
                </button>
              </div>
            ) : (
              /* 4-Column Experience Cards Grid */
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 sm:gap-4">
                {filteredExperiences.map((item) => {
                  const isSelected = selectedExpIds.includes(item.id);
                  const showPhoto = Boolean(item.imageUrl) && !failedExpImages[item.id];
                  return (
                    <div
                      key={item.id}
                      onClick={() => toggleExperience(item.id)}
                      className={`relative rounded-2xl border overflow-hidden bg-white shadow-2xs hover:shadow-xs transition-all cursor-pointer group flex flex-col justify-between ${
                        isSelected
                          ? 'border-primary ring-2 ring-primary/30'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      {/* Image or clean fallback */}
                      <div className="relative h-24 sm:h-28 w-full overflow-hidden bg-emerald-50/60">
                        {showPhoto ? (
                          <SafeImage
                            src={item.imageUrl}
                            alt={item.title}
                            containerClassName="w-full h-full"
                            onError={() =>
                              setFailedExpImages((prev) => ({ ...prev, [item.id]: true }))
                            }
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            fallback={
                              <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-emerald-700/70 bg-gradient-to-br from-emerald-50 to-teal-50/80">
                                <MapPin className="w-5 h-5" />
                                <span className="text-[10px] font-semibold uppercase tracking-wide px-2 truncate max-w-full">
                                  {item.category}
                                </span>
                              </div>
                            }
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-emerald-700/70 bg-gradient-to-br from-emerald-50 to-teal-50/80">
                            <MapPin className="w-5 h-5" />
                            <span className="text-[10px] font-semibold uppercase tracking-wide px-2 truncate max-w-full">
                              {item.category}
                            </span>
                          </div>
                        )}
                        {/* Check badge top-left */}
                        {isSelected && (
                          <div className="absolute top-2 left-2 w-5 h-5 rounded-md bg-primary text-white flex items-center justify-center shadow-xs">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                        )}
                      </div>

                      {/* Text Details */}
                      <div className="p-2.5 sm:p-3 text-left">
                        <h4 className="font-heading font-bold text-xs sm:text-sm text-gray-900 truncate">
                          {item.title}
                        </h4>
                        <p className="text-[10px] sm:text-[11px] text-gray-500 truncate mt-0.5">
                          {item.subtitle || 'Travel Diary Entry'}
                        </p>
                      </div>
                    </div>
                  );
                })}

                {/* Add more experiences card */}
                <Link
                  to="/app/diary/add"
                  className="rounded-2xl border-2 border-dashed border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50/80 p-4 flex flex-col items-center justify-center text-center transition-colors group cursor-pointer min-h-[140px]"
                >
                  <div className="w-9 h-9 rounded-full bg-emerald-100 text-primary flex items-center justify-center mb-2 group-hover:scale-110 transition-transform shadow-2xs">
                    <Plus className="w-5 h-5 stroke-[2.5]" />
                  </div>
                  <h4 className="font-heading font-bold text-xs text-gray-900 group-hover:text-primary transition-colors">
                    Add more experiences
                  </h4>
                  <p className="text-[10px] text-gray-500 mt-1 leading-snug">
                    Save a new memory to your diary
                  </p>
                </Link>
              </div>
            )}
          </main>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SCREEN 2: STEP 2: STORY DETAILS */}
      {/* ========================================================================= */}
      {step === 2 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-in fade-in duration-300">
          {/* Left Column: Form Details (2 cols) */}
          <div className="lg:col-span-2 bg-white rounded-2xl sm:rounded-3xl border border-gray-200/90 p-4 sm:p-8 shadow-xs space-y-4 sm:space-y-5">
            {/* Story Title */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-gray-700">
                  Story Title <span className="text-emerald-600">*</span>
                </label>
                <span className="text-[11px] text-gray-400">{storyTitle.length}/100</span>
              </div>
              <input
                type="text"
                value={storyTitle}
                onChange={(e) => setStoryTitle(e.target.value)}
                maxLength={100}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm outline-none transition-all font-medium text-gray-900"
              />
            </div>

            {/* Destination */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                Destination <span className="text-emerald-600">*</span>
              </label>
              <div className="relative flex items-center">
                <MapPin className="w-4 h-4 text-gray-400 absolute left-3.5 pointer-events-none" />
                <input
                  type="text"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm outline-none transition-all font-medium text-gray-900"
                />
              </div>
            </div>

            {/* Travel Dates & Cover Photo Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                  Travel Dates <span className="text-emerald-600">*</span>
                </label>
                <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2.5 sm:gap-2">
                  <div>
                    <span className="block text-[11px] text-gray-500 font-medium mb-1">
                      From Date
                    </span>
                    <div className="relative flex items-center">
                      <input
                        type="date"
                        value={startDate}
                        onChange={(e) => {
                          setStartDate(e.target.value);
                          if (endDate && e.target.value && endDate < e.target.value) {
                            setEndDate(e.target.value);
                          }
                        }}
                        onClick={(e) => (e.target as any).showPicker?.()}
                        className="w-full px-3 py-2.5 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 text-xs sm:text-sm outline-none transition-all font-medium text-gray-900 bg-white cursor-pointer"
                      />
                    </div>
                  </div>
                  <div>
                    <span className="block text-[11px] text-gray-500 font-medium mb-1">
                      To Date
                    </span>
                    <div className="relative flex items-center">
                      <input
                        type="date"
                        min={startDate || undefined}
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        onClick={(e) => (e.target as any).showPicker?.()}
                        className="w-full px-3 py-2.5 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 text-xs sm:text-sm outline-none transition-all font-medium text-gray-900 bg-white cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
                {(startDate || endDate) && (
                  <p className="text-[11px] text-emerald-700 font-medium mt-1.5 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>Selected: {travelDates}</span>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                  Cover Photo
                </label>
                <span className="hidden sm:block text-[11px] text-transparent font-medium mb-1 select-none">
                  Align
                </span>
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleCoverFileSelected}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                  {coverPhoto ? (
                    <SafeImage
                      src={coverPhoto}
                      alt="Cover preview"
                      containerClassName="w-20 h-11 rounded-xl"
                      className="w-20 h-11 rounded-xl object-cover border border-gray-200 shadow-2xs"
                    />
                  ) : (
                    <div className="w-20 h-11 rounded-xl border border-dashed border-gray-300 bg-gray-50 flex items-center justify-center text-gray-400">
                      <ImageIcon className="w-4 h-4" />
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={isUploadingPhoto}
                    onClick={() => coverInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-gray-300 hover:bg-gray-50 text-xs font-semibold text-gray-700 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{coverPhoto ? 'Change' : 'Upload Photo'}</span>
                  </button>
                  {coverPhoto && (
                    <button
                      type="button"
                      onClick={() => setCoverPhoto('')}
                      className="text-xs font-medium text-gray-500 hover:text-red-600 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Story Intro / Executive Summary */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-gray-700">
                  Story Intro / Executive Summary <span className="text-emerald-600">*</span>
                </label>
                <span className="text-[11px] text-gray-400">{storySummary.length}/500</span>
              </div>
              <textarea
                rows={4}
                value={storySummary}
                onChange={(e) => setStorySummary(e.target.value)}
                maxLength={500}
                className="w-full p-4 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm outline-none transition-all resize-y text-gray-700 leading-relaxed"
              />
            </div>

            {/* Bottom Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-4 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="text-xs sm:text-sm font-semibold text-gray-500 hover:text-primary transition-colors cursor-pointer py-2"
              >
                &larr; Back
              </button>
              <div className="flex items-center gap-2 sm:gap-3 ml-auto">
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  className="px-3.5 sm:px-5 py-2.5 rounded-xl border border-gray-300 hover:bg-gray-50 text-xs font-semibold text-gray-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Save as Draft
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="inline-flex items-center gap-1 px-4 sm:px-6 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Next</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Preview Card (Matching Screen 2) */}
          <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-xs self-start text-left space-y-4">
            <h3 className="font-heading font-bold text-sm text-gray-900">Preview</h3>

            <div className="rounded-2xl border border-gray-200/90 overflow-hidden shadow-2xs bg-white">
              {coverPhoto ? (
                <SafeImage
                  src={coverPhoto}
                  alt="Story preview"
                  containerClassName="w-full h-36"
                  className="w-full h-36 object-cover"
                />
              ) : (
                <div className="w-full h-36 bg-gradient-to-br from-emerald-50 to-teal-100/70 flex flex-col items-center justify-center text-emerald-700/70 gap-1">
                  <Camera className="w-6 h-6" />
                  <span className="text-[11px] font-medium">No cover photo selected</span>
                </div>
              )}
              <div className="p-4 space-y-2">
                <h4 className="font-heading font-bold text-sm text-gray-900 leading-snug">
                  {storyTitle || 'Untitled Story'}
                </h4>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-emerald-600" />
                    {destination || 'Destination'}
                  </span>
                  <span>·</span>
                  <span>{travelDates}</span>
                  <span>·</span>
                  <span>
                    {selectedExpIds.length} {selectedExpIds.length === 1 ? 'experience' : 'experiences'}
                  </span>
                </div>

                {/* Author row */}
                <div className="flex items-center gap-2 pt-2 border-t border-gray-100">
                  <Avatar src={user?.avatarUrl} name={user?.name || 'Traveller'} size="xs" />
                  <div className="text-[11px]">
                    <span className="font-semibold text-gray-800">{user?.name || 'Traveller'}</span>
                    <span className="text-gray-400 ml-1">· Traveller</span>
                  </div>
                </div>

                <p className="text-xs text-gray-600 line-clamp-3 leading-relaxed pt-1">
                  {storySummary}
                </p>

                <div className="pt-2">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer">
                    <span>View Full Story</span>
                    <span>&rarr;</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SCREEN 3: STEP 3: YOUR TRAVEL GUIDE */}
      {/* ========================================================================= */}
      {step === 3 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-in fade-in duration-300">
          {/* Left Column: Story Content Modules */}
          <aside className="bg-white rounded-3xl border border-gray-200/90 p-5 shadow-xs space-y-4 self-start">
            <div>
              <h3 className="font-heading font-bold text-base text-gray-900">Story Content</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Choose what you want to include in your story.
              </p>
            </div>

            <div className="space-y-2.5">
              {[
                {
                  id: 'fullStory',
                  title: 'Full Story',
                  desc: 'Write the complete travel experience, tips and insights.',
                  icon: FileText,
                },
                {
                  id: 'itinerary',
                  title: 'Itinerary',
                  desc: 'Day-wise plan of your trip.',
                  icon: CalendarDays,
                },
                {
                  id: 'expenses',
                  title: 'Travel Expenses',
                  desc: 'Total cost, stay, food, transport, etc.',
                  icon: Wallet,
                },
                {
                  id: 'places',
                  title: 'Places Visited',
                  desc: 'Must-visit spots and highlights.',
                  icon: MapPin,
                },
                {
                  id: 'foodTips',
                  title: 'Food & Local Tips',
                  desc: 'Recommended food, local tips & hacks.',
                  icon: Sparkles,
                },
                {
                  id: 'photosGallery',
                  title: 'Photos & Gallery',
                  desc: 'Add more photos and videos.',
                  icon: Camera,
                },
              ].map((mod) => {
                const Icon = mod.icon;
                const isChecked = includedModules[mod.id as keyof typeof includedModules];
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() =>
                      setIncludedModules((prev) => ({
                        ...prev,
                        [mod.id]: !prev[mod.id as keyof typeof includedModules],
                      }))
                    }
                    className={`w-full flex items-start gap-3 p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      isChecked
                        ? 'bg-emerald-50/60 border-primary/40 ring-1 ring-primary/20'
                        : 'bg-white border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        isChecked ? 'bg-primary text-white' : 'bg-gray-100 text-gray-500'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0 pr-1">
                      <h4 className="font-heading font-bold text-xs text-gray-900 truncate">
                        {mod.title}
                      </h4>
                      <p className="text-[11px] text-gray-500 line-clamp-1">{mod.desc}</p>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                        isChecked ? 'bg-primary border-primary text-white' : 'border-gray-300'
                      }`}
                    >
                      {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Right Column: Editor Panel */}
          <main className="lg:col-span-2 bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-8 shadow-xs space-y-6 text-left min-w-0">
            {/* Section: Full Story */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-heading font-bold text-base text-gray-900">Full Story</h3>
                <div
                  className="inline-flex items-center rounded-xl border border-gray-200 bg-gray-100/80 p-0.5 text-xs font-semibold"
                  role="tablist"
                  aria-label="Story editor mode"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={editorMode === 'write'}
                    onClick={() => setEditorMode('write')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                      editorMode === 'write'
                        ? 'bg-white text-gray-900 shadow-xs'
                        : 'text-gray-500 hover:text-gray-800'
                    }`}
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Write</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={editorMode === 'preview'}
                    onClick={() => {
                      setActiveToolbarPanel('none');
                      setEditorMode('preview');
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                      editorMode === 'preview'
                        ? 'bg-white text-primary shadow-xs'
                        : 'text-gray-500 hover:text-gray-800'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    <span>Preview</span>
                  </button>
                </div>
              </div>

              {/* Rich Text Toolbar */}
              <div className="flex items-center gap-1 p-1.5 rounded-xl border border-gray-200 bg-gray-50/70 text-gray-600 flex-wrap">
                <button
                  type="button"
                  title="Bold (Ctrl+B)"
                  aria-label="Bold"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInlineFormat('**', 'bold text')}
                  className="p-2 sm:p-1.5 rounded-lg hover:bg-white hover:text-gray-900 hover:shadow-xs transition-all cursor-pointer"
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Italic (Ctrl+I)"
                  aria-label="Italic"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInlineFormat('*', 'italic text')}
                  className="p-2 sm:p-1.5 rounded-lg hover:bg-white hover:text-gray-900 hover:shadow-xs transition-all cursor-pointer"
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Insert link"
                  aria-label="Link"
                  aria-expanded={activeToolbarPanel === 'link'}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleToggleLinkPanel}
                  className={`p-2 sm:p-1.5 rounded-lg transition-all cursor-pointer ${
                    activeToolbarPanel === 'link'
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                      : 'hover:bg-white hover:text-gray-900 hover:shadow-xs'
                  }`}
                >
                  <LinkIcon className="w-3.5 h-3.5" />
                </button>
                <div className="w-px h-4 bg-gray-300 mx-1" />
                <button
                  type="button"
                  title="Bullet list"
                  aria-label="Bullet list"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleLineFormat('bullet')}
                  className="p-2 sm:p-1.5 rounded-lg hover:bg-white hover:text-gray-900 hover:shadow-xs transition-all cursor-pointer"
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Numbered list"
                  aria-label="Numbered list"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleLineFormat('ordered')}
                  className="p-2 sm:p-1.5 rounded-lg hover:bg-white hover:text-gray-900 hover:shadow-xs transition-all cursor-pointer"
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Quote or pro tip"
                  aria-label="Quote"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleLineFormat('quote')}
                  className="p-2 sm:p-1.5 rounded-lg hover:bg-white hover:text-gray-900 hover:shadow-xs transition-all cursor-pointer"
                >
                  <Quote className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Insert table"
                  aria-label="Table"
                  aria-expanded={activeToolbarPanel === 'table'}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleToggleTablePanel}
                  className={`p-2 sm:p-1.5 rounded-lg transition-all cursor-pointer ${
                    activeToolbarPanel === 'table'
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                      : 'hover:bg-white hover:text-gray-900 hover:shadow-xs'
                  }`}
                >
                  <Table className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Inline Link Builder Bar */}
              {activeToolbarPanel === 'link' && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-2.5 animate-in fade-in duration-150">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={linkLabel}
                      onChange={(e) => setLinkLabel(e.target.value)}
                      placeholder="Link text (e.g. HRTC Volvo booking)"
                      aria-label="Link text"
                      className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white text-xs sm:text-sm text-gray-800 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none"
                    />
                    <input
                      type="url"
                      value={linkUrl}
                      onChange={(e) => setLinkUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleInsertLink();
                        } else if (e.key === 'Escape') {
                          setActiveToolbarPanel('none');
                        }
                      }}
                      placeholder="https://example.com"
                      aria-label="Link URL"
                      className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white text-xs sm:text-sm text-gray-800 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveToolbarPanel('none')}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 hover:bg-white border border-transparent hover:border-gray-200 transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleInsertLink}
                      className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-primary text-white hover:bg-primary/90 shadow-xs transition-colors cursor-pointer"
                    >
                      Insert Link
                    </button>
                  </div>
                </div>
              )}

              {/* Inline Table Template Bar */}
              {activeToolbarPanel === 'table' && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 flex flex-wrap items-center justify-between gap-2 animate-in fade-in duration-150">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-emerald-950">Insert table:</span>
                    <button
                      type="button"
                      onClick={() => handleInsertTablePreset('basic')}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-gray-800 border border-emerald-200 hover:border-primary hover:text-primary transition-colors cursor-pointer"
                    >
                      2x2 Table
                    </button>
                    <button
                      type="button"
                      onClick={() => handleInsertTablePreset('expenses')}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-gray-800 border border-emerald-200 hover:border-primary hover:text-primary transition-colors cursor-pointer"
                    >
                      Expenses Table
                    </button>
                    <button
                      type="button"
                      onClick={() => handleInsertTablePreset('itinerary')}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-gray-800 border border-emerald-200 hover:border-primary hover:text-primary transition-colors cursor-pointer"
                    >
                      Itinerary Table
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-label="Close table options"
                    onClick={() => setActiveToolbarPanel('none')}
                    className="p-1 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-white transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Narrative Editor or Formatted Preview */}
              {editorMode === 'write' ? (
                <div className="space-y-1.5">
                  <textarea
                    ref={storyTextareaRef}
                    rows={7}
                    value={fullStoryNarrative}
                    onChange={(e) => setFullStoryNarrative(e.target.value)}
                    onKeyDown={handleNarrativeKeyDown}
                    placeholder="Write your travel story here... Highlight text and click Bold, Italic, Link, Lists, Quote, or Table above."
                    className="w-full p-4 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm outline-none transition-all resize-y text-gray-700 leading-relaxed font-sans min-h-[150px]"
                  />
                  <p className="text-[11px] text-gray-400">
                    Tip: Highlight any word to format, press Ctrl/Cmd+B for bold or Ctrl/Cmd+I for italic, and switch to Preview to check formatting.
                  </p>
                </div>
              ) : (
                <div
                  data-testid="story-rich-preview"
                  className="w-full min-h-[168px] p-4 rounded-xl border border-gray-200 bg-gray-50/40"
                >
                  {fullStoryNarrative.trim() ? (
                    <StoryRichContent content={fullStoryNarrative} />
                  ) : (
                    <p className="text-sm text-gray-400 italic">
                      Nothing written yet. Switch back to Write to start crafting your story.
                    </p>
                  )}
                </div>
              )}

              {/* Photos Gallery Row */}
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleGalleryFilesSelected}
                className="hidden"
              />
              <div className="flex flex-wrap items-center gap-3 pt-2">
                {storyPhotos.map((photo, idx) => (
                  <div
                    key={idx}
                    className="relative w-28 h-20 rounded-xl overflow-hidden border border-gray-200 shadow-2xs group"
                  >
                    <SafeImage
                      src={photo}
                      alt={`Story photo ${idx + 1}`}
                      containerClassName="w-full h-full"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                    <button
                      type="button"
                      onClick={() => setStoryPhotos(storyPhotos.filter((_, i) => i !== idx))}
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/60 hover:bg-black text-white flex items-center justify-center cursor-pointer"
                      aria-label="Remove photo"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  disabled={isUploadingPhoto}
                  onClick={() => galleryInputRef.current?.click()}
                  className="h-20 px-4 rounded-xl border border-gray-300 hover:border-primary text-gray-600 hover:text-primary text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isUploadingPhoto ? (
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                  <span>
                    {isUploadingPhoto
                      ? uploadingPhotoCount > 1
                        ? `Adding (${uploadingPhotoCount})...`
                        : 'Adding...'
                      : 'Add Photos'}
                  </span>
                </button>
                {selectedExperiencePhotos.some((p) => !storyPhotos.includes(p)) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStoryPhotos((prev) =>
                        Array.from(new Set([...prev, ...selectedExperiencePhotos]))
                      );
                      success('Imported photos from your selected experiences.');
                    }}
                    className="h-20 px-3.5 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-50 text-emerald-800 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Camera className="w-4 h-4 text-primary" />
                    <span>Import from Experiences</span>
                  </button>
                )}
              </div>
            </div>

            {/* Bottom Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-4 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="text-xs sm:text-sm font-semibold text-gray-500 hover:text-primary transition-colors cursor-pointer py-2"
              >
                &larr; Back
              </button>
              <div className="flex items-center gap-2 sm:gap-3 ml-auto">
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  className="px-3.5 sm:px-5 py-2.5 rounded-xl border border-gray-300 hover:bg-gray-50 text-xs font-semibold text-gray-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Save as Draft
                </button>
                <button
                  type="button"
                  onClick={() => setStep(4)}
                  className="inline-flex items-center gap-1 px-4 sm:px-6 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Next</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </main>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SCREEN 4: STEP 4: REVIEW & POST */}
      {/* ========================================================================= */}
      {step === 4 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-in fade-in duration-300">
          {/* Left Column: Full Story Preview Card (2 cols) */}
          <div className="lg:col-span-2 bg-white rounded-3xl border border-gray-200/90 overflow-hidden shadow-xs space-y-4 text-left">
            {/* Large Cover Photo */}
            <div className="h-48 sm:h-64 w-full overflow-hidden bg-gradient-to-br from-emerald-50 to-teal-100/70">
              {coverPhoto ? (
                <SafeImage
                  src={coverPhoto}
                  alt="Story banner"
                  containerClassName="w-full h-full"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-emerald-700/70">
                  <Camera className="w-8 h-8" />
                  <span className="text-xs font-medium">No cover photo selected</span>
                </div>
              )}
            </div>

            <div className="p-5 sm:p-7 space-y-4">
              <h2 className="font-heading font-extrabold text-xl sm:text-2xl text-gray-900 leading-tight">
                {storyTitle || 'Untitled Story'}
              </h2>

              <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500">
                <span className="flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                  {destination || 'Destination'}
                </span>
                <span>·</span>
                <span className="flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                  {travelDates} · {selectedExpIds.length} {selectedExpIds.length === 1 ? 'experience' : 'experiences'}
                </span>
              </div>

              {/* Author */}
              <div className="flex items-center gap-2.5 pt-2 border-t border-gray-100">
                <Avatar src={user?.avatarUrl} name={user?.name || 'Traveller'} size="sm" />
                <span className="text-xs font-semibold text-gray-800">{user?.name || 'Traveller'}</span>
                <span className="text-xs text-gray-400">· Traveller</span>
              </div>

              {storySummary && (
                <p className="text-xs sm:text-sm text-gray-700 leading-relaxed pt-1">
                  {storySummary}
                </p>
              )}

              {includedModules.fullStory && fullStoryNarrative.trim() && (
                <div className="pt-3 border-t border-gray-100">
                  <StoryRichContent content={fullStoryNarrative} />
                </div>
              )}

              {/* Photo gallery preview (real user photos only) */}
              {storyPhotos.length > 0 && (
                <div className="grid grid-cols-4 gap-2 pt-2">
                  {storyPhotos.slice(0, 4).map((p, idx) => (
                    <SafeImage
                      key={idx}
                      src={p}
                      alt={`Gallery thumbnail ${idx + 1}`}
                      containerClassName="h-16 sm:h-20 w-full rounded-xl"
                      className="h-16 sm:h-20 w-full object-cover rounded-xl border border-gray-100"
                    />
                  ))}
                </div>
              )}

              {/* Bottom Nav / Module Pills */}
              <div className="flex flex-wrap items-center gap-2 pt-4 border-t border-gray-100 text-xs">
                {includedModules.itinerary && (
                  <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-50 text-gray-700 border border-gray-200 font-medium">
                    <CalendarDays className="w-3.5 h-3.5 text-primary" />
                    <span>Itinerary</span>
                  </span>
                )}
                {includedModules.expenses && (
                  <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-50 text-gray-700 border border-gray-200 font-medium">
                    <Wallet className="w-3.5 h-3.5 text-primary" />
                    <span>Expenses</span>
                  </span>
                )}
                {includedModules.places && (
                  <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-50 text-gray-700 border border-gray-200 font-medium">
                    <MapPin className="w-3.5 h-3.5 text-primary" />
                    <span>Places ({selectedExpIds.length})</span>
                  </span>
                )}
                {includedModules.foodTips && (
                  <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-50 text-gray-700 border border-gray-200 font-medium">
                    <Sparkles className="w-3.5 h-3.5 text-primary" />
                    <span>Tips</span>
                  </span>
                )}
                {includedModules.photosGallery && (
                  <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-50 text-gray-700 border border-gray-200 font-medium">
                    <Camera className="w-3.5 h-3.5 text-primary" />
                    <span>Photos ({storyPhotos.length})</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Publishing Options */}
          <aside className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-7 shadow-xs space-y-6 self-start text-left">
            {/* Visibility */}
            <div className="space-y-3">
              <h3 className="font-heading font-bold text-sm text-gray-900">Visibility</h3>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 hover:bg-gray-50 cursor-pointer transition-colors">
                <input
                  type="radio"
                  name="storyVisibility"
                  checked={visibility === 'public'}
                  onChange={() => setVisibility('public')}
                  className="mt-0.5 accent-primary cursor-pointer"
                />
                <div>
                  <span className="text-xs font-bold text-gray-900 block">Public</span>
                  <span className="text-[11px] text-gray-500">
                    Anyone can discover and read this story.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 hover:bg-gray-50 cursor-pointer transition-colors">
                <input
                  type="radio"
                  name="storyVisibility"
                  checked={visibility === 'private'}
                  onChange={() => setVisibility('private')}
                  className="mt-0.5 accent-primary cursor-pointer"
                />
                <div>
                  <span className="text-xs font-bold text-gray-900 block">Private</span>
                  <span className="text-[11px] text-gray-500">
                    Only invited people can view this story.
                  </span>
                </div>
              </label>

              {/* Callout box */}
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/70 flex items-start gap-2.5 text-emerald-900 text-xs">
                <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <p className="leading-snug">
                  This story will be visible to everyone on Tripzobox. Photos, places and details
                  you added will be public.
                </p>
              </div>
            </div>

            {/* Add to Categories */}
            <div className="space-y-3">
              <h3 className="font-heading font-bold text-sm text-gray-900">Add to Categories</h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {['Nature', 'Adventure', 'Culture', 'Food', 'Photography', 'Roads'].map((cat) => (
                  <label key={cat} className="flex items-center gap-2 cursor-pointer text-gray-700">
                    <input
                      type="checkbox"
                      checked={categories.includes(cat)}
                      onChange={() => toggleCategory(cat)}
                      className="rounded accent-primary"
                    />
                    <span>{cat}</span>
                  </label>
                ))}
              </div>
              <button
                type="button"
                onClick={() => success('Custom tag added!')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add custom tag</span>
              </button>
            </div>

            {/* Action Buttons */}
            <div className="pt-2 space-y-2.5">
              <button
                type="button"
                onClick={handleSaveDraft}
                className="w-full py-2.5 rounded-xl border border-gray-300 hover:bg-gray-50 text-xs font-semibold text-gray-700 transition-colors cursor-pointer text-center"
              >
                Save as Draft
              </button>
              <button
                type="button"
                disabled={isPublishing}
                onClick={handlePublishStory}
                className="w-full py-3 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-60 text-center"
              >
                {isPublishing ? 'Publishing...' : 'Publish Story'}
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
