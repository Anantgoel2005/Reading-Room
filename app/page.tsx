"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PdfReader, { type PdfOutlineItem } from "./PdfReader";

type Volume = {
  id: number;
  title: string;
  author?: string;
  format: "EPUB" | "PDF";
  progress: number;
  color: string;
  glyph: string;
  size: number;
  fileUrl: string;
  favorite?: boolean;
  location?: string;
};

type TocItem = { label: string; href: string };
type SortMode = "recent" | "title" | "author" | "progress";
type EpubTheme = "paper" | "sepia" | "night";

declare global {
  interface Window {
    alexandria?: {
      chooseBooks: () => Promise<Volume[]>;
      importDropped: (files: File[]) => Promise<Volume[]>;
      getLibrary: () => Promise<Volume[]>;
      updateReading: (id: number, progress: number, location?: string) => Promise<void>;
      toggleFavorite: (id: number) => Promise<Volume[]>;
      removeBook: (id: number) => Promise<Volume[]>;
    };
  }
}

const SECTIONS = [
  { name: "Library", icon: "▦" },
  { name: "Reading now", icon: "◔" },
  { name: "Favourites", icon: "◇" },
] as const;

const FILTERS = ["All works", "In progress", "EPUB", "PDF"] as const;

const SORT_KEY = "reading-room:sort";
const LEGACY_SORT_KEY = "mouseion:sort";
const EPUB_PREFS_KEY = "reading-room:epub-prefs";
const LEGACY_EPUB_PREFS_KEY = "mouseion:epub-prefs";

const EPUB_THEMES: Record<EpubTheme, { label: string; bg: string; fg: string; link: string }> = {
  paper: { label: "Light", bg: "#f9f4e8", fg: "#352f27", link: "#8a5d2d" },
  sepia: { label: "Sepia", bg: "#efe1c2", fg: "#3d2e1b", link: "#7a4a18" },
  night: { label: "Night", bg: "#1a2220", fg: "#ddd4c1", link: "#d4b270" },
};

function loadSortMode(): SortMode {
  try {
    const value =
      window.localStorage.getItem(SORT_KEY) ?? window.localStorage.getItem(LEGACY_SORT_KEY);
    if (value === "title" || value === "author" || value === "progress") return value;
  } catch {
    // Ignore storage unavailability.
  }
  return "recent";
}

function loadEpubPrefs(): { theme: EpubTheme; fontSize: number } {
  try {
    const raw =
      window.localStorage.getItem(EPUB_PREFS_KEY) ??
      window.localStorage.getItem(LEGACY_EPUB_PREFS_KEY);
    if (!raw) return { theme: "paper", fontSize: 110 };
    const parsed = JSON.parse(raw);
    const theme: EpubTheme =
      parsed?.theme === "sepia" || parsed?.theme === "night" ? parsed.theme : "paper";
    const fontSize = Number(parsed?.fontSize);
    return {
      theme,
      fontSize: Number.isFinite(fontSize) ? Math.max(90, Math.min(150, Math.round(fontSize))) : 110,
    };
  } catch {
    return { theme: "paper", fontSize: 110 };
  }
}

function normalizeHref(href: string) {
  return (href || "").split("#")[0].replace(/^\/+/, "").toLowerCase();
}

export default function Home() {
  const [volumes, setVolumes] = useState<Volume[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string>("All works");
  const [section, setSection] = useState<string>("Library");
  const [sortMode, setSortMode] = useState<SortMode>(() => loadSortMode());
  const [active, setActive] = useState<Volume | null>(null);
  const [view, setView] = useState<"grid" | "list">("grid");
  const [notice, setNotice] = useState("");
  const [toc, setToc] = useState<TocItem[]>([]);
  const [activeHref, setActiveHref] = useState("");
  const [pdfOutline, setPdfOutline] = useState<PdfOutlineItem[]>([]);
  const [pdfPageState, setPdfPageState] = useState<{ page: number; pages: number }>({
    page: 1,
    pages: 0,
  });
  const [pdfJump, setPdfJump] = useState<{ page: number; token: number } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [readerProgress, setReaderProgress] = useState(0);
  const [readerError, setReaderError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [epubPrefs, setEpubPrefs] = useState<{ theme: EpubTheme; fontSize: number }>(() =>
    loadEpubPrefs(),
  );

  const epubRef = useRef<HTMLDivElement>(null);
  const renditionRef = useRef<any>(null);
  const readerProgressRef = useRef(0);
  const activeBookRef = useRef<Volume | null>(null);
  const epubPrefsRef = useRef(epubPrefs);
  const noticeTimerRef = useRef<number | undefined>(undefined);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const dragDepthRef = useRef(0);
  const jumpTokenRef = useRef(0);

  const activeId = active?.id ?? null;
  const activeFormat = active?.format ?? null;
  const activeFileUrl = active?.fileUrl ?? null;

  useEffect(() => {
    activeBookRef.current = active;
  }, [active]);

  useEffect(() => {
    epubPrefsRef.current = epubPrefs;
    try {
      window.localStorage.setItem(EPUB_PREFS_KEY, JSON.stringify(epubPrefs));
    } catch {
      // Ignore storage unavailability.
    }
    const rendition = renditionRef.current;
    if (rendition) {
      rendition.themes.select(epubPrefs.theme);
      rendition.themes.fontSize(`${epubPrefs.fontSize}%`);
    }
  }, [epubPrefs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SORT_KEY, sortMode);
    } catch {
      // Ignore storage unavailability.
    }
  }, [sortMode]);

  useEffect(() => {
    window.alexandria
      ?.getLibrary()
      .then((items) => {
        setVolumes(items);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  useEffect(() => {
    return () => {
      window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const flash = useCallback((message: string) => {
    setNotice(message);
    window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(""), 3000);
  }, []);

  const closeReader = useCallback(() => {
    setActive(null);
    window.requestAnimationFrame(() => {
      if (lastTriggerRef.current && document.body.contains(lastTriggerRef.current)) {
        lastTriggerRef.current.focus();
      }
      lastTriggerRef.current = null;
    });
  }, []);

  const openBook = useCallback((book: Volume, trigger?: HTMLElement | null) => {
    lastTriggerRef.current = trigger ?? null;
    setPdfOutline([]);
    setPdfPageState({ page: 1, pages: 0 });
    setPdfJump(null);
    setActive(book);
  }, []);

  useEffect(() => {
    if (activeId === null || activeFormat !== "EPUB" || !activeFileUrl || !epubRef.current) {
      return;
    }

    const openingBook = activeBookRef.current;
    const initialProgress = openingBook?.progress || 0;
    const initialLocation = openingBook?.location || undefined;
    let cancelled = false;
    let book: any;
    let lastCfi: string | undefined = initialLocation;

    setToc([]);
    setActiveHref("");
    setReaderError("");
    setReaderProgress(initialProgress);
    readerProgressRef.current = initialProgress;

    const persistEpubProgress = (cfi?: string) => {
      if (cancelled || !book || !cfi) return;
      const calculated = book.locations?.length?.()
        ? book.locations.percentageFromCfi(cfi)
        : null;
      const nextProgress =
        calculated == null || !Number.isFinite(calculated)
          ? readerProgressRef.current
          : Math.max(0, Math.min(100, Math.round(calculated * 100)));
      readerProgressRef.current = nextProgress;
      setReaderProgress(nextProgress);
      setVolumes((items) =>
        items.map((item) =>
          item.id === activeId ? { ...item, progress: nextProgress, location: cfi } : item,
        ),
      );
      window.alexandria?.updateReading(activeId, nextProgress, cfi);
    };

    import("epubjs")
      .then(async ({ default: ePub }) => {
        if (cancelled || !epubRef.current) return;
        try {
          book = ePub(activeFileUrl);
          const navigation = await book.loaded.navigation;
          if (cancelled || !epubRef.current) return;

          const flatten = (items: any[]): TocItem[] =>
            items.flatMap((entry: any) => [
              { label: String(entry.label || "Untitled section").trim(), href: entry.href },
              ...flatten(entry.subitems || entry.children || []),
            ]);
          setToc(flatten(navigation.toc || []));

          const rendition = book.renderTo(epubRef.current, {
            width: "100%",
            height: "100%",
            spread: "none",
          });
          renditionRef.current = rendition;

          for (const [name, palette] of Object.entries(EPUB_THEMES)) {
            rendition.themes.register(name, {
              body: {
                background: `${palette.bg} !important`,
                color: `${palette.fg} !important`,
                "font-family": "Georgia, serif",
                "line-height": "1.75",
                padding: "22px 8%",
              },
              "a, a:visited": { color: `${palette.link} !important` },
            });
          }
          rendition.themes.select(epubPrefsRef.current.theme);
          rendition.themes.fontSize(`${epubPrefsRef.current.fontSize}%`);

          await book.ready;
          if (cancelled) return;

          rendition.on("relocated", (location: any) => {
            if (cancelled) return;
            const cfi = location?.start?.cfi;
            const href = location?.start?.href;
            if (typeof href === "string") setActiveHref(normalizeHref(href));
            lastCfi = typeof cfi === "string" ? cfi : lastCfi;
            persistEpubProgress(lastCfi);
          });

          await rendition.display(initialLocation);
          if (cancelled) return;

          await book.locations.generate(1400).catch(() => undefined);
          if (!cancelled && lastCfi && book.locations?.length?.()) {
            persistEpubProgress(lastCfi);
          }
        } catch {
          if (!cancelled) {
            setReaderError("This EPUB could not be opened. It may be damaged or protected by DRM.");
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setReaderError("The EPUB reader engine could not be initialized.");
        }
      });

    return () => {
      cancelled = true;
      renditionRef.current?.destroy?.();
      renditionRef.current = null;
      book?.destroy?.();
    };
  }, [activeId, activeFormat, activeFileUrl]);

  useEffect(() => {
    setConfirmRemove(false);
    if (activeId === null) return;

    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target?.matches?.("input, textarea, select, [contenteditable=true]")) return;

      if (event.key === "Escape") {
        event.preventDefault();
        closeReader();
        return;
      }

      if (activeFormat === "EPUB") {
        if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") {
          event.preventDefault();
          renditionRef.current?.next();
        } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
          event.preventDefault();
          renditionRef.current?.prev();
        }
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeId, activeFormat, closeReader]);

  useEffect(() => {
    if (activeId !== null) return;

    const onShortcut = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        (event.key.toLowerCase() === "k" || event.key.toLowerCase() === "f")
      ) {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };

    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [activeId]);

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const matches = volumes.filter((volume) => {
      const textMatch =
        !normalizedQuery ||
        `${volume.title} ${volume.author || ""}`.toLowerCase().includes(normalizedQuery);
      const sectionMatch =
        section === "Library" ||
        (section === "Reading now" && volume.progress > 0 && volume.progress < 100) ||
        (section === "Favourites" && volume.favorite);
      const formatMatch =
        filter === "All works" ||
        (filter === "In progress" && volume.progress > 0 && volume.progress < 100) ||
        volume.format === filter;
      return textMatch && sectionMatch && formatMatch;
    });

    if (sortMode === "recent") return matches;
    const sorted = [...matches];
    if (sortMode === "title") {
      sorted.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
    } else if (sortMode === "author") {
      sorted.sort((a, b) => {
        const aAuthor = a.author?.trim() || "";
        const bAuthor = b.author?.trim() || "";
        if (Boolean(aAuthor) !== Boolean(bAuthor)) return aAuthor ? -1 : 1;
        return (
          aAuthor.localeCompare(bAuthor, undefined, { numeric: true }) ||
          a.title.localeCompare(b.title, undefined, { numeric: true })
        );
      });
    } else if (sortMode === "progress") {
      sorted.sort(
        (a, b) => b.progress - a.progress || a.title.localeCompare(b.title, undefined, { numeric: true }),
      );
    }
    return sorted;
  }, [volumes, query, filter, section, sortMode]);

  const inProgressCount = useMemo(
    () => volumes.filter((volume) => volume.progress > 0 && volume.progress < 100).length,
    [volumes],
  );
  const favouriteCount = useMemo(
    () => volumes.filter((volume) => volume.favorite).length,
    [volumes],
  );
  const totalSize = useMemo(
    () => volumes.reduce((sum, volume) => sum + volume.size, 0),
    [volumes],
  );
  const readableSize =
    totalSize < 1e9
      ? `${(totalSize / 1e6).toFixed(totalSize ? 1 : 0)} MB`
      : `${(totalSize / 1e9).toFixed(1)} GB`;

  const activePdfOutlineIndex = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < pdfOutline.length; i += 1) {
      if (pdfOutline[i].page <= pdfPageState.page) idx = i;
    }
    return idx;
  }, [pdfOutline, pdfPageState.page]);

  const savePdfProgress = useCallback(
    (progress: number) => {
      if (activeId === null) return;
      setVolumes((items) =>
        items.map((item) => (item.id === activeId ? { ...item, progress } : item)),
      );
      window.alexandria?.updateReading(activeId, progress);
    },
    [activeId],
  );

  const handlePdfPageChange = useCallback((page: number, pages: number) => {
    setPdfPageState({ page, pages });
  }, []);

  const chooseBooks = async () => {
    const next = await window.alexandria?.chooseBooks();
    if (!next) return;
    const addedCount = next.length - volumes.length;
    setVolumes(next);
    if (addedCount > 0) {
      flash(
        addedCount === 1
          ? "1 new volume is ready for offline reading."
          : `${addedCount} new volumes are ready for offline reading.`,
      );
    }
  };

  const handleDrop = async (files: File[]) => {
    if (!files.length) return;
    const next = await window.alexandria?.importDropped(files);
    if (!next) return;
    const addedCount = next.length - volumes.length;
    setVolumes(next);
    if (addedCount > 0) {
      flash(
        addedCount === 1
          ? "1 dropped volume has been catalogued."
          : `${addedCount} dropped volumes have been catalogued.`,
      );
    } else {
      flash("No new PDF or EPUB volumes were added.");
    }
  };

  const toggleFavorite = async (event: React.MouseEvent, id: number) => {
    event.stopPropagation();
    const next = await window.alexandria?.toggleFavorite(id);
    if (next) setVolumes(next);
  };

  const removeBook = async () => {
    if (activeId === null) return;
    const next = await window.alexandria?.removeBook(activeId);
    if (!next) return;
    setVolumes(next);
    closeReader();
    flash("The volume was removed from the catalogue. The original file was not deleted.");
  };

  const openSection = (nextSection: string) => {
    setSection(nextSection);
    setFilter("All works");
  };

  const sectionCount = (name: string) => {
    if (name === "Library") return volumes.length;
    if (name === "Reading now") return inProgressCount;
    return favouriteCount;
  };

  const changeEpubFontSize = (delta: number) => {
    setEpubPrefs((current) => ({
      ...current,
      fontSize: Math.max(90, Math.min(150, current.fontSize + delta)),
    }));
  };

  const epubThemeClass = activeFormat === "EPUB" ? `epub-theme-${epubPrefs.theme}` : "";

  return (
    <main
      className={`app-shell${isDragging ? " dragging-files" : ""}`}
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepthRef.current += 1;
        setIsDragging(true);
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
      }}
      onDragLeave={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        dragDepthRef.current = 0;
        setIsDragging(false);
        void handleDrop(Array.from(event.dataTransfer.files));
      }}
    >
      <aside className="sidebar">
        <button type="button" className="brand" onClick={() => openSection("Library")}>
          <span className="brand-mark">
            <img src="./icon.png" alt="" />
          </span>
          <span>
            <small>YOUR</small>READING ROOM<em>PRIVATE LIBRARY</em>
          </span>
        </button>

        <nav aria-label="Library navigation">
          <p>COLLECTION</p>
          {SECTIONS.map((item) => (
            <button
              type="button"
              key={item.name}
              className={section === item.name ? "nav-active" : ""}
              aria-current={section === item.name ? "page" : undefined}
              onClick={() => openSection(item.name)}
            >
              <span>{item.icon}</span>
              {item.name}
              <b>{sectionCount(item.name)}</b>
            </button>
          ))}
        </nav>

        <div className="quote">
          <span>❧</span>
          <p>“A library is not a luxury, but one of the necessities of life.”</p>
          <small>— HENRY WARD BEECHER</small>
        </div>
        <div className="offline-mark">
          ● <span>OFFLINE · LOCAL FILES</span>
        </div>
      </aside>

      <section className="content" id="top">
        <header>
          <label className="search">
            <span aria-hidden="true">⌕</span>
            <input
              ref={searchInputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && query) {
                  setQuery("");
                  event.currentTarget.blur();
                }
              }}
              placeholder="Search by title or author…"
              aria-label="Search library by title or author"
            />
            {query && (
              <button
                type="button"
                className="search-clear"
                onClick={() => {
                  setQuery("");
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear search"
              >
                ×
              </button>
            )}
          </label>
          <div className="header-actions">
            <div className="offline-pill">● OFFLINE</div>
            <div className="avatar">
              <img src="./icon.png" alt="Reading Room" />
            </div>
          </div>
        </header>

        <div className="hero">
          <div className="hero-copy">
            <p className="eyebrow">
              <span /> YOUR PRIVATE COLLECTION <span />
            </p>
            <h1>{section === "Library" ? "The Great Library" : section}</h1>
            <p className="subtitle">Your books, preserved on this device</p>
            <div className="stats">
              <div>
                <b>{volumes.length}</b>
                <span>VOLUMES</span>
              </div>
              <i />
              <div>
                <b>{readableSize}</b>
                <span>ON DISK</span>
              </div>
              <i />
              <div>
                <b>{inProgressCount}</b>
                <span>IN PROGRESS</span>
              </div>
            </div>
          </div>
          <div className="temple" aria-hidden="true">
            <div className="sun-disc" />
            <div className="pediment">
              <span>KNOWLEDGE ENDURES</span>
            </div>
            <div className="columns">
              {[1, 2, 3, 4, 5].map((column) => (
                <i key={column} />
              ))}
            </div>
            <div className="steps" />
          </div>
        </div>

        <div className="toolbar">
          <div className="filters" role="group" aria-label="Filter books">
            {FILTERS.map((item) => (
              <button
                type="button"
                key={item}
                className={filter === item ? "selected" : ""}
                aria-pressed={filter === item}
                onClick={() => setFilter(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <div className="tools">
            <select
              className="sort-select"
              aria-label="Sort library"
              value={sortMode}
              onChange={(event) => setSortMode(event.target.value as SortMode)}
            >
              <option value="recent">Recent</option>
              <option value="title">Title</option>
              <option value="author">Author</option>
              <option value="progress">Progress</option>
            </select>
            <button
              type="button"
              className={view === "grid" ? "chosen" : ""}
              aria-pressed={view === "grid"}
              onClick={() => setView("grid")}
              aria-label="Grid view"
            >
              ▦
            </button>
            <button
              type="button"
              className={view === "list" ? "chosen" : ""}
              aria-pressed={view === "list"}
              onClick={() => setView("list")}
              aria-label="List view"
            >
              ☷
            </button>
            <button type="button" className="import-button" onClick={chooseBooks}>
              ＋ <span>ADD BOOKS</span>
            </button>
          </div>
        </div>

        <div className={`library ${view}`}>
          {filtered.map((book, index) => (
            <article
              className="book-card"
              key={book.id}
              role="button"
              tabIndex={0}
              aria-label={`Open ${book.title}${book.author ? ` by ${book.author}` : ""} (${book.format})`}
              style={{ "--delay": `${index * 45}ms` } as React.CSSProperties}
              onClick={(event) => openBook(book, event.currentTarget)}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget) return;
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  openBook(book, event.currentTarget);
                }
              }}
            >
              <div className={`cover ${book.color}`}>
                <div className="cover-frame">
                  <span className="corner tl">⌜</span>
                  <span className="corner tr">⌝</span>
                  <b>{book.glyph}</b>
                  <small>{book.title}</small>
                  <i>❦</i>
                </div>
                <div className="spine" />
                <span className="format">{book.format}</span>
                <button
                  type="button"
                  className={`favourite ${book.favorite ? "saved" : ""}`}
                  onClick={(event) => toggleFavorite(event, book.id)}
                  aria-label={book.favorite ? "Remove from favourites" : "Add to favourites"}
                  aria-pressed={Boolean(book.favorite)}
                >
                  {book.favorite ? "◆" : "◇"}
                </button>
              </div>
              <div className="book-info">
                <h2>{book.title}</h2>
                {book.author && <p>{book.author}</p>}
                <div className="progress-row">
                  <div>
                    <i style={{ width: `${book.progress}%` }} />
                  </div>
                  <span>{book.progress ? `${book.progress}%` : "Unread"}</span>
                </div>
              </div>
            </article>
          ))}

          {loaded && !filtered.length && (
            <div className="empty">
              <div className="empty-seal">Α</div>
              <b>{volumes.length ? "No volumes match this view" : "Your library awaits"}</b>
              <p>
                {volumes.length
                  ? "Try another search or catalogue filter."
                  : "Add downloaded PDF and EPUB files. They remain on your computer and are available offline."}
              </p>
              {!volumes.length && (
                <button type="button" onClick={chooseBooks}>
                  ADD YOUR FIRST BOOKS
                </button>
              )}
            </div>
          )}
        </div>

        <footer>
          <span>☙</span>
          <p>READING ROOM · PRIVATE OFFLINE LIBRARY</p>
          <span>❧</span>
        </footer>
      </section>

      {isDragging && (
        <div className="drop-overlay" aria-live="polite">
          <div>
            <b>Drop PDF or EPUB books</b>
            <span>Release to add them to your offline catalogue</span>
          </div>
        </div>
      )}

      {active && (
        <div className="reader" role="dialog" aria-modal="true" aria-label={active.title}>
          <div className="reader-top">
            <button type="button" onClick={closeReader}>
              ← <span>Return to the Library</span>
            </button>
            <div>
              <b>{active.title}</b>
              {active.author && <span>{active.author}</span>}
            </div>
            <button
              type="button"
              className={`remove-reader ${confirmRemove ? "confirming" : ""}`}
              onClick={() => (confirmRemove ? removeBook() : setConfirmRemove(true))}
              onBlur={() => setConfirmRemove(false)}
              title="Remove from library"
            >
              {confirmRemove ? "Confirm" : "Remove"}
            </button>
          </div>

          <aside>
            <p>{active.format === "EPUB" ? "CONTENTS" : pdfOutline.length ? "OUTLINE" : "DOCUMENT"}</p>
            {active.format === "EPUB" ? (
              toc.length ? (
                toc.map((entry, index) => {
                  const isCurrent = activeHref && normalizeHref(entry.href) === activeHref;
                  return (
                    <button
                      type="button"
                      key={`${entry.href}-${index}`}
                      className={isCurrent ? "current" : ""}
                      aria-current={isCurrent ? "true" : undefined}
                      onClick={() => renditionRef.current?.display(entry.href)}
                    >
                      <span>{String(index + 1).padStart(2, "0")}</span>
                      {entry.label}
                    </button>
                  );
                })
              ) : (
                <div className="toc-loading">Preparing contents…</div>
              )
            ) : pdfOutline.length ? (
              pdfOutline.map((entry, index) => {
                const isCurrent = index === activePdfOutlineIndex;
                return (
                  <button
                    type="button"
                    key={`${entry.page}-${index}-${entry.title}`}
                    className={isCurrent ? "current" : ""}
                    aria-current={isCurrent ? "true" : undefined}
                    style={{ paddingLeft: `${9 + entry.level * 12}px` }}
                    onClick={() => {
                      jumpTokenRef.current += 1;
                      setPdfJump({ page: entry.page, token: jumpTokenRef.current });
                    }}
                  >
                    <span>P.{String(entry.page).padStart(2, "0")}</span>
                    {entry.title}
                  </button>
                );
              })
            ) : (
              <div className="pdf-note">
                <b>PDF READER</b>
                <span>
                  Scroll naturally. At a page boundary, keep scrolling to turn the page. Use Ctrl +
                  wheel to zoom.
                </span>
              </div>
            )}
          </aside>

          <article
            className={`reading-page ${active.format === "PDF" ? "pdf-reading-page" : epubThemeClass}`}
          >
            {active.format === "PDF" ? (
              <PdfReader
                url={active.fileUrl}
                title={active.title}
                initialProgress={active.progress}
                onProgress={savePdfProgress}
                onOutline={setPdfOutline}
                onPageChange={handlePdfPageChange}
                jumpRequest={pdfJump}
              />
            ) : readerError ? (
              <div className="reader-error">{readerError}</div>
            ) : (
              <div ref={epubRef} className={`epub-viewer ${epubThemeClass}`} />
            )}
          </article>

          <div className="reader-bottom">
            {active.format === "EPUB" ? (
              <>
                <div className="epub-controls" role="group" aria-label="Reading theme">
                  {(Object.keys(EPUB_THEMES) as EpubTheme[]).map((theme) => (
                    <button
                      type="button"
                      key={theme}
                      className={`theme-swatch swatch-${theme}${epubPrefs.theme === theme ? " active" : ""}`}
                      aria-label={`${EPUB_THEMES[theme].label} theme`}
                      aria-pressed={epubPrefs.theme === theme}
                      title={`${EPUB_THEMES[theme].label} theme`}
                      onClick={() => setEpubPrefs((current) => ({ ...current, theme }))}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  aria-label="Previous section"
                  onClick={() => renditionRef.current?.prev()}
                >
                  ‹
                </button>
                <div className="reader-progress-track">
                  <i style={{ width: `${readerProgress}%` }} />
                </div>
                <span className="reader-progress-label">{readerProgress}%</span>
                <button
                  type="button"
                  aria-label="Next section"
                  onClick={() => renditionRef.current?.next()}
                >
                  ›
                </button>
                <div className="epub-controls epub-font-controls" role="group" aria-label="Font size">
                  <button
                    type="button"
                    aria-label="Decrease font size"
                    disabled={epubPrefs.fontSize <= 90}
                    onClick={() => changeEpubFontSize(-10)}
                  >
                    A−
                  </button>
                  <span>{epubPrefs.fontSize}%</span>
                  <button
                    type="button"
                    aria-label="Increase font size"
                    disabled={epubPrefs.fontSize >= 150}
                    onClick={() => changeEpubFontSize(10)}
                  >
                    A+
                  </button>
                </div>
              </>
            ) : (
              <span>
                PDF
                {pdfPageState.pages
                  ? ` · Page ${pdfPageState.page} of ${pdfPageState.pages}`
                  : ""}
                {" · Stored locally · Available offline"}
              </span>
            )}
          </div>
        </div>
      )}

      {notice && (
        <div className="toast" role="status" aria-live="polite">
          ✓ {notice}
        </div>
      )}
    </main>
  );
}
