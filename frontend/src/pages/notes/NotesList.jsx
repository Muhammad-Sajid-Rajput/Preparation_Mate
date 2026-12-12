import React, { useState, useEffect } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import toast from 'react-hot-toast';
import { FileText } from 'lucide-react';
import * as notesApi from '../../api/notesApi';
import { formatRelativeTime } from '../../utils/formatDate';
import { useDebounce } from '../../hooks/useDebounce';
import { ROUTES } from '../../constants/routes';
import UploadModal from './UploadModal';
import EmptyState from '../../components/ui/EmptyState';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { NoteCardSkeleton } from '../../components/ui/Skeleton';
import PageHeader from '../../components/layout/PageHeader';
import ErrorBanner from '../../components/ui/ErrorBanner';

const NotesList = () => {
  const navigate = useNavigate();
  const { notes: sharedNotes, setNotes, fetchNotes, notesLoading, notesError } = useOutletContext();
  const notes = sharedNotes || [];
  const loading = notesLoading && sharedNotes === null && !notesError;
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('Latest');
  const [showUpload, setShowUpload] = useState(false);

  // Deletion state
  const [deletingId, setDeletingId] = useState(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [noteToDelete, setNoteToDelete] = useState(null);

  const debouncedSearch = useDebounce(search, 300);

  // Poll while any note is still processing so badges settle on their own.
  const hasPending = notes.some((n) => n.processingStatus === 'pending');
  useEffect(() => {
    if (!hasPending) return undefined;
    const id = setInterval(() => { fetchNotes(); }, 5000);
    return () => clearInterval(id);
  }, [hasPending, fetchNotes]);

  const handleDeleteClick = (note) => {
    setNoteToDelete(note);
    setShowConfirm(true);
  };

  const handleDeleteConfirm = async () => {
    if (!noteToDelete) return;
    const backupNote = noteToDelete;
    setDeletingId(backupNote.id);
    setShowConfirm(false);

    // Optimistic UI update: remove immediately
    setNotes((prev) => prev.filter((n) => n.id !== backupNote.id));

    try {
      await notesApi.deleteNote(backupNote.id);
      toast.success('Note deleted');
    } catch {
      // Rollback on failure
      setNotes((prev) => [...prev, backupNote]);
      toast.error('Could not delete note. Please try again.');
    } finally {
      setDeletingId(null);
      setNoteToDelete(null);
    }
  };

  // Client-side search and sorting. All notes are PDFs, so there is no
  // file type filter; sorting uses fields the backend actually returns.
  const filteredNotes = notes.filter((note) =>
    (note.title || '').toLowerCase().includes(debouncedSearch.toLowerCase())
  );

  if (sortBy === 'Latest') {
    filteredNotes.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  } else if (sortBy === 'Oldest') {
    filteredNotes.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  } else if (sortBy === 'Name A-Z') {
    filteredNotes.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  } else if (sortBy === 'Most pages') {
    filteredNotes.sort((a, b) => (b.pageCount || 0) - (a.pageCount || 0));
  }

  // State rendering
  const renderContent = () => {
    if (loading) {
      return (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px] gap-y-[14px] mt-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <NoteCardSkeleton key={idx} />
          ))}
        </div>
      );
    }

    if (notesError && notes.length === 0) {
      return (
        <div className="mt-4 space-y-4">
          <ErrorBanner message={notesError} onRetry={fetchNotes} />
          <EmptyState
            icon={FileText}
            heading="Notes could not be loaded"
            description="This is a loading problem, not an empty library. Retry to see your notes."
            actionLabel="Retry"
            onAction={fetchNotes}
          />
        </div>
      );
    }

    if (notes.length === 0) {
      return (
        <div className="mt-4">
          <EmptyState
            icon={FileText}
            heading="No notes yet"
            description="Upload a PDF to get started. AI will summarize it and build quizzes."
            actionLabel="Upload your first note"
            onAction={() => setShowUpload(true)}
          />
        </div>
      );
    }

    if (filteredNotes.length === 0 && search) {
      return (
        <div className="p-8 text-center text-on-surface-variant font-medium">
          No notes match your search.
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-[14px] mt-2 pt-2 overflow-y-auto max-h-[calc(100vh-280px)] pb-4 pr-2">
        {filteredNotes.map((note) => {
          const topicsCount = Array.isArray(note.extractedTopics)
            ? note.extractedTopics.length
            : 0;

          return (
            <div
              key={note.id}
              className={`premium-card overflow-hidden !p-0 group flex flex-col justify-between h-[156px] ${deletingId === note.id ? 'opacity-50 pointer-events-none' : ''
                }`}
            >
              {/* Card Body */}
              <div className="p-4 flex items-start gap-3 cursor-pointer" onClick={() => navigate(`/app/notes/${note.id}`)}>
                {/* Icon wrapper */}
                <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-[#F40F02]/10 text-[#F40F02]">
                  <span aria-hidden="true" className="material-symbols-outlined font-fill-1 text-[20px]">
                    picture_as_pdf
                  </span>
                </div>

                {/* Text info */}
                <div className="flex-1 min-w-0 flex flex-col text-left">
                  <span className="text-on-surface font-bold text-[14px] truncate leading-tight group-hover:text-primary transition-colors">
                    {note.title}
                  </span>
                  <span className="text-secondary text-[12px] font-medium mt-1">
                    Uploaded {formatRelativeTime(note.createdAt)}
                  </span>
                  <span className="text-secondary text-[12px] font-medium mt-0.5">
                    {note.pageCount ? `${note.pageCount} pages` : 'PDF document'}
                    {topicsCount > 0 ? ` · ${topicsCount} topics` : ''}
                  </span>
                  {note.processingStatus === 'pending' && (
                    <span className="mt-1.5 inline-flex w-fit items-center gap-1 rounded-full bg-amber-100 text-amber-800 border border-amber-200 px-2 py-0.5 text-[12px] font-bold">Processing</span>
                  )}
                  {note.processingStatus === 'failed' && (
                    <span className="mt-1.5 inline-flex w-fit items-center gap-1 rounded-full bg-red-100 text-red-700 border border-red-200 px-2 py-0.5 text-[12px] font-bold">Processing failed</span>
                  )}
                  {note.processingStatus === 'ready' && (
                    <span className="mt-1.5 inline-flex w-fit items-center gap-1 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200 px-2 py-0.5 text-[12px] font-bold">Ready</span>
                  )}
                </div>

                {/* Delete button */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteClick(note);
                  }}
                  className="text-on-primary-fixed-variant/40 hover:text-error transition-all duration-200 p-1 rounded-md shrink-0 -mt-1 -mr-1 hover:bg-red-50"
                >
                  <span aria-hidden="true" className="material-symbols-outlined !text-[18px]">delete</span>
                </button>
              </div>

              {/* Card Bottom */}
              <div className="p-4 pt-0 flex items-center gap-2">
                <button
                  onClick={() => navigate(`/app/notes/${note.id}`)}
                  className="flex-grow flex-1 h-[30px] bg-surface/90 border border-primary-fixed-dim/60 text-on-primary-fixed-variant rounded-lg text-[12px] font-bold hover:bg-surface-container-lowest hover:border-primary-fixed-dim transition-all duration-200 shadow-sm"
                >
                  View
                </button>
                <button
                  disabled={note.processingStatus && note.processingStatus !== 'ready'}
                  title={note.processingStatus === 'pending' ? 'Wait for processing to finish' : note.processingStatus === 'failed' ? 'Open the note to retry processing' : undefined}
                  onClick={() =>
                    navigate(ROUTES.QUIZ_GENERATE, {
                      state: { noteId: note.id, noteTitle: note.title }
                    })
                  }
                  className="flex-grow flex-1 h-[30px] bg-primary text-white rounded-lg text-[12px] font-bold hover:bg-primary hover:shadow-md hover:shadow-primary/20 active:scale-[0.98] duration-200 transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {note.processingStatus === 'pending' ? 'Processing...' : note.processingStatus === 'failed' ? 'Needs retry' : 'Generate Quiz'}
                </button>
              </div>
            </div>
          );
        })}

        {/* Add more notes ghost card */}
        <div
          onClick={() => setShowUpload(true)}
          className="border-[1.5px] border-dashed border-outline rounded-xl flex flex-col items-center justify-center p-6 text-center group cursor-pointer bg-transparent opacity-60 hover:opacity-100 hover:border-primary hover:bg-primary-fixed/20 hover:-translate-y-1.5 transition-all duration-200 h-[156px] select-none"
        >
          <div className="w-9 h-9 rounded-full bg-primary-fixed flex items-center justify-center text-primary mb-2 group-hover:bg-primary group-hover:text-white transition-all duration-200">
            <span aria-hidden="true" className="material-symbols-outlined !text-[20px]">add</span>
          </div>
          <p className="text-[12px] font-bold text-secondary group-hover:text-primary transition-colors">
            Add more notes
          </p>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PageHeader
        icon={FileText}
        title="My Notes"
        subtitle="Manage and review your study materials"
      />

      {/* Toolbar */}
      {!loading && notes.length > 0 && (
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 w-full animate-fade-up">
          <div className="relative w-full sm:w-[300px]">
            <span aria-hidden="true" className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-primary-fixed-variant/60">
              search
            </span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-[36px] pl-10 pr-4 bg-surface/90 border border-primary-fixed-dim rounded-lg text-body focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary focus:bg-surface-container-lowest transition-all duration-200"
              placeholder="Search notes..."
              type="text"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort notes"
            className="h-[36px] px-3 bg-surface/90 border border-primary-fixed-dim rounded-lg text-body focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary focus:bg-surface-container-lowest transition-all duration-200"
          >
            <option value="Latest">Latest first</option>
            <option value="Oldest">Oldest first</option>
            <option value="Name A-Z">Name A-Z</option>
            <option value="Most pages">Most pages</option>
          </select>
        </div>
      )}

      {/* Main Content Area */}
      {renderContent()}

      {/* Modals */}
      <UploadModal
        isOpen={showUpload}
        onClose={() => setShowUpload(false)}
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
