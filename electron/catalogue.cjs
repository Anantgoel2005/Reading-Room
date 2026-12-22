const fs = require("node:fs");
const path = require("node:path");
const JSZip = require("jszip");
const { pathKey } = require("./protocol.cjs");

const PALETTE = ["terracotta", "lapis", "olive", "wine", "bronze", "sand"];
const SUPPORTED_EXTENSIONS = new Set([".pdf", ".epub"]);
const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeXmlEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith("#x")) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    if (lower.startsWith("#")) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return NAMED_ENTITIES[lower] ?? match;
  });
}

function cleanText(value) {
  if (typeof value !== "string") return "";
  const withoutCdata = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  const withoutComments = withoutCdata.replace(/<!--[\s\S]*?-->/g, "");
  const withoutTags = withoutComments.replace(/<[^>]+>/g, "");
  return decodeXmlEntities(withoutTags).replace(/\s+/g, " ").trim();
}

function normalizeVolume(item, index = 0) {
  if (!item || typeof item.path !== "string") return null;
  const ext = path.extname(item.path).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(ext)) return null;

  let size = Number(item.size) || 0;
  if (!size) {
    try {
      size = fs.statSync(item.path).size;
    } catch {
      size = 0;
    }
  }

  const fallbackTitle = path.basename(item.path, ext).replace(/[-_]+/g, " ").trim();
  const title = String(item.title || fallbackTitle).trim() || "Untitled";
  const author =
    item.author && item.author !== "Unknown scribe" ? String(item.author).trim() : "";
  const numericId = Number(item.id);
  const progress = Math.max(0, Math.min(100, Number(item.progress) || 0));
  const glyphMatch = title.match(/[A-Za-z0-9Α-Ω]/);

  return {
    id: Number.isFinite(numericId) ? numericId : Date.now() + index,
    title,
    author,
    format: ext === ".pdf" ? "PDF" : "EPUB",
    progress,
    color: PALETTE.includes(item.color) ? item.color : PALETTE[index % PALETTE.length],
    glyph: String(item.glyph || glyphMatch?.[0] || "A").slice(0, 1).toUpperCase(),
    size,
    path: item.path,
    favorite: Boolean(item.favorite),
    location: typeof item.location === "string" ? item.location : "",
  };
}

function findZipEntryCaseInsensitive(zip, targetPath) {
  const normalizedTarget = targetPath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
  const exact = zip.file(targetPath);
  if (exact) return exact;
  const matchName = Object.keys(zip.files).find(
    (name) => name.replace(/\\/g, "/").toLowerCase() === normalizedTarget,
  );
  return matchName ? zip.file(matchName) : null;
}

async function resolveOpfEntry(zip) {
  const containerEntry = findZipEntryCaseInsensitive(zip, "META-INF/container.xml");
  if (containerEntry) {
    try {
      const containerXml = await containerEntry.async("string");
      const fullPathMatch = containerXml.match(/full-path\s*=\s*["']([^"']+)["']/i);
      if (fullPathMatch?.[1]) {
        const entry = findZipEntryCaseInsensitive(zip, decodeXmlEntities(fullPathMatch[1]));
        if (entry) return entry;
      }
    } catch {
      // Fall through to scanning for an OPF file.
    }
  }
  const opfName = Object.keys(zip.files).find((name) => name.toLowerCase().endsWith(".opf"));
  return opfName ? zip.file(opfName) : null;
}

async function epubMetadata(filePath) {
  try {
    const buffer = await fs.promises.readFile(filePath);
    const zip = await JSZip.loadAsync(buffer);
    const opfEntry = await resolveOpfEntry(zip);
    if (!opfEntry) return {};

    const opf = await opfEntry.async("string");
    const titleMatch = opf.match(/<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/i);
    const title = cleanText(titleMatch?.[1]);

    const creators = [];
    const seen = new Set();
    const creatorPattern = /<dc:creator\b[^>]*>([\s\S]*?)<\/dc:creator>/gi;
    for (const match of opf.matchAll(creatorPattern)) {
      const name = cleanText(match[1]);
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        creators.push(name);
      }
    }

    return {
      title,
      author: creators.join(", "),
    };
  } catch {
    return {};
  }
}

function createCatalogue(filePath) {
  let cachedItems = null;
  let cachedSignature = "";

  const getFileSignature = () => {
    try {
      const stat = fs.statSync(filePath);
      return `${stat.mtimeMs}:${stat.size}`;
    } catch {
      return "missing";
    }
  };

  const read = () => {
    const signature = getFileSignature();
    if (cachedItems && signature === cachedSignature) {
      return cachedItems.map((item) => ({ ...item }));
    }

    let items = [];
    if (signature !== "missing") {
      try {
        const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
        items = (Array.isArray(data) ? data : []).map(normalizeVolume).filter(Boolean);
      } catch {
        items = [];
      }
    }

    cachedItems = items;
    cachedSignature = signature;
    return items.map((item) => ({ ...item }));
  };

  const save = (items) => {
    const normalized = items.map(normalizeVolume).filter(Boolean);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const temporary = `${filePath}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(normalized, null, 2));
    try {
      fs.renameSync(temporary, filePath);
    } catch {
      fs.copyFileSync(temporary, filePath);
      fs.unlinkSync(temporary);
    }
    cachedItems = normalized;
    cachedSignature = getFileSignature();
  };

  const render = (item) => ({
    ...item,
    fileUrl: `alexandria-file://local/${encodeURIComponent(item.path)}`,
  });

  const list = () => read().filter((item) => fs.existsSync(item.path)).map(render);

  const allowedPaths = () => {
    if (!cachedItems) read();
    return (cachedItems || []).map((item) => item.path);
  };

  const addPaths = async (paths) => {
    const current = read();
    const existingKeys = new Set(current.map((item) => pathKey(item.path)));
    let nextId = current.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
    let changed = false;

    for (const rawFile of paths) {
      if (typeof rawFile !== "string") continue;
      const ext = path.extname(rawFile).toLowerCase();
      if (!SUPPORTED_EXTENSIONS.has(ext)) continue;

      let stat;
      try {
        stat = fs.statSync(rawFile);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;

      const key = pathKey(rawFile);
      if (existingKeys.has(key)) continue;

      const fallback = path
        .basename(rawFile, ext)
        .replace(/[-_]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const metadata = ext === ".epub" ? await epubMetadata(rawFile) : {};
      const title = metadata.title || fallback;
      const entry = normalizeVolume(
        {
          id: nextId++,
          title,
          author: metadata.author || "",
          progress: 0,
          color: PALETTE[current.length % PALETTE.length],
          glyph: title.match(/[A-Za-z0-9Α-Ω]/)?.[0] || "A",
          size: stat.size,
          path: rawFile,
          favorite: false,
          location: "",
        },
        current.length,
      );
      if (!entry) continue;

      current.unshift(entry);
      existingKeys.add(key);
      changed = true;
    }

    if (changed) save(current);
    return list();
  };

  const updateReading = (id, progress, location) => {
    const items = read();
    const item = items.find((entry) => entry.id === id);
    if (!item) return;

    const nextProgress = Math.max(0, Math.min(100, Math.round(Number(progress) || 0)));
    const nextLocation = typeof location === "string" ? location : item.location;
    if (item.progress === nextProgress && item.location === nextLocation) return;

    item.progress = nextProgress;
    item.location = nextLocation;
    save(items);
  };

  const toggleFavorite = (id) => {
    const items = read();
    const item = items.find((entry) => entry.id === id);
    if (item) {
      item.favorite = !item.favorite;
      save(items);
    }
    return list();
  };

  const remove = (id) => {
    const items = read();
    const next = items.filter((entry) => entry.id !== id);
    if (next.length !== items.length) {
      save(next);
    }
    return list();
  };

  return { list, addPaths, updateReading, toggleFavorite, remove, read, allowedPaths };
}

module.exports = { createCatalogue, normalizeVolume, epubMetadata, cleanText };
