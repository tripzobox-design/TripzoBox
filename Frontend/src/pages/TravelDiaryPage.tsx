import { confirmAction } from '../lib/confirmAction';
import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, BookOpen, Lock, ArrowRight } from 'lucide-react';
import { useDiary } from '../context/DiaryContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Button } from '../components/ui/Button';
import { DiaryEntryCard } from '../components/feature/DiaryEntryCard';
import { StoriesPage, DiaryStoriesTab } from './StoriesPage';
import { DiaryEntry } from '../types';
import { Modal } from '../components/ui/Modal';
import { Input, Textarea, Select } from '../components/ui/Input';
import { useDebouncedValue } from '../lib/useDebouncedValue';

export const TravelDiaryPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const { entries, stories, deleteEntry, updateEntry } = useDiary();
  const { success } = useToast();

  const resolveTabFromParam = (paramTab: string | null): DiaryStoriesTab => {
    if (paramTab === 'travel-stories' || paramTab === 'travel_stories' || paramTab === 'stories') {
      return 'all';
    }
    if (paramTab === 'mine') {
      return 'mine';
    }
    if (paramTab === 'published') {
      return 'published';
    }
    return 'entries';
  };

  const paramTab = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<DiaryStoriesTab>(() => resolveTabFromParam(paramTab));
  const [entrySearchQuery, setEntrySearchQuery] = useState('');
  const debouncedEntrySearchQuery = useDebouncedValue(entrySearchQuery, 200);
  const [editingEntry, setEditingEntry] = useState<DiaryEntry | null>(null);

  // Sync tab with URL
  React.useEffect(() => {
    setActiveTab(resolveTabFromParam(paramTab));
  }, [paramTab]);

  const handleStoriesTabChange = (tab: DiaryStoriesTab) => {
    setActiveTab(tab);
    const urlTab = tab === 'all' ? 'travel-stories' : tab;
    setSearchParams({ tab: urlTab });
  };

  const publishedStoriesCount = useMemo(
    () =>
      stories.filter((s) => {
        const isAuthor =
          (s.author?.id && user?.id && s.author.id === user.id) ||
          (Boolean(user?.username) && s.author?.username === user.username);
        return Boolean(isAuthor) && s.visibility !== 'private';
      }).length,
    [stories, user?.id, user?.username]
  );

  const visibleEntries = useMemo(() => {
    const q = debouncedEntrySearchQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (entry) =>
        entry.place.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.text.toLowerCase().includes(q) ||
        entry.date.toLowerCase().includes(q)
    );
  }, [entries, debouncedEntrySearchQuery]);

  // Edit form state
  const [editPlace, setEditPlace] = useState('');
  const [editCategory, setEditCategory] = useState<DiaryEntry['category']>('Nature');
  const [editText, setEditText] = useState('');

  const handleOpenEdit = async (entry: DiaryEntry) => {
    if (!(await confirmAction('edit', 'this experience'))) return;
    setEditingEntry(entry);
    setEditPlace(entry.place);
    setEditCategory(entry.category);
    setEditText(entry.text);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;

    updateEntry(editingEntry.id, {
      place: editPlace,
      category: editCategory,
      text: editText,
    });

    success('Diary entry updated!');
    setEditingEntry(null);
  };

  const entriesContent = (
    <>
      <div className="bg-white rounded-2xl p-3.5 border border-gray-200/90 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-xs text-text-muted shadow-2xs">
        <span className="flex items-start sm:items-center gap-1.5 min-w-0 leading-relaxed">
          <Lock className="w-3.5 h-3.5 text-text-subtle shrink-0 mt-0.5 sm:mt-0" />
          <span>
            Entries are private by default until you compose and publish them into a story.
          </span>
        </span>
        <span className="font-semibold text-text shrink-0 sm:ml-2">
          {visibleEntries.length} {visibleEntries.length === 1 ? 'memory' : 'memories'}
        </span>
      </div>

      <div className="space-y-3.5">
        {visibleEntries.length > 0 ? (
          visibleEntries.map((entry) => (
            <DiaryEntryCard
              key={entry.id}
              entry={entry}
              onEdit={handleOpenEdit}
              onDelete={async (id) => {
                if (!(await confirmAction('delete', 'this diary entry'))) return;
                deleteEntry(id);
                success('Entry deleted.');
              }}
              onAddToStory={() => {
                navigate('/app/diary/create-story');
              }}
            />
          ))
        ) : (
          <div className="p-10 text-center bg-white rounded-2xl border border-gray-200/90 shadow-xs space-y-2.5">
            <BookOpen className="w-8 h-8 text-text-subtle mx-auto" />
            <p className="font-heading font-semibold text-sm text-text">
              {entrySearchQuery.trim() ? 'No matching diary entries found' : 'No diary entries yet'}
            </p>
            <p className="text-xs text-text-muted max-w-sm mx-auto">
              {entrySearchQuery.trim()
                ? 'Try clearing your search query to see all saved memories.'
                : 'Record your private travel notes, photos, and memories from your journeys.'}
            </p>
            {entrySearchQuery.trim() ? (
              <button
                type="button"
                onClick={() => setEntrySearchQuery('')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-semibold hover:bg-primary-hover transition-colors cursor-pointer"
              >
                <span>Clear search</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/app/diary/add')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-semibold hover:bg-primary-hover transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Experience</span>
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );

  const entriesSidebarAction = (
    <div className="rounded-2xl border border-gray-200/90 bg-white p-5 shadow-xs text-left space-y-3">
      <div className="flex items-center gap-2 text-primary">
        <BookOpen className="w-4 h-4" />
        <h2 className="font-heading font-bold text-sm text-gray-900">Record a Memory</h2>
      </div>
      <p className="text-xs text-gray-600 leading-relaxed">
        Capture quick notes, dates, and photos privately in your travel log.
      </p>
      <button
        type="button"
        onClick={() => navigate('/app/diary/add')}
        className="w-full bg-[#0D5A46] hover:bg-emerald-800 text-white font-bold text-xs py-2.5 px-4 rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-2xs cursor-pointer"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>Add Experience</span>
        <ArrowRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  return (
    <div className="w-full text-left">
      <StoriesPage
        embedded
        activeTab={activeTab}
        onTabChange={handleStoriesTabChange}
        onSelectDiaryEntries={() => handleStoriesTabChange('entries')}
        entriesCount={entries.length}
        publishedCount={publishedStoriesCount}
        searchQueryOverride={activeTab === 'entries' ? entrySearchQuery : undefined}
        onSearchQueryChange={activeTab === 'entries' ? setEntrySearchQuery : undefined}
        entriesContent={entriesContent}
        entriesSidebarAction={entriesSidebarAction}
        onAddExperience={() => navigate('/app/diary/add')}
      />

      {/* Floating Compose Story FAB — mobile only on Diary Entries, above bottom nav */}
      {activeTab === 'entries' && (
        <button
          type="button"
          onClick={() => navigate('/app/diary/create-story')}
          className="fixed bottom-20 right-4 lg:hidden z-40 flex items-center gap-2 bg-primary hover:bg-primary-hover text-white font-semibold text-sm px-4 py-3 rounded-full shadow-lg hover:shadow-xl transition-all active:scale-95"
          aria-label="Compose Story"
        >
          <Plus className="w-5 h-5" />
          <span>Compose Story</span>
        </button>
      )}

      {/* EDIT MODAL */}
      {editingEntry && (
        <Modal
          isOpen={true}
          onClose={() => setEditingEntry(null)}
          title="Edit Experience"
        >
          <form onSubmit={handleSaveEdit} className="space-y-4 pt-2">
            <Input
              label="Place Name"
              value={editPlace}
              onChange={(e) => setEditPlace(e.target.value)}
              required
            />
            <Select
              label="Category"
              value={editCategory}
              onChange={(e) => setEditCategory(e.target.value as any)}
              options={[
                { label: 'Nature', value: 'Nature' },
                { label: 'Food', value: 'Food' },
                { label: 'Culture', value: 'Culture' },
                { label: 'Beach', value: 'Beach' },
                { label: 'Adventure', value: 'Adventure' },
                { label: 'Other', value: 'Other' },
              ]}
            />
            <Textarea
              label="Write your experience"
              rows={4}
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              required
            />
            <div className="flex justify-end gap-3 pt-2">
              <Button variant="secondary" type="button" onClick={() => setEditingEntry(null)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit">
                Save Changes
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
