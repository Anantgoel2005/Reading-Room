"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

export type PdfOutlineItem = {
  title: string;
  page: number;
  level: number;
};

type Props = {
  url: string;
  title: string;
  initialProgress: number;
  onProgress: (progress: number) => void;
  onOutline?: (items: PdfOutlineItem[]) => void;
  onPageChange?: (page: number, pages: number) => void;
  jumpRequest?: { page: number; token: number } | null;
};

type FitMode = "page" | "width" | "custom";

const PDF_PREFS_KEY = "reading-room:pdf-prefs";
const LEGACY_PDF_PREFS_KEY = "mouseion:pdf-prefs";

function loadPdfPrefs(): { fit: FitMode; zoom: number } {
  try {
    const raw =
      window.localStorage.getItem(PDF_PREFS_KEY) ??
      window.localStorage.getItem(LEGACY_PDF_PREFS_KEY);
    if (!raw) return { fit: "page", zoom: 1 };
    const parsed = JSON.parse(raw);
    const fit: FitMode =
      parsed?.fit === "width" || parsed?.fit === "custom" ? parsed.fit : "page";
    const zoom = Number(parsed?.zoom);
    return {
      fit,
      zoom: Number.isFinite(zoom) ? Math.max(0.4, Math.min(3, zoom)) : 1,
    };
  } catch {
    return { fit: "page", zoom: 1 };
  }
}

function savePdfPrefs(fit: FitMode, zoom: number) {
  try {
    window.localStorage.setItem(PDF_PREFS_KEY, JSON.stringify({ fit, zoom }));
  } catch {
    // Ignore storage unavailability in restricted contexts.
  }
}

async function resolveOutline(
  pdf: any,
  nodes: any[],
  level = 0,
  isCancelled: () => boolean,
): Promise<PdfOutlineItem[]> {
  const result: PdfOutlineItem[] = [];
  if (!Array.isArray(nodes)) return result;

  for (const node of nodes) {
    if (isCancelled()) break;
    const title = String(node?.title || "").trim();
    if (title && node?.dest) {
      try {
        const dest =
          typeof node.dest === "string" ? await pdf.getDestination(node.dest) : node.dest;
        if (isCancelled()) break;
        if (Array.isArray(dest) && dest[0] != null) {
          const index = await pdf.getPageIndex(dest[0]);
          if (Number.isInteger(index) && index >= 0 && index < pdf.numPages) {
            result.push({ title, page: index + 1, level: Math.min(level, 3) });
          }
        }
      } catch {
        // Skip broken outline destinations without losing the rest of the outline.
      }
    }
    if (Array.isArray(node?.items) && node.items.length > 0 && level < 3) {
      const children = await resolveOutline(pdf, node.items, level + 1, isCancelled);
      result.push(...children);
    }
  }
  return result;
}

export default function PdfReader({
  url,
  title,
  initialProgress,
  onProgress,
  onOutline,
  onPageChange,
  jumpRequest,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const documentRef = useRef<any>(null);
  const onProgressRef = useRef(onProgress);
  const onOutlineRef = useRef(onOutline);
  const onPageChangeRef = useRef(onPageChange);
  const initialProgressRef = useRef(initialProgress);
  const wheelTotalRef = useRef(0);
  const wheelTimerRef = useRef<number | undefined>(undefined);
  const wheelLockTimerRef = useRef<number | undefined>(undefined);
  const wheelLockRef = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastSavedPageRef = useRef<number | null>(null);
  const pageRef = useRef(1);
  const pagesRef = useRef(0);

  const [prefs] = useState(() => loadPdfPrefs());
  const [page, setPage] = useState(1);
  const [pageDraft, setPageDraft] = useState("1");
  const [pages, setPages] = useState(0);
  const [zoom, setZoom] = useState(prefs.zoom);
  const [fit, setFit] = useState<FitMode>(prefs.fit);
  const [busy, setBusy] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState("");
  const [direction, setDirection] = useState<"next" | "prev">("next");
  const [layoutTick, setLayoutTick] = useState(0);

  useEffect(() => {
    onProgressRef.current = onProgress;
  }, [onProgress]);

  useEffect(() => {
    onOutlineRef.current = onOutline;
  }, [onOutline]);

  useEffect(() => {
    onPageChangeRef.current = onPageChange;
  }, [onPageChange]);

  useEffect(() => {
    initialProgressRef.current = initialProgress;
  }, [url]);

  useEffect(() => {
    pageRef.current = page;
  }, [page]);

  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);

  useEffect(() => {
    savePdfPrefs(fit, zoom);
  }, [fit, zoom]);

  useEffect(() => {
    return () => {
      window.clearTimeout(wheelTimerRef.current);
      window.clearTimeout(wheelLockTimerRef.current);
    };
  }, []);

  const goToPage = useCallback((target: number) => {
    const total = pagesRef.current;
    if (!total) return;
    const current = pageRef.current;
    const next = Math.max(1, Math.min(total, Math.round(target)));
    if (next === current) {
      setPageDraft(String(next));
      return;
    }
    setDirection(next > current ? "next" : "prev");
    setPage(next);
    setPageDraft(String(next));
  }, []);

  useEffect(() => {
    if (!jumpRequest || !pages) return;
    goToPage(jumpRequest.page);
  }, [jumpRequest, pages, goToPage]);

  const changeZoom = useCallback((delta: number) => {
    setFit("custom");
    setZoom((value) => Math.max(0.4, Math.min(3, Number((value + delta).toFixed(2)))));
  }, []);

  useEffect(() => {
    let cancelled = false;
    let task: any;
    let loadedDoc: any;

    setBusy(true);
    setError("");
    setPages(0);
    lastSavedPageRef.current = null;
    documentRef.current = null;
    onOutlineRef.current?.([]);

    import("pdfjs-dist")
      .then(async (pdfjs) => {
        if (cancelled) return;
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        task = pdfjs.getDocument({ url });
        try {
          const pdf = await task.promise;
          if (cancelled) {
            pdf.destroy();
            return;
          }
          loadedDoc = pdf;
          documentRef.current = pdf;
          const restored = Math.max(
            1,
            Math.min(
              pdf.numPages,
              Math.round((initialProgressRef.current / 100) * pdf.numPages) || 1,
            ),
          );
          setPages(pdf.numPages);
          setPage(restored);
          setPageDraft(String(restored));

          pdf
            .getOutline()
            .then((rawOutline: any) =>
              resolveOutline(pdf, rawOutline || [], 0, () => cancelled),
            )
            .then((outline: PdfOutlineItem[]) => {
              if (!cancelled) onOutlineRef.current?.(outline);
            })
            .catch(() => {
              if (!cancelled) onOutlineRef.current?.([]);
            });
        } catch (loadError: any) {
          if (!cancelled) {
            setError(
              loadError?.name === "PasswordException"
                ? "This PDF is password protected. Remove its password before importing it."
                : "This PDF could not be opened. It may be damaged or unsupported.",
            );
          }
        } finally {
          if (!cancelled) setBusy(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBusy(false);
          setError("The PDF reader engine could not be initialized.");
        }
      });

    return () => {
      cancelled = true;
      task?.destroy?.();
      loadedDoc?.destroy?.();
      if (documentRef.current === loadedDoc) {
        documentRef.current = null;
      }
    };
  }, [url]);

  useEffect(() => {
    if (!pages || !documentRef.current) return;
    onPageChangeRef.current?.(page, pages);
    if (lastSavedPageRef.current === page) return;
    lastSavedPageRef.current = page;
    onProgressRef.current(Math.round((page / pages) * 100));
  }, [page, pages]);

  useEffect(() => {
    const onResize = () => setLayoutTick((value) => value + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const pdf = documentRef.current;
    const canvas = canvasRef.current;
    const holder = viewportRef.current;
    if (!pdf || !canvas || !holder || !pages) return;

    let cancelled = false;
    let renderTask: any;
    setRendering(true);
    setError("");
    holder.scrollTo({ top: 0, left: 0 });

    pdf
      .getPage(page)
      .then((pdfPage: any) => {
        if (cancelled) return;
        const natural = pdfPage.getViewport({ scale: 1 });
        const widthScale = Math.max(0.25, (holder.clientWidth - 72) / natural.width);
        const heightScale = Math.max(0.25, (holder.clientHeight - 64) / natural.height);
        const scale =
          fit === "page" ? Math.min(widthScale, heightScale) : fit === "width" ? widthScale : zoom;
        const viewport = pdfPage.getViewport({ scale });
        const ratio = Math.min(window.devicePixelRatio || 1, 2);

        canvas.width = Math.floor(viewport.width * ratio);
        canvas.height = Math.floor(viewport.height * ratio);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;

        const context = canvas.getContext("2d", { alpha: false });
        if (!context) {
          setRendering(false);
          setError("This page could not be rendered.");
          return;
        }
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.fillStyle = "#fff";
        context.fillRect(0, 0, viewport.width, viewport.height);

        renderTask = pdfPage.render({ canvasContext: context, viewport });
        return renderTask.promise;
      })
      .then(() => {
        if (!cancelled) setRendering(false);
      })
      .catch((reason: any) => {
        if (!cancelled && reason?.name !== "RenderingCancelledException") {
          setRendering(false);
          setError("This page could not be rendered.");
        }
      });

    return () => {
      cancelled = true;
      renderTask?.cancel?.();
    };
  }, [page, pages, zoom, fit, layoutTick]);

  useEffect(() => {
    const holder = viewportRef.current;
    if (!holder) return;

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        changeZoom(event.deltaY > 0 ? -0.1 : 0.1);
        return;
      }

      const atTop = holder.scrollTop <= 2;
      const atBottom = holder.scrollTop + holder.clientHeight >= holder.scrollHeight - 2;
      const pageFits = holder.scrollHeight <= holder.clientHeight + 3;
      const atBoundary = event.deltaY > 0 ? atBottom || pageFits : atTop || pageFits;

      if (!atBoundary || wheelLockRef.current) {
        wheelTotalRef.current = 0;
        return;
      }

      wheelTotalRef.current += event.deltaY;
      window.clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = window.setTimeout(() => {
        wheelTotalRef.current = 0;
      }, 240);

      if (Math.abs(wheelTotalRef.current) >= 95) {
        event.preventDefault();
        wheelLockRef.current = true;
        goToPage(pageRef.current + (wheelTotalRef.current > 0 ? 1 : -1));
        wheelTotalRef.current = 0;
        window.clearTimeout(wheelLockTimerRef.current);
        wheelLockTimerRef.current = window.setTimeout(() => {
          wheelLockRef.current = false;
        }, 380);
      }
    };

    holder.addEventListener("wheel", onWheel, { passive: false });
    return () => holder.removeEventListener("wheel", onWheel);
  }, [changeZoom, goToPage]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target?.matches?.("input, textarea, select, [contenteditable=true]")) return;
      if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") {
        event.preventDefault();
        goToPage(pageRef.current + 1);
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        goToPage(pageRef.current - 1);
      } else if (event.key === "Home") {
        event.preventDefault();
        goToPage(1);
      } else if (event.key === "End") {
        event.preventDefault();
        goToPage(pagesRef.current);
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goToPage]);

  const commitPage = () => {
    const parsed = Number.parseInt(pageDraft, 10);
    goToPage(Number.isFinite(parsed) ? parsed : page);
  };

  return (
    <div className="pdf-reader-shell">
      <div className="pdf-toolbar">
        <div className="pdf-tools-group">
          <button
            type="button"
            onClick={() => goToPage(page - 1)}
            disabled={page <= 1}
            aria-label="Previous page"
          >
            ‹
          </button>
          <span>
            <input
              value={pageDraft}
              onChange={(event) => setPageDraft(event.target.value.replace(/\D/g, ""))}
              onBlur={commitPage}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  commitPage();
                  event.currentTarget.blur();
                }
                if (event.key === "Escape") {
                  setPageDraft(String(page));
                  event.currentTarget.blur();
                }
              }}
              aria-label="Page number"
            />{" "}
            / {pages || "—"}
          </span>
          <button
            type="button"
            onClick={() => goToPage(page + 1)}
            disabled={!pages || page >= pages}
            aria-label="Next page"
          >
            ›
          </button>
        </div>

        <div className="pdf-title" title={title}>
          {title}
        </div>

        <div className="pdf-tools-group">
          <button
            type="button"
            onClick={() => changeZoom(-0.15)}
            aria-label="Zoom out"
          >
            −
          </button>
          <span>{fit === "custom" ? `${Math.round(zoom * 100)}%` : fit.toUpperCase()}</span>
          <button
            type="button"
            onClick={() => changeZoom(0.15)}
            aria-label="Zoom in"
          >
            ＋
          </button>
          <button
            type="button"
            className={fit === "width" ? "active" : ""}
            aria-pressed={fit === "width"}
            onClick={() => setFit("width")}
          >
            FIT WIDTH
          </button>
          <button
            type="button"
            className={fit === "page" ? "active" : ""}
            aria-pressed={fit === "page"}
            onClick={() => setFit("page")}
          >
            FIT PAGE
          </button>
        </div>
      </div>

      <div
        className="pdf-canvas-viewport"
        ref={viewportRef}
        onTouchStart={(event) => {
          const touch = event.touches[0];
          touchStartRef.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchEnd={(event) => {
          const start = touchStartRef.current;
          const touch = event.changedTouches[0];
          if (
            start &&
            Math.abs(touch.clientX - start.x) > 70 &&
            Math.abs(touch.clientX - start.x) > Math.abs(touch.clientY - start.y)
          ) {
            goToPage(pageRef.current + (touch.clientX < start.x ? 1 : -1));
          }
          touchStartRef.current = null;
        }}
      >
        {busy && (
          <div className="pdf-status">
            <i />
            Preparing the manuscript…
          </div>
        )}
        {rendering && !busy && <div className="pdf-page-loading">Rendering page {page}…</div>}
        {error && <div className="reader-error">{error}</div>}
        {!error && (
          <div key={page} className={`pdf-page-stage turn-${direction}`}>
            <canvas ref={canvasRef} aria-label={`Page ${page} of ${title}`} />
          </div>
        )}
      </div>
    </div>
  );
}
