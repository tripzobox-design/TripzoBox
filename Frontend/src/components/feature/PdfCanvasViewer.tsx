import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileText, Loader2, ZoomIn, ZoomOut } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfCanvasViewerProps {
  url: string;
  fileName?: string;
  allowDownload?: boolean;
}

export const PdfCanvasViewer: React.FC<PdfCanvasViewerProps> = ({
  url,
  fileName,
  allowDownload = true,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const pagesHostRef = useRef<HTMLDivElement>(null);
  const [numPages, setNumPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [containerWidth, setContainerWidth] = useState(640);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const nextWidth = Math.max(240, el.clientWidth - 24);
      setContainerWidth((prev) => (Math.abs(prev - nextWidth) >= 8 ? nextWidth : prev));
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    let loadedDoc: pdfjsLib.PDFDocumentProxy | null = null;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    const controller = new AbortController();

    setLoading(true);
    setError('');
    setNumPages(0);
    setPdfDoc(null);

    (async () => {
      try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) {
          throw new Error(`Failed to fetch PDF (${res.status})`);
        }
        const buffer = await res.arrayBuffer();
        if (!active) return;

        loadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(buffer),
        });
        const doc = await loadingTask.promise;
        if (!active) {
          await doc.cleanup().catch(() => {});
          await loadingTask?.destroy().catch(() => {});
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
      } catch (err: any) {
        if (!active || err?.name === 'AbortError') return;
        setError('Unable to render this PDF inline on this device.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
      if (loadedDoc) {
        void loadedDoc.cleanup().catch(() => {});
      }
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [url]);

  useEffect(() => {
    const host = pagesHostRef.current;
    if (!host || !pdfDoc) return;

    let cancelled = false;
    const activeRenderTasks: Array<{ cancel: () => void }> = [];

    (async () => {
      host.innerHTML = '';
      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

      for (let pageNumber = 1; pageNumber <= pdfDoc.numPages; pageNumber++) {
        if (cancelled) return;
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = Math.max(0.4, (containerWidth / baseViewport.width) * zoom);
        const cssViewport = page.getViewport({ scale: fitScale });
        const renderViewport = page.getViewport({ scale: fitScale * dpr });

        const pageCard = window.document.createElement('div');
        pageCard.className = 'mx-auto bg-white shadow-sm rounded-lg overflow-hidden border border-gray-200';
        pageCard.style.width = `${Math.floor(cssViewport.width)}px`;

        const canvas = window.document.createElement('canvas');
        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = `${Math.floor(cssViewport.width)}px`;
        canvas.style.height = `${Math.floor(cssViewport.height)}px`;
        canvas.style.display = 'block';
        canvas.setAttribute(
          'aria-label',
          `${fileName || 'Document'} - Page ${pageNumber} of ${pdfDoc.numPages}`
        );

        pageCard.appendChild(canvas);
        host.appendChild(pageCard);

        const ctx = canvas.getContext('2d');
        if (ctx) {
          const task = page.render({ canvas, canvasContext: ctx, viewport: renderViewport });
          activeRenderTasks.push(task);
          try {
            await task.promise;
          } catch (err: any) {
            if (err?.name !== 'RenderingCancelledException' && !cancelled) {
              setError('A page in this PDF could not be displayed cleanly.');
            }
          }
        }
      }
    })();

    return () => {
      cancelled = true;
      activeRenderTasks.forEach((task) => {
        try {
          task.cancel();
        } catch {
          // Ignore already completed render tasks
        }
      });
    };
  }, [pdfDoc, containerWidth, zoom, fileName]);

  return (
    <div
      ref={containerRef}
      onContextMenu={(e) => {
        if (!allowDownload) e.preventDefault();
      }}
      className="rounded-xl border border-border bg-gray-100 overflow-hidden"
    >
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white border-b border-gray-200 text-xs">
        <div className="inline-flex items-center gap-1.5 font-semibold text-gray-700 min-w-0">
          <FileText className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span className="truncate">
            {numPages > 0 ? `${numPages} page${numPages > 1 ? 's' : ''}` : 'PDF Document'}
          </span>
          {!allowDownload && (
            <span className="ml-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">
              View only
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
            disabled={zoom <= 0.75 || loading}
            aria-label="Zoom out PDF"
            className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="min-w-[44px] text-center font-semibold text-gray-700">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2, Number((z + 0.25).toFixed(2))))}
            disabled={zoom >= 2 || loading}
            aria-label="Zoom in PDF"
            className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Rendered PDF Pages Canvas Host */}
      <div className="max-h-[55dvh] min-h-[260px] overflow-auto p-2.5 sm:p-3">
        {loading && (
          <div className="flex flex-col items-center justify-center py-14 gap-2 text-xs text-gray-500">
            <Loader2 className="w-5 h-5 animate-spin text-primary" />
            <span>Rendering PDF pages...</span>
          </div>
        )}

        {error && !loading && (
          <div className="py-10 px-4 text-center space-y-3">
            <p className="text-sm text-gray-600">{error}</p>
            {allowDownload && (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary text-white text-xs font-semibold hover:bg-primary-hover"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open PDF</span>
              </a>
            )}
          </div>
        )}

        <div ref={pagesHostRef} className="space-y-3" />
      </div>
    </div>
  );
};
