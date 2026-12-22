# Changelog

Notable changes to Reading Room are documented here. Versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.5.0] - 2026-12-22

### Changed

- Redesigned the desktop UI in a modern **Warm Editorial** style: sleek forest-emerald sidebar with inline SVG icons, minimal sticky top bar with `Ctrl+K` search pill, **Continue Reading** spotlight card (remembering the last opened book), rounded procedural book covers with clean geometric accents, and streamlined reader chrome.
- Removed legacy Greek/antique ornaments (temple hero banner, rotated diamond cover frames, alpha empty seal, and typographic flourishes).
- Updated the download website, README screenshots, and walkthrough GIF to match the new UI.

## [1.4.0] - 2026-12-22

### Added

- Download website hosted on GitHub Pages at `readingroom.builtbyanant.site`.
- Brand-new open-book Reading Room icon (`build/icon.png`, 7-size `build/icon.ico`, `desktop/public/icon.png`, `site/assets/icon.png`).
- Library sorting (Recent, Title, Author, Progress).
- PDF outline/bookmarks sidebar with active section highlight and saved zoom/fit mode.
- EPUB reading themes (Light, Sepia, Night) and font-size controls.
- A reproducible animated product walkthrough generated from real Electron smoke-test states.
- A complete Windows installation, checksum, upgrade, portable-use, and uninstallation guide.

### Changed

- Rebranded the application, installer, and repository references from Mouseion to **Reading Room**, with automatic migration of existing `%APPDATA%\Mouseion\library.json` and saved preferences.
- Upgraded `epubjs`'s `@xmldom/xmldom` override to `0.9.12` and resolved all runtime dependency vulnerabilities.
- Hardened PDF/EPUB reader lifecycle, catalogue metadata parsing, canonical path deduplication, and Electron navigation guards.
- Polished reader header alignment, removed redundant EPUB scrollbars, and locked background scroll while reading.
- Expanded the Electron smoke flow to cover favourites, catalogue search, reading progress, and second-page render completion.

## [1.3.0] - 2026-08-11

### Added

- Windows CI for type checking, tests, Electron smoke coverage, dependency auditing, and unpacked packaging.
- CodeQL scanning and Dependabot update configuration.
- End-to-end EPUB and PDF smoke fixtures with optional real-app screenshot capture.
- Tests for the allow-listed local book protocol.

### Changed

- Hardened renderer-to-main IPC so library operations are accepted only from the main frame.
- Restricted the custom file protocol to catalogued PDF and EPUB paths.
- Added a restrictive Content Security Policy to the desktop renderer.
- Updated React, Vite, Electron, Electron Builder, and related development dependencies.
- Expanded project, privacy, verification, and release documentation.

### Security

- Resolved all dependency vulnerabilities reported by `npm audit` at release preparation time.

[Unreleased]: https://github.com/Anantgoel2005/Reading-Room/compare/v1.5.0...HEAD
[1.5.0]: https://github.com/Anantgoel2005/Reading-Room/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/Anantgoel2005/Reading-Room/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/Anantgoel2005/Reading-Room/compare/v1.2.0...v1.3.0
