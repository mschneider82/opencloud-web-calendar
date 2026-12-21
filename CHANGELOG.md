# Changelog

All notable changes to `opencloud-web-calendar` are documented in this file.

## [Unreleased]

### Added

- OpenCloud 9.3.0 compatibility (`@opencloud-eu/*` v9.0.0)
- Per-app default Content Security Policy file (`public/csp.defaults.yaml`) for OpenCloud 9.3.0+ automatic CSP merging
- Release updater script (`scripts/update.sh`) with checksum verification, `manifest.json` validation, atomic directory swap, rollback, and `--dry-run` mode
- SHA-256 release checksums (`web-calendar.zip.sha256`) and CI quality checks (`check:types`, `lint`, `format:check`, `test:unit`)

### Changed

- Updated local Docker Compose dev stack to OpenCloud `9.3.0`, fixed app mount path to `/web/apps/web-calendar`, configured `PROXY_CSP_CONFIG_FILE_LOCATION` per-app globbing, and ran `builder`/`builder-watch` as non-root host UID/GID

### Removed

- Removed unused root debug script `test-parser.ts` and leftover `web-app-skeleton` release boilerplate

## [1.3.1](https://github.com/LordGuenni/opencloud-web-calendar/releases/tag/v1.3.1) - 2026-11-20

### Dependencies

- Bump `fast-xml-parser` to `5.12.1` and `happy-dom` to `21.0.4`

## [1.3.0](https://github.com/LordGuenni/opencloud-web-calendar/releases/tag/v1.3.0) - 2026-11-20

### Added

- Full Radicale CalDAV/CardDAV features (tasks, journals, contacts) and UI/UX improvements

## [1.2.1](https://github.com/LordGuenni/opencloud-web-calendar/releases/tag/v1.2.1) - 2026-08-23

### Added

- Register link-joined users into mapped shares and display them in the user list

## [1.2.0](https://github.com/LordGuenni/opencloud-web-calendar/releases/tag/v1.2.0) - 2026-08-23

### Added

- Calendar share links, invite dialog, and link permission controls

## [1.1.2](https://github.com/LordGuenni/opencloud-web-calendar/releases/tag/v1.1.2) - 2026-06-17

### Fixed

- Standardized release archive naming (`web-calendar.zip`) and internal directory layout (`web-calendar/`)

## [1.1.1](https://github.com/LordGuenni/opencloud-web-calendar/releases/tag/v1.1.1) - 2026-06-17

### Fixed

- Fixed escape handling for `.` and event display logic

## [1.1](https://github.com/LordGuenni/opencloud-web-calendar/releases/tag/v1.1) - 2026-06-10

### Added

- Calendar sharing UI with Radicale 3.7.x support, invitation handling, status badges, and leave-share flow

## [1.0.4](https://github.com/LordGuenni/opencloud-web-calendar/releases/tag/v1.0.4) - 2026-06-08

### Changed

- Removed legacy app tile registration

## [1.0.3](https://github.com/LordGuenni/opencloud-web-calendar/releases/tag/v1.0.3) - 2026-06-08

### Added

- Location autocomplete via OpenStreetMap Nominatim and CSP documentation

## [1.0.2](https://github.com/LordGuenni/opencloud-web-calendar/releases/tag/v1.0.2) - 2026-06-08

### Changed

- Hidden event time prefix in calendar view and simplified installation docs

## [1.0.1](https://github.com/LordGuenni/opencloud-web-calendar/releases/tag/v1.0.1) - 2026-06-08

### Added

- Initial OpenCloud CalDAV calendar web extension and CI release workflow
