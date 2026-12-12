import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  BookOpen,
  Bot,
  CircleCheck,
  Clock,
  Eye,
  FileText,
  FileUp,
  Layers,
  LayoutGrid,
  List,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import * as notesApi from '../../api/notesApi';
import { formatRelativeTime } from '../../utils/formatDate';
import { handleApiError } from '../../utils/handleApiError';
import { useDebounce } from '../../hooks/useDebounce';
import { ROUTES } from '../../constants/routes';
import UploadModal from './UploadModal';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { NoteCardSkeleton } from '../../components/ui/Skeleton';
import ErrorBanner from '../../components/ui/ErrorBanner';

const STATUS_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'ready', label: 'Ready' },
  { value: 'pending', label: 'Processing' },
  { value: 'failed', label: 'Failed' },
];

// Older notes may have no processingStatus; the rest of the app treats
// those as usable, so display and filter them as ready.
const statusOf = (note) => note.processingStatus || 'ready';

const STATUS_BADGE = {
  ready: {
    label: 'Ready',
    className: 'bg-success-light text-success border-success/30',
    bar: 'from-emerald-400 to-teal-500',
  },
  pending: {
    label: 'Processing',
    className: 'bg-warning-light text-warning border-warning/30',
    bar: 'from-amber-400 to-orange-500',
  },
  failed: {
    label: 'Failed',
    className: 'bg-danger-light text-danger border-danger/30',
    bar: 'from-red-400 to-rose-600',
  },
};

const summarySnippet = (note) => {
  const text = typeof note.summary === 'string' ? note.summary.replace(/\s+/g, ' ').trim() : '';
  if (text) return text;
  const status = statusOf(note);
  if (status === 'pending') return 'AI is reading this PDF. The summary and topics will appear here when processing finishes. This page updates automatically.';
  if (status === 'failed') return 'Processing did not finish for this note. Retry processing, or open the note for details.';
  return 'No summary stored for this note yet. Open it to view the PDF and its topics.';
};

const NotesList = () => {
  const navigate = useNavigate();
  const { notes: sharedNotes, setNotes, fetchNotes, notesLoading, notesError } = useOutletContext();
  const notes = useMemo(() => sharedNotes || [], [sharedNotes]);
  const loading = notesLoading && sharedNotes === null && !notesError;
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('Latest');
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewMode, setViewMode] = useState(() => {
    try {
      return window.localStorage.getItem('pm-notes-view') === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const [showUpload, setShowUpload] = useState(false);
  const [uploadKey, setUploadKey] = useState(0);
  const [droppedFile, setDroppedFile] = useState(null);
  const [dragOver, setDragOver] = useState(false);

  // Deletion and retry state
  const [deletingId, setDeletingId] = useState(null);
  const [retryingId, setRetryingId] = useState(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [noteToDelete, setNoteToDelete] = useState(null);

  const debouncedSearch = useDebounce(search, 300);

  // Poll while any note is still processing so badges settle on their own.
  const hasPending = notes.some((n) => statusOf(n) === 'pending');
  useEffect(() => {
    if (!hasPending) return undefined;
    const id = setInterval(() => { fetchNotes(); }, 5000);
    return () => clearInterval(id);
  }, [hasPending, fetchNotes]);

  useEffect(() => {
    try {
      window.localStorage.setItem('pm-notes-view', viewMode);
    } catch { /* storage unavailable, view still works for this session */ }
  }, [viewMode]);

  // Library stats from the full loaded list (AppShell pages through every
  // note), so these counts are exact, not page-limited.
  const stats = useMemo(() => {
    const counts = { total: notes.length, ready: 0, pending: 0, failed: 0, pages: 0, topics: 0 };
    notes.forEach((note) => {
      const status = statusOf(note);
      if (counts[status] !== undefined) counts[status] += 1;
      counts.pages += note.pageCount || 0;
      counts.topics += Array.isArray(note.extractedTopics) ? note.extractedTopics.length : 0;
    });
    return counts;
  }, [notes]);

  const handleDeleteClick = (note) => {
    setNoteToDelete(note);
    setShowConfirm(true);
  };

  const handleDeleteConfirm = async () => {
    if (!noteToDelete) return;
    const backupNote = noteToDelete;
    const backupIndex = notes.findIndex((n) => n.id === backupNote.id);
    setDeletingId(backupNote.id);
    setShowConfirm(false);

    // Optimistic UI update: remove immediately
    setNotes((prev) => prev.filter((n) => n.id !== backupNote.id));

    try {
      await notesApi.deleteNote(backupNote.id);
      toast.success('Note deleted');
    } catch {
      // Rollback on failure, back at its original position
      setNotes((prev) => {
        const next = [...prev];
        next.splice(Math.min(Math.max(backupIndex, 0), next.length), 0, backupNote);
        return next;
      });
      toast.error('Could not delete note. Please try again.');
    } finally {
      setDeletingId(null);
      setNoteToDelete(null);
    }
  };

  const handleRetry = async (note) => {
    setRetryingId(note.id);
    try {
      const updated = await notesApi.reprocessNote(note.id);
      setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, ...updated, processingStatus: 'pending' } : n)));
      toast.success('Processing restarted');
    } catch (err) {
      toast.error(handleApiError(err).message || 'Could not restart processing');
    } finally {
      setRetryingId(null);
    }
  };

  const openUpload = (file = null) => {
    setDroppedFile(file);
    // Remount the modal so a dropped file seeds its initial state.
    setUploadKey((key) => key + 1);
    setShowUpload(true);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) openUpload(file);
  };

  const visibleNotes = useMemo(() => {
    const query = debouncedSearch.trim().toLowerCase();
    const filtered = notes.filter((note) => {
      if (statusFilter !== 'all' && statusOf(note) !== statusFilter) return false;
      if (!query) return true;
      const haystack = [
        note.title || '',
        note.subject || '',
        ...(Array.isArray(note.extractedTopics) ? note.extractedTopics : []),
      ].join(' ').toLowerCase();
      return haystack.includes(query);
    });
    const sorted = [...filtered];
    if (sortBy === 'Latest') sorted.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    else if (sortBy === 'Oldest') sorted.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    else if (sortBy === 'Name A-Z') sorted.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    else if (sortBy === 'Most pages') sorted.sort((a, b) => (b.pageCount || 0) - (a.pageCount || 0));
    else if (sortBy === 'Most topics') {
      sorted.sort((a, b) => (b.extractedTopics?.length || 0) - (a.extractedTopics?.length || 0));
    }
    return sorted;
  }, [notes, debouncedSearch, statusFilter, sortBy]);

  const isFiltering = Boolean(debouncedSearch.trim()) || statusFilter !== 'all';

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('all');
  };

  const renderStatusBadge = (note) => {
    const status = statusOf(note);
    const badge = STATUS_BADGE[status] || STATUS_BADGE.ready;
    return (
      <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-bold ${badge.className}`}>
        {status === 'pending' && (
          <span aria-hidden="true" className="material-symbols-outlined !text-[14px] motion-safe:animate-spin">autorenew</span>
        )}
        {status === 'ready' && <CircleCheck size={13} aria-hidden="true" />}
        {status === 'failed' && (
          <span aria-hidden="true" className="material-symbols-outlined !text-[14px]">error</span>
        )}
        {badge.label}
      </span>
    );
  };

  const renderTopicChips = (note) => {
    const topics = Array.isArray(note.extractedTopics) ? note.extractedTopics : [];
    if (topics.length === 0) return null;
    const ready = statusOf(note) === 'ready';
    return (
      <div className="flex flex-wrap gap-1.5">
        {topics.slice(0, 3).map((topic) => (
          <button
            key={topic}
            type="button"
            disabled={!ready}
            title={ready ? `Generate a quiz on ${topic}` : 'Wait for processing to finish'}
            onClick={() => navigate(ROUTES.QUIZ_GENERATE, { state: { noteId: note.id, noteTitle: note.title, topic } })}
            className="max-w-full truncate rounded-full border border-primary-fixed-dim/70 bg-primary-fixed/30 px-2.5 py-1 text-[12px] font-semibold text-on-primary-fixed-variant transition-colors hover:border-primary hover:bg-primary-fixed/60 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {topic}
          </button>
        ))}
        {topics.length > 3 && (
          <button
            type="button"
            onClick={() => navigate(`/app/notes/${note.id}`)}
            title="See all topics"
            className="rounded-full border border-outline-variant bg-surface-container-low px-2.5 py-1 text-[12px] font-bold text-secondary transition-colors hover:border-primary hover:text-primary"
          >
            +{topics.length - 3} more
          </button>
        )}
      </div>
    );
  };

  const renderActions = (note) => {
    const status = statusOf(note);
    return (
      <div className="flex flex-wrap items-center gap-2">
        {status === 'failed' ? (
          <button
            type="button"
            disabled={retryingId === note.id}
            onClick={() => handleRetry(note)}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-[13px] font-bold text-white shadow-sm transition-all hover:shadow-md hover:shadow-primary/25 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw size={15} aria-hidden="true" className={retryingId === note.id ? 'motion-safe:animate-spin' : ''} />
            {retryingId === note.id ? 'Restarting...' : 'Retry processing'}
          </button>
        ) : (
          <button
            type="button"
            disabled={status === 'pending'}
            title={status === 'pending' ? 'Wait for processing to finish' : undefined}
            onClick={() => navigate(ROUTES.QUIZ_GENERATE, { state: { noteId: note.id, noteTitle: note.title } })}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-[13px] font-bold text-white shadow-sm transition-all hover:shadow-md hover:shadow-primary/25 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles size={15} aria-hidden="true" />
            {status === 'pending' ? 'Processing...' : 'Generate Quiz'}
          </button>
        )}
        <button
          type="button"
          disabled={status === 'pending'}
          title={status === 'pending' ? 'Wait for processing to finish' : `Ask AI about ${note.title}`}
          onClick={() => navigate(ROUTES.CHAT, { state: { noteId: note.id, noteTitle: note.title } })}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-primary-fixed-dim bg-surface px-3 text-[13px] font-bold text-on-primary-fixed-variant transition-all hover:border-primary hover:bg-primary-fixed/30 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Bot size={15} aria-hidden="true" />
          Ask AI
        </button>
        <button
          type="button"
          onClick={() => navigate(`/app/notes/${note.id}`)}
          aria-label={`View ${note.title}`}
          title="View note"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-outline-variant bg-surface text-secondary transition-all hover:border-primary hover:text-primary active:scale-[0.98]"
        >
          <Eye size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => handleDeleteClick(note)}
          aria-label={`Delete ${note.title}`}
          title="Delete note"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-outline-variant bg-surface text-secondary transition-all hover:border-danger/50 hover:bg-danger-light hover:text-danger active:scale-[0.98]"
        >
          <span aria-hidden="true" className="material-symbols-outlined !text-[18px]">delete</span>
        </button>
      </div>
    );
  };

  const renderMeta = (note) => {
    const topicsCount = Array.isArray(note.extractedTopics) ? note.extractedTopics.length : 0;
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-semibold text-secondary">
        <span className="inline-flex items-center gap-1">
          <Clock size={13} aria-hidden="true" />
          Uploaded {formatRelativeTime(note.createdAt)}
        </span>
        <span className="inline-flex items-center gap-1">
          <BookOpen size={13} aria-hidden="true" />
          {note.pageCount ? `${note.pageCount} ${note.pageCount === 1 ? 'page' : 'pages'}` : 'PDF document'}
        </span>
        {topicsCount > 0 && (
          <span className="inline-flex items-center gap-1">
            <Layers size={13} aria-hidden="true" />
            {topicsCount} {topicsCount === 1 ? 'topic' : 'topics'}
          </span>
        )}
        {note.subject && (
          <span className="rounded-full bg-surface-container px-2 py-0.5 text-on-surface-variant">{note.subject}</span>
        )}
      </div>
    );
  };

  const renderCard = (note) => {
    const badge = STATUS_BADGE[statusOf(note)] || STATUS_BADGE.ready;
    return (
      <article
        key={note.id}
        className={`group relative flex flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-[0_10px_35px_rgba(15,82,186,0.05)] transition-all duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-[0_18px_45px_rgba(15,82,186,0.12)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${deletingId === note.id ? 'pointer-events-none opacity-50' : ''}`}
      >
        <div aria-hidden="true" className={`h-1.5 w-full bg-gradient-to-r ${badge.bar}`} />
        <div className="flex flex-1 flex-col gap-3 p-5">
          <div className="flex items-start gap-3">
            <div aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F40F02]/10 text-[#F40F02] ring-1 ring-[#F40F02]/15">
              <span className="material-symbols-outlined font-fill-1 !text-[24px]">picture_as_pdf</span>
            </div>
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => navigate(`/app/notes/${note.id}`)}
                title={note.title}
                className="block w-full text-left text-[15px] font-extrabold leading-snug text-on-surface line-clamp-2 transition-colors group-hover:text-primary"
              >
                {note.title}
              </button>
              <div className="mt-1.5">{renderMeta(note)}</div>
            </div>
            {renderStatusBadge(note)}
          </div>

          <p className="text-[13px] leading-relaxed text-on-surface-variant line-clamp-3">
            {summarySnippet(note)}
          </p>

          {renderTopicChips(note)}

          <div className="mt-auto border-t border-outline-variant/70 pt-4">
            {renderActions(note)}
          </div>
        </div>
      </article>
    );
  };

  const renderRow = (note) => {
    const badge = STATUS_BADGE[statusOf(note)] || STATUS_BADGE.ready;
    return (
      <article
        key={note.id}
        className={`relative flex flex-col gap-4 overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 shadow-[0_10px_35px_rgba(15,82,186,0.05)] transition-all duration-300 hover:border-primary/40 hover:shadow-[0_18px_45px_rgba(15,82,186,0.10)] motion-reduce:transition-none lg:flex-row lg:items-center ${deletingId === note.id ? 'pointer-events-none opacity-50' : ''}`}
      >
        <div aria-hidden="true" className={`absolute inset-y-0 left-0 w-1.5 bg-gradient-to-b ${badge.bar}`} />
        <div className="flex min-w-0 flex-1 items-start gap-3 pl-2">
          <div aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F40F02]/10 text-[#F40F02] ring-1 ring-[#F40F02]/15">
            <span className="material-symbols-outlined font-fill-1 !text-[24px]">picture_as_pdf</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate(`/app/notes/${note.id}`)}
                title={note.title}
                className="max-w-full truncate text-left text-[15px] font-extrabold text-on-surface transition-colors hover:text-primary"
              >
                {note.title}
              </button>
              {renderStatusBadge(note)}
            </div>
            <div className="mt-1.5">{renderMeta(note)}</div>
            <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-on-surface-variant line-clamp-2">
              {summarySnippet(note)}
            </p>
            <div className="mt-2.5">{renderTopicChips(note)}</div>
          </div>
        </div>
        <div className="shrink-0 pl-2 lg:w-[340px] lg:pl-0">
          {renderActions(note)}
        </div>
      </article>
    );
  };

  const statTile = (label, value, filterValue) => {
    const content = (
      <>
        <span className="block text-[20px] font-extrabold leading-none text-white">
          {loading ? '--' : value}
        </span>
        <span className="mt-1 block text-[12px] font-semibold uppercase tracking-wide text-white/70">
          {label}
        </span>
      </>
    );
    const className = 'rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-left backdrop-blur-sm';
    if (!filterValue) return <div key={label} className={className}>{content}</div>;
    return (
      <button
        key={label}
        type="button"
        onClick={() => setStatusFilter(filterValue)}
        aria-pressed={statusFilter === filterValue}
        title={`Show ${label.toLowerCase()} notes`}
        className={`${className} transition-colors hover:bg-white/20 ${statusFilter === filterValue ? 'ring-2 ring-white/70' : ''}`}
      >
        {content}
      </button>
    );
  };

  const renderHero = () => (
    <section
      aria-label="Notes library summary"
      className="relative overflow-hidden rounded-2xl shadow-[0_20px_55px_rgba(0,9,38,0.25)]"
      style={{ background: 'linear-gradient(120deg, #000926 0%, #0F52BA 58%, #3A7BFF 100%)' }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.35) 1px, transparent 1px)', backgroundSize: '22px 22px' }}
      />
      <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full border-[28px] border-white/10" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-28 right-40 h-56 w-56 rounded-full bg-white/10 blur-2xl" />

      <div className="relative grid gap-6 p-6 md:p-8 lg:grid-cols-[1fr_320px] lg:items-center">
        <div className="animate-fade-up">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[12px] font-bold uppercase tracking-wider text-white/85">
            <FileText size={13} aria-hidden="true" />
            My Notes
          </p>
          <h1 className="mt-3 text-[26px] font-extrabold leading-tight text-white md:text-[32px]">
            Your study library
          </h1>
          <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-white/80">
            Upload a PDF and Preparation Mate extracts its topics, writes a summary, and turns it into quizzes and sourced answers.
          </p>

          <div className="mt-5 flex flex-wrap gap-2.5">
            {statTile('Notes', stats.total, 'all')}
            {statTile('Ready', stats.ready, 'ready')}
            {stats.pending > 0 && statTile('Processing', stats.pending, 'pending')}
            {stats.failed > 0 && statTile('Failed', stats.failed, 'failed')}
            {statTile('Pages', stats.pages, null)}
            {statTile('Topics', stats.topics, null)}
          </div>

          <button
            type="button"
            onClick={() => openUpload()}
            className="mt-5 inline-flex h-11 items-center gap-2 rounded-lg bg-white px-5 text-[14px] font-extrabold text-[#0F52BA] shadow-lg transition-all hover:-translate-y-0.5 hover:shadow-xl active:scale-[0.98] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
          >
            <Upload size={17} aria-hidden="true" />
            Upload a note
          </button>
        </div>

        <div
          role="button"
          tabIndex={0}
          aria-label="Upload a PDF note. Drop a file here or activate to browse."
          onClick={() => openUpload()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openUpload();
            }
          }}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className={`flex min-h-[190px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center backdrop-blur-sm transition-all duration-200 motion-reduce:transition-none ${dragOver ? 'border-white bg-white/25 scale-[1.01]' : 'border-white/35 bg-white/10 hover:border-white/70 hover:bg-white/15'}`}
        >
          <div aria-hidden="true" className="flex h-14 w-14 items-center justify-center rounded-full bg-white/15 text-white ring-1 ring-white/25">
            <FileUp size={26} />
          </div>
          <p className="mt-3 text-[15px] font-extrabold text-white">
            {dragOver ? 'Drop to upload' : 'Drop a PDF here'}
          </p>
          <p className="mt-1 text-[13px] font-medium leading-relaxed text-white/75">
            or click to browse files.
            <br />
            Max 20 MB, PDF only.
          </p>
        </div>
      </div>
    </section>
  );

  const renderToolbar = () => (
    <div className="animate-fade-up space-y-3">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        <div className="relative w-full xl:max-w-sm">
          <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search notes by title, subject, or topic"
            className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-lowest pl-10 pr-10 text-[14px] text-on-surface shadow-sm transition-all placeholder:text-secondary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
            placeholder="Search title, subject, or topic..."
            type="search"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-secondary transition-colors hover:bg-surface-container hover:text-on-surface"
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter notes by status">
          {STATUS_FILTERS.map((filter) => {
            const count = filter.value === 'all' ? stats.total : stats[filter.value];
            const active = statusFilter === filter.value;
            return (
              <button
                key={filter.value}
                type="button"
                onClick={() => setStatusFilter(filter.value)}
                aria-pressed={active}
                className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-bold transition-all active:scale-[0.98] ${active ? 'border-primary bg-primary text-white shadow-md shadow-primary/25' : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:border-primary/60 hover:text-primary'}`}
              >
                {filter.label}
                <span className={`rounded-full px-1.5 py-0.5 text-[12px] font-extrabold leading-none ${active ? 'bg-white/20 text-white' : 'bg-surface-container text-secondary'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 xl:ml-auto">
          <label className="sr-only" htmlFor="notes-sort">Sort notes</label>
          <select
            id="notes-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="h-11 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-[13px] font-semibold text-on-surface shadow-sm transition-all focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
          >
            <option value="Latest">Latest first</option>
            <option value="Oldest">Oldest first</option>
            <option value="Name A-Z">Name A-Z</option>
            <option value="Most pages">Most pages</option>
            <option value="Most topics">Most topics</option>
          </select>

          <div className="flex rounded-xl border border-outline-variant bg-surface-container-lowest p-1 shadow-sm" role="group" aria-label="Notes layout">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-pressed={viewMode === 'grid'}
              aria-label="Grid view"
              title="Grid view"
              className={`flex h-9 w-10 items-center justify-center rounded-lg transition-colors ${viewMode === 'grid' ? 'bg-primary text-white shadow-sm' : 'text-secondary hover:text-primary'}`}
            >
              <LayoutGrid size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              aria-label="List view"
              title="List view"
              className={`flex h-9 w-10 items-center justify-center rounded-lg transition-colors ${viewMode === 'list' ? 'bg-primary text-white shadow-sm' : 'text-secondary hover:text-primary'}`}
            >
              <List size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <p className="text-[13px] font-semibold text-secondary" aria-live="polite">
        {isFiltering
          ? `Showing ${visibleNotes.length} of ${stats.total} ${stats.total === 1 ? 'note' : 'notes'}`
          : `${stats.total} ${stats.total === 1 ? 'note' : 'notes'} in your library`}
      </p>
    </div>
  );

  const renderEmptyLibrary = () => (
    <section className="animate-fade-up rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 shadow-[0_10px_35px_rgba(15,82,186,0.05)] md:p-8">
      <div className="mx-auto max-w-2xl text-center">
        <div aria-hidden="true" className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-primary-fixed/50 text-primary ring-1 ring-primary-fixed-dim/40">
          <FileText size={28} />
        </div>
        <h2 className="mt-4 text-[20px] font-extrabold text-on-surface">No notes yet</h2>
        <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-on-surface-variant">
          Upload your first PDF above. It takes one file to start building quizzes, gap tracking, and a study plan from your own material.
        </p>
      </div>
      <ol className="mx-auto mt-7 grid max-w-3xl gap-3 text-left sm:grid-cols-3">
        {[
          { step: '1', title: 'Upload a PDF', body: 'Lecture slides, chapters, or past papers, up to 20 MB.' },
          { step: '2', title: 'AI reads it', body: 'You get a summary and the topics found in the document.' },
          { step: '3', title: 'Study from it', body: 'Generate quizzes, ask questions, and track weak topics.' },
        ].map((item) => (
          <li key={item.step} className="rounded-xl border border-outline-variant bg-surface-container-low p-4">
            <span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-[13px] font-extrabold text-white">
              {item.step}
            </span>
            <h3 className="mt-2.5 text-[14px] font-extrabold text-on-surface">{item.title}</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-on-surface-variant">{item.body}</p>
          </li>
        ))}
      </ol>
      <div className="mt-7 text-center">
        <button
          type="button"
          onClick={() => openUpload()}
          className="inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-[14px] font-extrabold text-white shadow-md shadow-primary/25 transition-all hover:-translate-y-0.5 hover:shadow-lg active:scale-[0.98] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
        >
          <Upload size={17} aria-hidden="true" />
          Upload your first note
        </button>
      </div>
    </section>
  );

  const renderNoResults = () => (
    <section className="animate-fade-up rounded-2xl border-2 border-dashed border-primary-fixed-dim/70 bg-surface-container-lowest p-8 text-center">
      <div aria-hidden="true" className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary-fixed/50 text-primary">
        <Search size={24} />
      </div>
      <h2 className="mt-4 text-[18px] font-extrabold text-on-surface">No notes match</h2>
      <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-on-surface-variant">
        {debouncedSearch.trim()
          ? <>Nothing in your library matches <span className="font-bold text-on-surface">&ldquo;{debouncedSearch.trim()}&rdquo;</span>{statusFilter !== 'all' ? ' with this status filter' : ''}. Try a shorter search or clear the filters.</>
          : 'No notes have this status right now. Switch the filter to see the rest of your library.'}
      </p>
      <button
        type="button"
        onClick={clearFilters}
        className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg border border-primary-fixed-dim bg-surface px-4 text-[13px] font-extrabold text-on-primary-fixed-variant transition-all hover:border-primary hover:bg-primary-fixed/30 active:scale-[0.98]"
      >
        <X size={15} aria-hidden="true" />
        Clear search and filters
      </button>
    </section>
  );

  const renderAddCard = () => (
    <button
      type="button"
      onClick={() => openUpload()}
      className={`group flex items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-outline bg-transparent p-6 text-center transition-all duration-200 hover:border-primary hover:bg-primary-fixed/20 motion-reduce:transition-none ${viewMode === 'grid' ? 'min-h-[220px] flex-col' : 'w-full flex-row'}`}
    >
      <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary-fixed text-primary transition-colors group-hover:bg-primary group-hover:text-white">
        <span className="material-symbols-outlined !text-[24px]">add</span>
      </span>
      <span>
        <span className="block text-[14px] font-extrabold text-on-surface-variant transition-colors group-hover:text-primary">
          Add more notes
        </span>
        <span className="mt-0.5 block text-[12px] font-semibold text-secondary">
          PDF, up to 20 MB
        </span>
      </span>
    </button>
  );

  const renderContent = () => {
    if (loading) {
      return (
        <div aria-busy="true">
          <p className="sr-only" role="status">Loading your notes</p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <NoteCardSkeleton key={idx} />
            ))}
          </div>
        </div>
      );
    }

    if (notesError && notes.length === 0) {
      return (
        <div className="space-y-4">
          <ErrorBanner message={notesError} onRetry={fetchNotes} />
          <section className="rounded-2xl border-2 border-dashed border-primary-fixed-dim/70 bg-surface-container-lowest p-8 text-center">
            <h2 className="text-[18px] font-extrabold text-on-surface">Notes could not be loaded</h2>
            <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-on-surface-variant">
              This is a loading problem, not an empty library. Retry to see your notes.
            </p>
            <button
              type="button"
              onClick={fetchNotes}
              className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-[13px] font-extrabold text-white shadow-md shadow-primary/25 transition-all hover:shadow-lg active:scale-[0.98]"
            >
              <RefreshCw size={15} aria-hidden="true" />
              Retry
            </button>
          </section>
        </div>
      );
    }

    if (notes.length === 0) return renderEmptyLibrary();
    if (visibleNotes.length === 0) return renderNoResults();

    if (viewMode === 'list') {
      return (
        <div className="animate-fade-up space-y-4">
          {visibleNotes.map(renderRow)}
          {!isFiltering && renderAddCard()}
        </div>
      );
    }

    return (
      <div className="animate-fade-up grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 min-[1600px]:grid-cols-4">
        {visibleNotes.map(renderCard)}
        {!isFiltering && renderAddCard()}
      </div>
    );
  };

  return (
    <div className="space-y-6 pb-4">
      {renderHero()}

      {notesError && notes.length > 0 && (
        <ErrorBanner message={notesError} onRetry={fetchNotes} />
      )}

      {!loading && notes.length > 0 && renderToolbar()}

      {renderContent()}

      <UploadModal
        key={uploadKey}
        isOpen={showUpload}
        initialFile={droppedFile}
        onClose={() => {
          setShowUpload(false);
          setDroppedFile(null);
        }}
        onUploadSuccess={fetchNotes}
      />

      <ConfirmDialog
        open={showConfirm}
        title="Delete this note?"
        body="This will also delete all quizzes from this note. This action cannot be undone."
        confirmLabel="Delete note"
        danger={true}
        onConfirm={handleDeleteConfirm}
        onCancel={() => {
          setShowConfirm(false);
          setNoteToDelete(null);
        }}
      />
    </div>
  );
};

export default NotesList;
