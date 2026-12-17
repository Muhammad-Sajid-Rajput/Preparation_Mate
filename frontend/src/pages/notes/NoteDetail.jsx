import React, { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { FileText } from 'lucide-react';
import toast from 'react-hot-toast';
import * as notesApi from '../../api/notesApi';
import { handleApiError } from '../../utils/handleApiError';
import { formatDate } from '../../utils/formatDate';
import { ROUTES } from '../../constants/routes';
import ErrorBanner from '../../components/ui/ErrorBanner';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Button from '../../components/ui/Button';
import PageHeader from '../../components/layout/PageHeader';
import MarkdownText from '../../components/ui/MarkdownText';

const PdfPreview = lazy(() => import('../../components/notes/PdfPreview'));

const NoteDetail = () => {
 const { id } = useParams();
 const [searchParams] = useSearchParams();
 const citedExcerpt = searchParams.get('excerpt');
 const navigate = useNavigate();

 const [note, setNote] = useState(null);
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState(null);
 const [showConfirm, setShowConfirm] = useState(false);
 const [isDeleting, setIsDeleting] = useState(false);

 const fetchNote = useCallback(async () => {
 try {
 setLoading(true);
 setError(null);
 const data = await notesApi.getNoteById(id);
 setNote(data);
 } catch (err) {
 const formatted = handleApiError(err);
 if (formatted.status === 404) {
 toast.error('Note not found');
 navigate(ROUTES.NOTES, { replace: true });
 } else {
 setError(formatted);
 }
 } finally {
 setLoading(false);
 }
 }, [id, navigate]);

 useEffect(() => {
 fetchNote();
 }, [fetchNote]);

 // Poll while processing so the summary appears without a manual refresh.
 useEffect(() => {
 if (note?.processingStatus !== 'pending') return undefined;
 const timer = setInterval(async () => {
 if (document.hidden) return;
 try {
 const data = await notesApi.getNoteById(id, { forceFresh: true });
 setNote(data);
 } catch { /* keep polling quietly */ }
 }, 8000);
 return () => clearInterval(timer);
 }, [note?.processingStatus, id]);

 const handleRetryProcessing = async () => {
 try {
 const updated = await notesApi.reprocessNote(id);
 setNote((prev) => ({ ...prev, ...updated, processingStatus: 'pending' }));
 toast.success('Processing restarted');
 } catch (err) {
 toast.error(handleApiError(err).message || 'Could not restart processing');
 }
 };

 const handleDeleteConfirm = async () => {
 setIsDeleting(true);
 setShowConfirm(false);
 try {
 await notesApi.deleteNote(id);
 toast.success('Note deleted successfully');
 navigate(ROUTES.NOTES);
 } catch {
 toast.error('Could not delete note. Please try again.');
 } finally {
 setIsDeleting(false);
 }
 };

 const summaryText = typeof note?.summary === 'string' ? note.summary.trim() : '';
 const topics = Array.isArray(note?.extractedTopics) ? note.extractedTopics : [];

 if (loading) {
 return (
 <div className="font-sans antialiased text-on-surface">
 <div className="h-11 w-72 bg-surface-container rounded-xl animate-pulse mb-4" />
 <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
 <div className="premium-card h-[420px] lg:h-[calc(100dvh-260px)] lg:min-h-[480px] animate-pulse" />
 <div className="premium-card h-[420px] lg:h-[calc(100dvh-260px)] lg:min-h-[480px] animate-pulse" />
 </div>
 <div className="premium-card h-16 mt-4 animate-pulse" />
 </div>
 );
 }

 if (error) {
 return (
 <div className="font-sans space-y-6 pt-4 text-left">
 <ErrorBanner message={error.message} onRetry={fetchNote} />
 <div className="premium-card p-6 space-y-3">
 <h2 className="text-base font-bold">Note could not be loaded</h2>
 <p className="text-[13px] font-semibold text-secondary">This is a loading problem. Retry, or go back to your notes.</p>
 <div className="flex gap-3">
 <button onClick={fetchNote} className="text-[13px] font-bold text-primary hover:underline">Retry</button>
 <button onClick={() => navigate(ROUTES.NOTES)} className="text-[13px] font-bold text-primary hover:underline">Back to notes</button>
 </div>
 </div>
 </div>
 );
 }

 if (!note) return null;

 const statusLabel = note.processingStatus === 'ready' ? 'Ready' : note.processingStatus === 'failed' ? 'Processing failed' : 'Processing';
 const meta = [note.pageCount ? `${note.pageCount} pages` : null, `Uploaded ${formatDate(note.createdAt)}`, note.subject || null, statusLabel].filter(Boolean).join(' · ');
 const quizDisabled = Boolean(note.processingStatus && note.processingStatus !== 'ready');

 return (
 <div className="font-sans antialiased text-on-surface pb-4">
 <PageHeader
 className="!mb-4"
 icon={FileText}
 title={note.title}
 subtitle={
 <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] font-semibold text-secondary">
 <Link className="text-primary hover:underline flex items-center gap-1" to={ROUTES.NOTES}>
 <span aria-hidden="true" className="material-symbols-outlined text-[14px]">arrow_back</span>
 Back to My Notes
 </Link>
 <span aria-hidden="true">·</span>
 <span>{meta}</span>
 </span>
 }
 action={
 <div className="flex items-center gap-2 select-none">
 <Button variant="secondary" size="sm" onClick={() => navigate(ROUTES.CHAT, { state: { noteId: note.id, noteTitle: note.title } })} className="flex items-center gap-1.5 h-10 px-4 text-sm">
 <span aria-hidden="true" className="material-symbols-outlined text-[16px]">smart_toy</span>
 Ask AI
 </Button>
 <Button variant="primary" size="sm" disabled={quizDisabled} onClick={() => navigate(ROUTES.QUIZ_GENERATE, { state: { noteId: note.id, noteTitle: note.title } })} className="h-10 px-4 text-sm">
 Generate Quiz
 </Button>
 </div>
 }
 />

 {citedExcerpt && (
 <div className="rounded-xl border border-warning/30 bg-warning-light px-4 py-2.5 mb-4 text-left">
 <p className="text-[13px] font-semibold text-on-surface">Cited in chat: excerpt {citedExcerpt} of this note, in document order. Exact page numbers are not stored, so use the summary and topics to locate it in the PDF.</p>
 </div>
 )}

 {/* Main row: summary left (own scroll), preview right, equal height */}
 <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
 <section className="premium-card !p-0 flex flex-col overflow-hidden min-w-0 h-[480px] lg:h-[calc(100dvh-264px)] lg:min-h-[500px]" aria-label="AI summary">
 <div className="h-[44px] shrink-0 bg-surface-container-low border-b border-outline-variant flex items-center gap-2 px-4 select-none">
 <span aria-hidden="true" className="material-symbols-outlined text-on-surface text-[18px]">auto_awesome</span>
 <span className="text-[12px] text-secondary uppercase font-bold tracking-wider">AI Summary</span>
 {note.processingStatus === 'pending' && <span className="ml-auto text-[12px] font-semibold text-warning">Processing, updates on its own</span>}
 </div>
 <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 text-left text-sm text-secondary leading-relaxed font-medium">
 {summaryText ? <MarkdownText text={summaryText} /> : (
 <p className="italic text-[13px]">{note.processingStatus === 'pending' ? 'Summary is still being generated.' : note.processingStatus === 'failed' ? 'Summary could not be generated for this note.' : 'No summary available for this note.'}</p>
 )}
 {note.processingStatus === 'failed' && (
 <button onClick={handleRetryProcessing} className="mt-3 px-3 py-1.5 bg-action text-on-action rounded-lg text-[13px] font-bold">Retry processing</button>
 )}
 </div>
 </section>

 <section className="premium-card !p-0 flex flex-col overflow-hidden min-w-0 h-[560px] lg:h-[calc(100dvh-264px)] lg:min-h-[500px]" aria-label="PDF preview">
 <div className="h-[44px] shrink-0 bg-surface-container-low border-b border-outline-variant flex items-center justify-between px-4 select-none">
 <span className="text-[12px] text-secondary uppercase font-bold tracking-wider">PDF Preview</span>
 {note.fileUrl && (
 <a className="text-primary flex items-center gap-1 hover:underline text-[13px] font-semibold" href={note.fileUrl} target="_blank" rel="noopener noreferrer">
 <span>Open Original</span>
 <span aria-hidden="true" className="material-symbols-outlined text-[14px]">open_in_new</span>
 </a>
 )}
 </div>
 <div className="relative flex-1 min-h-0 bg-surface-container-low">
 {note.fileUrl ? (
 <Suspense fallback={<div className="absolute inset-0 flex items-center justify-center text-[13px] font-medium text-secondary">Loading PDF preview...</div>}>
 <PdfPreview key={note.fileUrl} url={note.fileUrl.split('#')[0]} />
 </Suspense>
 ) : (
 <div className="absolute inset-0 p-8 text-center flex flex-col items-center justify-center gap-2">
 <span aria-hidden="true" className="material-symbols-outlined text-secondary text-[48px]">find_in_page</span>
 <p className="text-body font-medium text-secondary">PDF preview not available</p>
 </div>
 )}
 </div>
 </section>
 </div>

 {/* Bottom slim row: topics + secondary actions, necessary space only */}
 <div className="premium-card !px-4 !py-3 mt-4 flex flex-col xl:flex-row xl:items-center gap-3 text-left">
 <div className="flex items-start gap-2 min-w-0 flex-1">
 <span aria-hidden="true" className="material-symbols-outlined text-on-surface text-[18px] mt-0.5 shrink-0">push_pin</span>
 <div className="min-w-0">
 <span className="text-[12px] font-bold text-on-surface uppercase tracking-wider">Topics{topics.length > 0 ? ` (${topics.length})` : ''}</span>
 {topics.length > 0 ? (
 <div className="flex flex-wrap gap-1.5 mt-1.5">
 {topics.map((topic, i) => (
 <button key={i} onClick={() => navigate(ROUTES.QUIZ_GENERATE, { state: { noteId: note.id, noteTitle: note.title, topic } })} title={`Generate a quiz on ${topic}`} className="px-2.5 py-1 bg-surface-container hover:bg-surface-container text-secondary rounded-full text-[12px] border border-outline-variant hover:border-on-surface transition-colors select-none font-semibold">
 {topic}
 </button>
 ))}
 </div>
 ) : <p className="text-[13px] text-secondary font-medium mt-0.5">No topics extracted yet.</p>}
 </div>
 </div>
 <div className="flex flex-wrap items-center gap-2 shrink-0 select-none">
 <Button variant="secondary" size="sm" onClick={() => navigate(ROUTES.PLANNER_CREATE, { state: { topic: note.title } })} className="h-9 px-3 text-[13px] flex items-center gap-1.5">
 <span aria-hidden="true" className="material-symbols-outlined text-[16px]">calendar_add_on</span>
 Add to Study Plan
 </Button>
 <button disabled={isDeleting} onClick={() => setShowConfirm(true)} className="h-9 px-3 border border-transparent text-danger font-semibold rounded-lg flex items-center gap-1.5 text-[13px] hover:bg-danger-light hover:border-danger/30 transition-colors disabled:opacity-50">
 <span aria-hidden="true" className="material-symbols-outlined text-[16px]">delete</span>
 Delete Note
 </button>
 </div>
 </div>

 <ConfirmDialog
 open={showConfirm}
 title="Delete this note?"
 body="This will also delete all quizzes from this note. This action cannot be undone."
 confirmLabel="Delete note"
 danger={true}
 onConfirm={handleDeleteConfirm}
 onCancel={() => setShowConfirm(false)}
 />
 </div>
 );
};

export default NoteDetail;
