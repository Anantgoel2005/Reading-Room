<div align="center">
  <img src="build/icon.png" alt="Reading Room icon" width="112" />
  <h1>Reading Room</h1>
  <p><strong>Your private reading room for PDF and EPUB books.</strong></p>
  <p>A polished, offline-first Windows desktop library — formerly known as Mouseion.</p>

  [![Download site](https://img.shields.io/badge/website-readingroom.builtbyanant.site-173b34.svg)](https://readingroom.builtbyanant.site)
  [![CI](https://github.com/Anantgoel2005/Reading-Room/actions/workflows/ci.yml/badge.svg)](https://github.com/Anantgoel2005/Reading-Room/actions/workflows/ci.yml)
  [![CodeQL](https://github.com/Anantgoel2005/Reading-Room/actions/workflows/codeql.yml/badge.svg)](https://github.com/Anantgoel2005/Reading-Room/actions/workflows/codeql.yml)
  [![Latest release](https://img.shields.io/github/v/release/Anantgoel2005/Reading-Room?label=release)](https://github.com/Anantgoel2005/Reading-Room/releases/latest)
  [![License: MIT](https://img.shields.io/badge/license-MIT-c7a15a.svg)](LICENSE)
  [![Platform: Windows](https://img.shields.io/badge/platform-Windows-173b34.svg)](#download)
</div>

![Reading Room demo showing the private library, search, favourites, EPUB reading, and PDF page traversal](docs/assets/demo.gif)

<div align="center">
  <sub>Real application states captured by the Electron smoke test. <a href="https://github.com/Anantgoel2005/Reading-Room/releases/download/v1.3.0/Mouseion-demo-v1.3.0.mp4">Watch the full-quality MP4</a>.</sub>
</div>

## Why Reading Room

Most reading apps begin with an account or a cloud upload. Reading Room begins with the files already on your computer. It provides a focused library and two purpose-built readers while keeping every book, preference, and reading position on the device.

| Capability | What it delivers |
| --- | --- |
| Private by design | No account, analytics, telemetry, cloud storage, or network dependency |
| PDF reading | Outline/bookmarks, page navigation, animated turns, zoom, fit modes, keyboard, wheel, and swipe controls |
| EPUB reading | Metadata extraction, table of contents, reading themes, font sizing, and remembered reading position |
| Library management | Search, sorting, format filters, favourites, progress, grid/list views, and drag-and-drop import |
| Safe ownership | Removing an entry never deletes the original book file |
| Windows distribution | Installer and portable executables published through GitHub Releases |

<details>
<summary><strong>See the PDF reader</strong></summary>

![Reading Room rendering a local PDF in its custom reader](docs/assets/reader.png)

</details>

## Download

Visit **[readingroom.builtbyanant.site](https://readingroom.builtbyanant.site)** or grab the newest Windows installer or portable edition from the [latest GitHub release](https://github.com/Anantgoel2005/Reading-Room/releases/latest).

- **Installer:** best for a normal Windows installation with Start menu and desktop shortcuts.
- **Portable:** runs directly without installation and is convenient for removable or temporary environments.

Reading Room currently targets 64-bit Windows 10 and newer. The release is not commercially code-signed, so Windows SmartScreen may show an “unrecognized app” warning. See [Security](#security-and-privacy) before running a downloaded binary.

For checksum verification, SmartScreen guidance, installer steps, portable usage, upgrades, and uninstallation, follow the [Windows installation guide](docs/INSTALLATION.md).

### Quick install

1. Download `ReadingRoom-Setup-1.5.0-x64.exe` and `SHA256SUMS.txt` from the [v1.5.0 release](https://github.com/Anantgoel2005/Reading-Room/releases/tag/v1.5.0).
2. Verify the installer with `Get-FileHash .\ReadingRoom-Setup-1.5.0-x64.exe -Algorithm SHA256`.
3. Run the installer, choose the destination, and launch Reading Room from the Start menu or desktop shortcut.
4. Select **Add books** and choose local PDF or EPUB files. Reading Room catalogues them without copying or uploading them.

## Architecture

Reading Room deliberately keeps its privileged surface small:

```mermaid
flowchart LR
    UI["React + TypeScript UI"] -->|"narrow preload API"| IPC["validated Electron IPC"]
    IPC --> Main["sandboxed Electron main process"]
    Main --> Catalogue["local JSON catalogue"]
    Main --> Protocol["allow-listed local file protocol"]
    Protocol --> Books["catalogued PDF and EPUB files"]
```

The renderer runs with context isolation, sandboxing, Node integration disabled, and a restrictive Content Security Policy. The custom file protocol canonicalizes every request and serves only catalogued `.pdf` and `.epub` files; arbitrary local paths are rejected.

## Development

Requirements: Windows and Node.js 22 or newer.

```powershell
git clone https://github.com/Anantgoel2005/Reading-Room.git
cd Reading-Room
npm ci
npm run desktop:dev
```

In a second terminal:

```powershell
npm run desktop:start
```

## Quality gates

```powershell
npm run verify
npm run desktop:package
```

`npm run verify` performs a TypeScript check, production renderer build, catalogue and protocol tests, a real Electron smoke test, and a high-severity dependency audit. The smoke test creates temporary PDF and EPUB fixtures, opens both formats in the sandboxed desktop app, validates rendering and page traversal, and deletes the fixtures afterward.

Set `READING_ROOM_DEMO_DIR` before running the smoke test to capture the reproducible README demo states:

```powershell
$env:READING_ROOM_DEMO_DIR = "$PWD\demo-frames"
npm run smoke
```

Every pull request also runs the verification suite, creates an unpacked Windows package, and receives CodeQL analysis. Dependabot keeps npm packages and GitHub Actions under review.

## Security and privacy

- Library metadata is stored in the local application-data directory.
- Original books remain at their existing paths and are never uploaded by Reading Room.
- There are no accounts, analytics, cloud services, or telemetry.
- Official release assets expose SHA-256 digests in GitHub's release metadata.

Please report vulnerabilities privately using GitHub's **Security → Report a vulnerability** flow. Full guidance and the SmartScreen limitation are documented in [SECURITY.md](SECURITY.md).

## Build a release

```powershell
npm run desktop:build
```

The NSIS installer and portable executable are written to `release/`. Generated binaries are intentionally excluded from Git; official artifacts are distributed only through [GitHub Releases](https://github.com/Anantgoel2005/Reading-Room/releases).

## License

Reading Room is available under the [MIT License](LICENSE).
