import React, { useEffect, useRef, useState, useCallback } from 'react';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Real pdf.js canvas renderer. The browser/extension PDF viewer in an
// iframe ignored fit-to-width hints and rendered pages cropped at 100%
// zoom, so pages are drawn here scaled exactly to the container width.
const PdfPreview = ({ url }) => {
 const containerRef = useRef(null);
 const canvasRef = useRef(null);
 const docRef = useRef(null);
 const [status, setStatus] = useState('loading');
 const [numPages, setNumPages] = useState(0);
 const [page, setPage] = useState(1);
 const [zoom, setZoom] = useState(1);
 const [containerWidth, setContainerWidth] = useState(0);
 const [retryKey, setRetryKey] = useState(0);

 useEffect(() => {
 const el = containerRef.current;
 if (!el) return undefined;
 const observer = new ResizeObserver((entries) => {
 const width = entries[0]?.contentRect?.width || 0;
 setContainerWidth((prev) => (Math.abs(prev - width) > 1 ? width : prev));
 });
 observer.observe(el);
 return () => observer.disconnect();
 }, []);

 useEffect(() => {
 let cancelled = false;
 let loadingTask = null;
 (async () => {
 try {
 const pdfjs = await import('pdfjs-dist');
 pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
 // Plain GET first: pdf.js range requests would trigger a CORS
 // preflight that signed storage URLs may not answer.
 const response = await fetch(url);
 if (!response.ok) throw new Error(`PDF fetch failed: ${response.status}`);
 const data = await response.arrayBuffer();
 if (cancelled) return;
 loadingTask = pdfjs.getDocument({ data });
 const doc = await loadingTask.promise;
 if (cancelled) return; // teardown is loadingTask.destroy() in cleanup
 docRef.current = doc;
 setNumPages(doc.numPages);
 setStatus('ready');
 } catch {
 if (!cancelled) setStatus('error');
 }
 })();
 return () => {
 cancelled = true;
 docRef.current = null;
 // pdf.js 6 removed PDFDocumentProxy.destroy(); teardown moved to
 // the loading task. Calling doc.destroy() here threw on unmount
 // and crashed navigation away from the note page.
 if (loadingTask) loadingTask.destroy().catch(() => {});
 };
 }, [url, retryKey]);

 useEffect(() => {
 if (status !== 'ready' || !docRef.current || !canvasRef.current || containerWidth === 0) return undefined;
 let cancelled = false;
 let renderTask = null;
 (async () => {
 try {
 const pdfPage = await docRef.current.getPage(page);
 if (cancelled || !canvasRef.current) return;
 const baseViewport = pdfPage.getViewport({ scale: 1 });
 const fitScale = containerWidth / baseViewport.width;
 const dpr = window.devicePixelRatio || 1;
 const viewport = pdfPage.getViewport({ scale: fitScale * zoom * dpr });
 const canvas = canvasRef.current;
 canvas.width = Math.floor(viewport.width);
 canvas.height = Math.floor(viewport.height);
 canvas.style.width = `${Math.floor(containerWidth * zoom)}px`;
 canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
 renderTask = pdfPage.render({ canvas, viewport });
 await renderTask.promise;
 } catch (err) {
 if (!cancelled && err?.name !== 'RenderingCancelledException') setStatus('error');
 }
 })();
 return () => { cancelled = true; if (renderTask) renderTask.cancel(); };
 }, [status, page, zoom, containerWidth]);

 const zoomBy = useCallback((delta) => {
 setZoom((z) => Math.min(3, Math.max(0.5, Math.round((z + delta) * 100) / 100)));
 }, []);

 const btn = 'px-2.5 py-1 rounded-md text-[13px] font-semibold text-secondary hover:bg-surface-container disabled:opacity-40 disabled:pointer-events-none transition-colors';

 return (
 <div className="flex flex-col h-full">
 <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-outline-variant bg-surface-container-low select-none">
 <div className="flex items-center gap-1">
 <button type="button" className={btn} disabled={status !== 'ready' || page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} aria-label="Previous page">Prev</button>
 <span className="text-[13px] text-secondary font-medium min-w-[92px] text-center">
 {status === 'ready' ? `Page ${page} of ${numPages}` : 'Loading'}
 </span>
 <button type="button" className={btn} disabled={status !== 'ready' || page >= numPages} onClick={() => setPage((p) => Math.min(numPages, p + 1))} aria-label="Next page">Next</button>
 </div>
 <div className="flex items-center gap-1">
 <button type="button" className={btn} disabled={status !== 'ready' || zoom <= 0.5} onClick={() => zoomBy(-0.25)} aria-label="Zoom out">-</button>
 <span className="text-[13px] text-secondary font-medium min-w-[44px] text-center">{Math.round(zoom * 100)}%</span>
 <button type="button" className={btn} disabled={status !== 'ready' || zoom >= 3} onClick={() => zoomBy(0.25)} aria-label="Zoom in">+</button>
 <button type="button" className={btn} disabled={status !== 'ready' || zoom === 1} onClick={() => setZoom(1)}>Fit width</button>
 </div>
 </div>
 <div ref={containerRef} className="relative flex-1 overflow-auto bg-surface-container-low">
 {status === 'loading' && (
 <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-8 text-center">
 <span aria-hidden="true" className="material-symbols-outlined text-secondary text-[40px] animate-spin">progress_activity</span>
 <p className="text-[13px] font-medium text-secondary">Loading PDF preview...</p>
 </div>
 )}
 {status === 'error' && (
 <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-8 text-center">
 <span aria-hidden="true" className="material-symbols-outlined text-secondary text-[48px]">find_in_page</span>
 <p className="text-body font-medium text-secondary">PDF preview could not be loaded here.</p>
 <div className="flex items-center gap-4">
 <button type="button" onClick={() => { setStatus('loading'); setRetryKey((k) => k + 1); }} className="text-[13px] font-bold text-primary hover:underline">Retry</button>
 <a href={url} target="_blank" rel="noopener noreferrer" className="text-[13px] font-bold text-primary hover:underline">Open Original</a>
 </div>
 </div>
 )}
 <canvas
 ref={canvasRef}
 role="img"
 aria-label={status === 'ready' ? `PDF preview, page ${page} of ${numPages}. Use Open Original for selectable text.` : 'PDF preview'}
 className={`block mx-auto bg-white shadow-sm ${status === 'ready' ? '' : 'invisible'}`}
 >
 PDF preview page {page} of {numPages}. Use Open Original to read the document text.
 </canvas>
 </div>
 </div>
 );
};

export default PdfPreview;
