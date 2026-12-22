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

const FILTERS = ["All works", "In progress", "EPUB", "PDF"] as const;

const SORT_KEY = "reading-room:sort";
const LEGACY_SORT_KEY = "mouseion:sort";
const EPUB_PREFS_KEY = "reading-room:epub-prefs";
const LEGACY_EPUB_PREFS_KEY = "mouseion:epub-prefs";
const LAST_OPENED_KEY = "reading-room:last-opened";

const EPUB_THEMES: Record<EpubTheme, { label: string; bg: string; fg: string; link: string }> = {
  paper: { label: "Light", bg: "#faf8f4", fg: "#2f2a24", link: "#8f5d29" },
  sepia: { label: "Sepia", bg: "#f1e4c9", fg: "#3a2d1d", link: "#7a4a18" },
  night: { label: "Night", bg: "#171d1b", fg: "#ddd5c5", link: "#d4b270" },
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

function loadLastOpenedId(): number | null {
  try {
    const raw = window.localStorage.getItem(LAST_OPENED_KEY);
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function normalizeHref(href: string) {
  return (href || "").split("#")[0].replace(/^\/+/, "").toLowerCase();
}

function NavIcon({ name }: { name: "Library" | "Reading now" | "Favourites" }) {
  if (name === "Library") {
    return (
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3.5" width="3.5" height="13" rx="0.8" />
        <rect x="8.2" y="3.5" width="3.5" height="13" rx="0.8" />
        <path d="M13.5 4.2l3.1 12.1-3 .8L10.5 5z" />
      </svg>
    );
  }
  if (name === "Reading now") {
    return (
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10 5.5C8.4 4.4 6 4 3 4.5v10.5c3-.5 5.4-.1 7 1 1.6-1.1 4-1.5 7-1V4.5c-3-.5-5.4-.1-7 1z" />
        <path d="M10 5.5v10.5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 16.5s-6.5-3.9-6.5-8.4A3.6 3.6 0 0 1 10 5.7a3.6 3.6 0 0 1 6.5 2.4c0 4.5-6.5 8.4-6.5 8.4z" />
    </svg>
  );
}

function CoverArtwork({ color }: { color: string }) {
  if (color === "lapis") {
    return (
      <svg className="cover-art" viewBox="0 0 120 80" fill="none" aria-hidden="true">
        <rect x="52" y="28" width="22" height="52" stroke="currentColor" strokeWidth="1.2" opacity="0.32" />
        <rect x="78" y="14" width="20" height="66" stroke="currentColor" strokeWidth="1.2" opacity="0.28" />
        <rect x="102" y="34" width="18" height="46" stroke="currentColor" strokeWidth="1.2" opacity="0.24" />
        <line x1="40" y1="79" x2="120" y2="79" stroke="currentColor" strokeWidth="1.2" opacity="0.35" />
      </svg>
    );
  }
  if (color === "olive") {
    return (
      <svg className="cover-art" viewBox="0 0 120 80" fill="none" aria-hidden="true">
        <circle cx="84" cy="48" r="22" fill="currentColor" opacity="0.12" />
        <circle cx="84" cy="48" r="22" stroke="currentColor" strokeWidth="1.2" opacity="0.32" />
        <line x1="48" y1="30" x2="114" y2="30" stroke="currentColor" strokeWidth="1.2" opacity="0.3" />
        <line x1="60" y1="18" x2="60" y2="76" stroke="currentColor" strokeWidth="1.2" opacity="0.25" />
      </svg>
    );
  }
  if (color === "wine") {
    return (
      <svg className="cover-art" viewBox="0 0 120 80" fill="none" aria-hidden="true">
        <path d="M52 80V44a26 26 0 0 1 52 0v36" stroke="currentColor" strokeWidth="1.2" opacity="0.3" />
        <path d="M64 80V48a14 14 0 0 1 28 0v32" stroke="currentColor" strokeWidth="1.2" opacity="0.24" />
      </svg>
    );
  }
  if (color === "bronze" || color === "sand") {
    return (
      <svg className="cover-art" viewBox="0 0 120 80" fill="none" aria-hidden="true">
        <rect x="46" y="20" width="66" height="10" fill="currentColor" opacity="0.16" />
        <rect x="46" y="38" width="52" height="10" fill="currentColor" opacity="0.14" />
        <rect x="46" y="56" width="60" height="10" fill="currentColor" opacity="0.12" />
      </svg>
    );
  }
  return (
    <svg className="cover-art" viewBox="0 0 120 80" fill="none" aria-hidden="true">
      <rect x="48" y="18" width="44" height="44" stroke="currentColor" strokeWidth="1.2" opacity="0.28" />
      <rect x="66" y="30" width="42" height="42" fill="currentColor" opacity="0.1" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

const SECTIONS: { name: "Library" | "Reading now" | "Favourites" }[] = [
  { name: "Library" },
  { name: "Reading now" },
  { name: "Favourites" },
];

export default function Home() {
  const [volumes, setVolumes] = useState<Volume[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string>("All works");
  const [section, setSection] = useState<string>("Library");
  const [sortMode, setSortMode] = useState<SortMode>(() => loadSortMode());
  const [lastOpenedId, setLastOpenedId] = useState<number | null>(() => loadLastOpenedId());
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
    setLastOpenedId(book.id);
    try {
      window.localStorage.setItem(LAST_OPENED_KEY, String(book.id));
    } catch {
      // Ignore storage unavailability.
    }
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
                padding: "28px 9%",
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

  const spotlightBook = useMemo(() => {
    if (!volumes.length) return null;
    if (lastOpenedId !== null) {
      const remembered = volumes.find((v) => v.id === lastOpenedId && v.progress < 100);
      if (remembered) return remembered;
    }
    const inProgress = volumes
      .filter((v) => v.progress > 0 && v.progress < 100)
      .sort((a, b) => b.progress - a.progress);
    return inProgress[0] ?? volumes[0];
  }, [volumes, lastOpenedId]);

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
          ? "1 new book is ready for offline reading."
          : `${addedCount} new books are ready for offline reading.`,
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
          ? "1 dropped book has been added."
          : `${addedCount} dropped books have been added.`,
      );
    } else {
      flash("No new PDF or EPUB files were added.");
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
    flash("Removed from your library. The original file was not deleted.");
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
  const showSpotlight = Boolean(spotlightBook && section === "Library" && !query.trim());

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
          <img className="brand-icon" src="./icon.png" alt="" width="30" height="30" />
          <span className="brand-name">Reading Room</span>
        </button>

        <nav aria-label="Library navigation">
          {SECTIONS.map((item) => (
            <button
              type="button"
              key={item.name}
              className={section === item.name ? "nav-active" : ""}
              aria-current={section === item.name ? "page" : undefined}
              onClick={() => openSection(item.name)}
            >
              <NavIcon name={item.name} />
              <span className="nav-label">{item.name}</span>
              <b>{sectionCount(item.name)}</b>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="offline-badge">
            <i aria-hidden="true" />
            <span>Offline · Local</span>
          </div>
        </div>
      </aside>

      <section className="content" id="top">
        <header className="topbar">
          <label className="search">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <circle cx="9" cy="9" r="5.5" />
              <path d="M13.5 13.5L17 17" />
            </svg>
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
              placeholder="Search books, authors…"
              aria-label="Search library by title or author"
            />
            {query ? (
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
            ) : (
              <kbd className="search-kbd" aria-hidden="true">
                Ctrl+K
              </kbd>
            )}
          </label>

          <div className="topbar-actions">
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

            <div className="view-toggle" role="group" aria-label="View layout">
              <button
                type="button"
                className={view === "grid" ? "chosen" : ""}
                aria-pressed={view === "grid"}
                onClick={() => setView("grid")}
                aria-label="Grid view"
              >
                <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                  <rect x="2.5" y="2.5" width="5" height="5" rx="1" />
                  <rect x="10.5" y="2.5" width="5" height="5" rx="1" />
                  <rect x="2.5" y="10.5" width="5" height="5" rx="1" />
                  <rect x="10.5" y="10.5" width="5" height="5" rx="1" />
                </svg>
              </button>
              <button
                type="button"
                className={view === "list" ? "chosen" : ""}
                aria-pressed={view === "list"}
                onClick={() => setView("list")}
                aria-label="List view"
              >
                <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                  <path d="M6.5 4.5h9M6.5 9h9M6.5 13.5h9" />
                  <circle cx="3" cy="4.5" r="0.8" fill="currentColor" stroke="none" />
                  <circle cx="3" cy="9" r="0.8" fill="currentColor" stroke="none" />
                  <circle cx="3" cy="13.5" r="0.8" fill="currentColor" stroke="none" />
                </svg>
              </button>
            </div>

            <button type="button" className="import-button" onClick={chooseBooks}>
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <path d="M8 3v10M3 8h10" />
              </svg>
              <span>Add Books</span>
            </button>
          </div>
        </header>

        <div className="workspace">
          {showSpotlight && spotlightBook && (
            <section className="spotlight" aria-label="Continue reading">
              <div className="spotlight-label">
                {spotlightBook.progress > 0 ? "CONTINUE READING" : "READY TO READ"}
              </div>
              <div className="spotlight-body">
                <div className={`spotlight-cover cover-tone-${spotlightBook.color}`} aria-hidden="true">
                  <span>{spotlightBook.title}</span>
                  <CoverArtwork color={spotlightBook.color} />
                </div>
                <div className="spotlight-info">
                  <h1>{spotlightBook.title}</h1>
                  {spotlightBook.author && <p className="spotlight-author">{spotlightBook.author}</p>}
                  <p className="spotlight-meta">
                    {spotlightBook.format} ·{" "}
                    {spotlightBook.progress > 0 ? `${spotlightBook.progress}% read` : "Not started yet"}
                  </p>
                </div>
                <div className="spotlight-progress">
                  <div className="progress-track">
                    <i style={{ width: `${spotlightBook.progress}%` }} />
                  </div>
                  <span>{spotlightBook.progress}%</span>
                </div>
                <button
                  type="button"
                  className="resume-button"
                  onClick={(event) => openBook(spotlightBook, event.currentTarget)}
                >
                  <svg viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
                    <path d="M3 2.2L11.5 7 3 11.8z" />
                  </svg>
                  <span>{spotlightBook.progress > 0 ? "Resume" : "Read"}</span>
                  <span className="resume-chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
              </div>
            </section>
          )}

          {!showSpotlight && section !== "Library" && (
            <div className="section-heading">
              <h1>{section}</h1>
              <p>
                {filtered.length} {filtered.length === 1 ? "book" : "books"}
              </p>
            </div>
          )}

          <div className="filter-bar">
            <div className="filters" role="group" aria-label="Filter books">
              {FILTERS.map((item) => (
                <button
                  type="button"
                  key={item}
                  className={filter === item ? "selected" : ""}
                  aria-pressed={filter === item}
                  onClick={() => setFilter(item)}
                >
                  {item === "All works" ? "All" : item}
                </button>
              ))}
            </div>
            <div className="inline-stats">
              {volumes.length} {volumes.length === 1 ? "book" : "books"} · {inProgressCount} in
              progress · {readableSize}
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
                style={{ "--delay": `${Math.min(index, 12) * 35}ms` } as React.CSSProperties}
                onClick={(event) => openBook(book, event.currentTarget)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openBook(book, event.currentTarget);
                  }
                }}
              >
                <div className="cover-well">
                  <span className="format-badge">{book.format}</span>
                  <button
                    type="button"
                    className={`favourite ${book.favorite ? "saved" : ""}`}
                    onClick={(event) => toggleFavorite(event, book.id)}
                    aria-label={book.favorite ? "Remove from favourites" : "Add to favourites"}
                    aria-pressed={Boolean(book.favorite)}
                  >
                    <svg
                      viewBox="0 0 20 20"
                      fill={book.favorite ? "currentColor" : "none"}
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M10 16.5s-6.5-3.9-6.5-8.4A3.6 3.6 0 0 1 10 5.7a3.6 3.6 0 0 1 6.5 2.4c0 4.5-6.5 8.4-6.5 8.4z" />
                    </svg>
                  </button>
                  <div className={`cover cover-tone-${book.color}`}>
                    <div className="spine" aria-hidden="true" />
                    <div className="cover-content">
                      <span className="cover-title">{book.title}</span>
                      {book.author && <span className="cover-author">{book.author}</span>}
                    </div>
                    <CoverArtwork color={book.color} />
                  </div>
                </div>
                <div className="book-info">
                  <h2>{book.title}</h2>
                  <p className="book-author">{book.author || "\u00A0"}</p>
                  <div className="progress-row">
                    <div className="progress-track">
                      <i style={{ width: `${book.progress}%` }} />
                    </div>
                    <span>{book.progress ? `${book.progress}%` : "Unread"}</span>
                  </div>
                </div>
              </article>
            ))}

            {loaded && !filtered.length && (
              <div className="empty">
                <div className="empty-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 6.5C10 5.2 7.2 4.8 4 5.3v12.5c3.2-.5 6-.1 8 1.2 2-1.3 4.8-1.7 8-1.2V5.3c-3.2-.5-6-.1-8 1.2z" />
                    <path d="M12 6.5V19" />
                  </svg>
                </div>
                <b>{volumes.length ? "No books match this view" : "Your library is empty"}</b>
                <p>
                  {volumes.length
                    ? "Try a different search query or filter."
                    : "Add local PDF or EPUB files. They stay right on your computer and work offline."}
                </p>
                {!volumes.length && (
                  <button type="button" onClick={chooseBooks}>
                    Add your first books
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {isDragging && (
        <div className="drop-overlay" aria-live="polite">
          <div>
            <b>Drop PDF or EPUB books</b>
            <span>Release to add them to your local library</span>
          </div>
        </div>
      )}

      {active && (
        <div className="reader" role="dialog" aria-modal="true" aria-label={active.title}>
          <div className="reader-top">
            <button type="button" onClick={closeReader}>
              <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11 4L6 9l5 5" />
              </svg>
              <span>Library</span>
            </button>
            <div className="reader-title-block">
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
              {confirmRemove ? "Confirm remove" : "Remove"}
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
                    style={{ paddingLeft: `${10 + entry.level * 12}px` }}
                    onClick={() => {
                      jumpTokenRef.current += 1;
                      setPdfJump({ page: entry.page, token: jumpTokenRef.current });
                    }}
                  >
                    <span>p. {entry.page}</span>
                    {entry.title}
                  </button>
                );
              })
            ) : (
              <div className="pdf-note">
                <b>Navigation tips</b>
                <span>
                  Scroll naturally between pages, use arrow keys to turn, or press Ctrl + scroll to
                  zoom.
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
                {" · Local file"}
              </span>
            )}
          </div>
        </div>
      )}

      {notice && (
        <div className="toast" role="status" aria-live="polite">
          {notice}
        </div>
      )}
    </main>
  );
}
