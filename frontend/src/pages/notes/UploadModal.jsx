import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '../../constants/routes';
import * as notesApi from '../../api/notesApi';
import { operationErrorMessage } from '../../utils/handleApiError';
import { validateFile } from '../../utils/validators';
import ErrorBanner from '../../components/ui/ErrorBanner';
import Button from '../../components/ui/Button';
import { useFocusTrap } from '../../hooks/useFocusTrap';

const UploadModal = ({ isOpen, onClose, onUploadSuccess }) => {
  const navigate = useNavigate();
  const abortRef = useRef(null);
  const [uploadedNote, setUploadedNote] = useState(null);
  const [duplicate, setDuplicate] = useState(null);
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [uploadState, setUploadState] = useState('idle');
  // idle | uploading | processing | success | error | duplicate
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);

  // Drag state
  const [dragOver, setDragOver] = useState(false);
  const dialogRef = useFocusTrap(isOpen, () => {
    if (uploadState !== 'uploading' && uploadState !== 'processing') onClose();
  });

  useEffect(() => {
    if (!isOpen || uploadState !== 'success' || !uploadedNote?.id) return undefined;
    if (uploadedNote.processingStatus && uploadedNote.processingStatus !== 'pending') return undefined;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const fresh = await notesApi.getNoteById(uploadedNote.id, { forceFresh: true });
        setUploadedNote(fresh);
        if (fresh.processingStatus !== 'pending') onUploadSuccess(true);
      } catch { /* keep polling */ }
    }, 8000);
    return () => clearInterval(timer);
  }, [isOpen, uploadState, uploadedNote?.id, uploadedNote?.processingStatus, onUploadSuccess]);

  if (!isOpen) return null;

  const handleFileSelect = (selectedFile) => {
    const err = validateFile(selectedFile, 'notes');
    if (err) {
      setError(err);
      return;
    }
    setFile(selectedFile);
    setError(null);
    // Auto-populate title from filename without extension
    const nameWithoutExt = selectedFile.name.replace(/\.[^/.]+$/, '');
    setTitle(nameWithoutExt);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setDragOver(true);
  };

  const handleDragLeave = () => {
    setDragOver(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelect(e.target.files[0]);
    }
  };

  const handleRemove = () => {
    setFile(null);
    setTitle('');
    setError(null);
  };

  const handleUpload = async () => {
    if (!file) {
      setError('Please select a file');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', title || file.name);
    if (subject) {
      formData.append('subject', subject);
    }

    setUploadState('uploading');
    setError(null);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const note = await notesApi.uploadNote(formData, (pct) => {
        setProgress(pct);
        if (pct === 100) {
          setUploadState('processing');
        }
      }, controller.signal);
      setUploadedNote(note);
      setUploadState('success');
      onUploadSuccess();
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || controller.signal.aborted) {
        setUploadState('idle');
        setProgress(0);
        setError('Upload cancelled. The file was not sent.');
        return;
      }
      if (err?.response?.status === 409 && err.response.data?.code === 'DUPLICATE_NOTE') {
        setDuplicate(err.response.data.existing || null);
        setUploadState('duplicate');
        setProgress(0);
        return;
      }
      setUploadState('error');
      setError(operationErrorMessage(err,
        'The upload took longer than expected and may still finish on the server. Check My Notes for this file before uploading it again.'));
    } finally {
      abortRef.current = null;
    }
  };

  const resetModal = () => {
    setFile(null);
    setTitle('');
    setSubject('');
    setProgress(0);
    setUploadState('idle');
    setError(null);
    setUploadedNote(null);
    setDuplicate(null);
  };

  const handleModalClose = () => {
    if (uploadState === 'uploading' || uploadState === 'processing') return;
    onClose();
    resetModal();
  };

  // Format file size helper
  const formatSize = (bytes) => {
    if (!bytes) return '0.0 MB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  return createPortal(
    <div
      className="app-overlay bg-black/50 z-[100] flex items-center justify-center backdrop-blur-sm font-sans transition-all duration-300 p-4"
      onClick={handleModalClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Upload notes"
        className="w-full max-w-[600px] bg-surface-container-lowest border border-outline-variant rounded-xl p-6 flex flex-col relative shadow-xl transition-all"
        onClick={(e) => e.stopPropagation()}
      >
        {/* HEADER */}
        <div className="flex justify-between items-center pb-4 mb-4 border-b border-outline-variant select-none">
          <h2 className="text-[16px] font-bold text-on-surface ">Upload note</h2>
          {(uploadState !== 'uploading' && uploadState !== 'processing') && (
            <button
              type="button"
              aria-label="Close upload dialog"
              onClick={handleModalClose}
              className="text-secondary hover:text-on-surface transition-colors flex items-center justify-center w-8 h-8 rounded-full hover:bg-surface-container-high/30"
            >
              <span aria-hidden="true" className="material-symbols-outlined !text-[20px]">close</span>
            </button>
          )}
        </div>

        {/* ERROR STATE INLINE VIEW */}
        {error && uploadState !== 'idle' && uploadState !== 'error' && (
          <div className="mb-4">
            <ErrorBanner message={error} />
          </div>
        )}

        {/* IDLE STATE */}
        {uploadState === 'idle' && (
          <div className="space-y-4">
            {/* DROP ZONE */}
            {!file ? (
              <button
                type="button"
                aria-label="Choose a PDF file to upload, or drop one here"
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => document.getElementById('file-input').click()}
                className={`w-full h-[200px] rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-2 transition-all cursor-pointer group ${
                  dragOver
                    ? 'border-on-surface bg-surface-container'
                    : 'border-outline-variant bg-surface-container hover:border-on-surface hover:bg-surface-container'
                }`}
              >
                <input
                  id="file-input"
                  type="file"
                  accept=".pdf"
                  className="hidden"
                  onChange={handleFileChange}
                />
                <span aria-hidden="true" className="material-symbols-outlined !text-[40px] text-secondary group-hover:text-on-surface transition-colors">
                  cloud_upload
                </span>
                <p className="text-sm font-semibold text-secondary">
                  Drop your PDF here or{' '}
                  <span className="text-primary font-bold underline underline-offset-4">
                    Browse files
                  </span>
                </p>
                <p className="text-[13px] text-secondary font-medium">Max 20 MB · PDF only</p>
              </button>
            ) : (
              /* FILE SELECTED STATE */
              <div className="w-full p-4 rounded-lg border border-outline bg-surface-container-lowest backdrop-blur-sm flex items-center justify-between shadow-sm">
                <div className="flex items-center gap-3">
                  <span aria-hidden="true" className="material-symbols-outlined text-danger !text-[24px] font-fill-1 animate-pulse">
                    description
                  </span>
                  <div className="text-left">
                    <p className="text-sm font-bold text-secondary truncate max-w-[320px]">
                      {file.name}
                    </p>
                    <p className="text-[13px] text-secondary font-semibold">{formatSize(file.size)}</p>
                  </div>
                  <span aria-hidden="true" className="material-symbols-outlined text-[#10b981] !text-[18px] font-fill-1">
                    check_circle
                  </span>
                </div>
                <button
                  onClick={handleRemove}
                  className="text-primary text-[12px] font-bold hover:underline"
                >
                  Remove
                </button>
              </div>
            )}

            {error && (
              <p className="text-danger text-[13px] text-left font-bold mt-1">{error}</p>
            )}

            {/* FORM FIELDS */}
            <div className="space-y-4 text-left">
              <div className="space-y-1.5">
                <label htmlFor="upload-title" className="text-[13px] font-bold text-on-surface ">Title (optional)</label>
                <input
                  id="upload-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full h-input_height px-3 rounded-lg border border-outline bg-surface-container-lowest focus:border-on-surface focus:ring-2 focus:ring-primary/20 outline-none text-sm font-semibold transition-all"
                  placeholder="e.g. Anatomy Week 4, Contract Law Chapter 2"
                  type="text"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="upload-subject" className="text-[13px] font-bold text-on-surface ">Subject tag</label>
                <input
                  id="upload-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full h-input_height px-3 rounded-lg border border-outline bg-surface-container-lowest focus:border-on-surface focus:ring-2 focus:ring-primary/20 outline-none text-sm font-semibold transition-all"
                  placeholder="e.g. Biology, Law, Accounting, History"
                  type="text"
                />
              </div>
            </div>

            {/* FOOTER */}
            <div className="flex justify-between items-center pt-6 border-t border-outline-variant">
              <Button
                variant="secondary"
                onClick={handleModalClose}
                className="px-5"
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={handleUpload}
                disabled={!file}
                className="px-6 flex items-center gap-2"
              >
                Upload and analyze{' '}
                <span aria-hidden="true" className="material-symbols-outlined !text-[18px]">arrow_forward</span>
              </Button>
            </div>
          </div>
        )}

        {/* UPLOADING STATE */}
        {uploadState === 'uploading' && (
          <div className="py-12 space-y-6">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-3">
                <span aria-hidden="true" className="material-symbols-outlined text-secondary !text-[20px]">
                  description
                </span>
                <span className="text-sm font-bold text-secondary truncate max-w-[400px]">
                  {file?.name}
                </span>
              </div>
            </div>
            <div className="space-y-3">
              <div className="w-full h-[8px] bg-surface-container rounded-full overflow-hidden" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
                <div
                  className="h-full rounded-full transition-all duration-200"
                  style={{ width: `${progress}%`, background: 'rgb(var(--c-primary))' }}
                ></div>
              </div>
              <div className="flex justify-between items-center">
                <p className="text-secondary text-[13px] font-bold">
                  Uploading, large files on a slow connection can take a few minutes...{' '}
                  <span className="font-semibold font-data-mono">{progress}%</span>
                </p>
                <button
                  onClick={() => abortRef.current?.abort()}
                  className="text-primary text-[13px] font-bold hover:underline"
                >
                  Cancel upload
                </button>
              </div>
            </div>
          </div>
        )}

        {/* PROCESSING STATE */}
        {uploadState === 'processing' && (
          <div className="py-12 flex flex-col items-center justify-center text-center">
            <div className="w-12 h-12 rounded-full bg-surface-container flex items-center justify-center mb-4 ">
              <span aria-hidden="true" className="material-symbols-outlined text-on-surface animate-spin !text-[24px]">
                autorenew
              </span>
            </div>
            <p className="text-sm font-bold text-secondary mb-1">
              AI is analyzing your notes...
            </p>
            <p className="text-[13px] text-secondary font-medium">The file is uploaded. The server is reading it now, which usually takes 10 to 30 seconds. This step cannot be cancelled.</p>
          </div>
        )}

        {/* SUCCESS STATE */}
        {uploadState === 'success' && (
          <div className="py-12 flex flex-col items-center justify-center text-center">
            <div className="w-12 h-12 rounded-full bg-[#10b981]/15 flex items-center justify-center mb-4 scale-110 duration-500 transition-all">
              <span aria-hidden="true" className="material-symbols-outlined text-[#10b981] !text-[28px] font-fill-1">
                check_circle
              </span>
            </div>
            <p className="text-sm font-bold text-secondary mb-1">
              {uploadedNote?.processingStatus === 'failed'
                ? 'Uploaded, but processing failed. Open the note to retry.'
                : uploadedNote?.processingStatus === 'pending'
                  ? 'Uploaded. Processing is still running.'
                  : 'Note ready. Processing complete.'}
            </p>
            <p className="text-[13px] text-secondary font-semibold mb-4">
              {uploadedNote?.title || title || file?.name}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" disabled={Boolean(uploadedNote?.processingStatus && uploadedNote.processingStatus !== 'ready')}
                onClick={() => { onClose(); resetModal(); navigate(ROUTES.QUIZ_GENERATE, { state: { noteId: uploadedNote.id, noteTitle: uploadedNote.title } }); }}
                className="px-4">Generate quiz</Button>
              <Button variant="secondary"
                onClick={() => { onClose(); resetModal(); navigate(ROUTES.CHAT, { state: { noteId: uploadedNote.id, noteTitle: uploadedNote.title } }); }}
                className="px-4">Ask AI</Button>
              <Button variant="secondary"
                onClick={() => { onClose(); resetModal(); navigate(`/app/notes/${uploadedNote.id}`); }}
                className="px-4">View note</Button>
              <Button variant="secondary" onClick={handleModalClose} className="px-4">Done</Button>
            </div>
          </div>
        )}

        {/* DUPLICATE STATE */}
        {uploadState === 'duplicate' && (
          <div className="py-10 flex flex-col items-center justify-center text-center">
            <div className="w-12 h-12 rounded-full bg-surface-container flex items-center justify-center mb-4">
              <span aria-hidden="true" className="material-symbols-outlined text-on-surface !text-[24px]">content_copy</span>
            </div>
            <p className="text-sm font-bold text-secondary mb-1">You already uploaded this file</p>
            <p className="text-[13px] text-secondary font-semibold mb-1">
              {duplicate?.title || file?.name}
            </p>
            <p className="text-[13px] text-secondary font-medium mb-4">
              {duplicate?.processingStatus === 'pending'
                ? 'That copy is still processing. No quota was used for this attempt.'
                : 'The existing copy is in your notes. No quota was used for this attempt.'}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {duplicate?.id && (
                <Button variant="primary"
                  onClick={() => { onClose(); resetModal(); navigate(`/app/notes/${duplicate.id}`); }}
                  className="px-4">Open existing note</Button>
              )}
              <Button variant="secondary" onClick={handleModalClose} className="px-4">Cancel</Button>
            </div>
          </div>
        )}

        {/* ERROR STATE */}
        {uploadState === 'error' && (
          <div className="space-y-6 pt-4">
            <ErrorBanner message={error} />
            <div className="flex justify-end pt-4">
              <Button
                variant="primary"
                onClick={() => setUploadState('idle')}
                className="px-5"
              >
                Try again
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export default UploadModal;
