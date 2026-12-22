const { app, BrowserWindow, dialog, ipcMain, net, protocol } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { createCatalogue } = require("./catalogue.cjs");
const { resolveLibraryFileRequest } = require("./protocol.cjs");

const appDataDir = path.join(app.getPath("appData"), "Reading Room");
const libraryFile = path.join(appDataDir, "library.json");

if (!fs.existsSync(libraryFile)) {
  for (const legacyName of ["Mouseion", "The Alexandrian", "the-alexandrian-reader"]) {
    const legacyFile = path.join(app.getPath("appData"), legacyName, "library.json");
    if (!fs.existsSync(legacyFile)) continue;
    try {
      fs.mkdirSync(appDataDir, { recursive: true });
      fs.copyFileSync(legacyFile, libraryFile);
      break;
    } catch {
      // Keep starting cleanly even if a legacy catalogue cannot be copied.
    }
  }
}

app.setPath("userData", appDataDir);

protocol.registerSchemesAsPrivileged([
  {
    scheme: "alexandria-file",
    privileges: {
      corsEnabled: true,
      secure: true,
      standard: true,
      stream: true,
      supportFetchAPI: true,
    },
  },
]);

let mainWindow;

function createWindow() {
  const indexHtmlPath = path.join(__dirname, "..", "desktop-dist", "index.html");
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 650,
    show: true,
    backgroundColor: "#f2ead8",
    title: "Reading Room",
    icon: path.join(__dirname, "..", "desktop-dist", "icon.png"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => {
    event.preventDefault();
  });

  window.loadFile(indexHtmlPath);
  mainWindow = window;
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = undefined;
  });
  return window;
}

function fromMainFrame(handler) {
  return (event, ...args) => {
    if (
      !mainWindow ||
      mainWindow.isDestroyed() ||
      event.senderFrame !== mainWindow.webContents.mainFrame
    ) {
      throw new Error("Rejected IPC request from an untrusted frame");
    }
    return handler(...args);
  };
}

function registerIpcHandlers(catalogue) {
  ipcMain.handle("library:list", fromMainFrame(() => catalogue.list()));
  ipcMain.handle(
    "library:choose",
    fromMainFrame(async () => {
      const result = await dialog.showOpenDialog({
        title: "Add books to Reading Room",
        properties: ["openFile", "multiSelections"],
        filters: [{ name: "PDF and EPUB books", extensions: ["pdf", "epub"] }],
      });
      return result.canceled ? catalogue.list() : catalogue.addPaths(result.filePaths);
    }),
  );
  ipcMain.handle(
    "library:add-paths",
    fromMainFrame((paths) =>
      catalogue.addPaths(Array.isArray(paths) ? paths.filter((p) => typeof p === "string") : []),
    ),
  );
  ipcMain.handle(
    "library:reading",
    fromMainFrame((id, progress, location) => {
      if (!Number.isFinite(id) || !Number.isFinite(Number(progress))) return;
      if (location !== undefined && typeof location !== "string") return;
      catalogue.updateReading(id, progress, location);
    }),
  );
  ipcMain.handle(
    "library:favorite",
    fromMainFrame((id) => (Number.isFinite(id) ? catalogue.toggleFavorite(id) : catalogue.list())),
  );
  ipcMain.handle(
    "library:remove",
    fromMainFrame((id) => (Number.isFinite(id) ? catalogue.remove(id) : catalogue.list())),
  );
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(() => {
    const catalogue = createCatalogue(libraryFile);

    protocol.handle("alexandria-file", async (request) => {
      const filePath = resolveLibraryFileRequest(request.url, catalogue.allowedPaths());
      if (!filePath) return new Response("Not found", { status: 404 });
      try {
        return await net.fetch(pathToFileURL(filePath).toString());
      } catch {
        return new Response("Not found", { status: 404 });
      }
    });

    registerIpcHandlers(catalogue);
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("second-instance", () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
