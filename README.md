# Calendar for OpenCloud

A CalDAV/CardDAV calendar application integrated as a native [OpenCloud](https://opencloud.eu/) web extension. View, create, edit, and share calendar events, tasks, journals, and contacts directly within OpenCloud.

> **Compatibility:** Built for **OpenCloud 9.3.0+** (`@opencloud-eu/*` v9.0.0), including per-app `csp.defaults.yaml` support, OpenCloud theme tokens, and RTL layouts.

![Screenshot](screenshot.png)

## Features

- CalDAV/CardDAV integration with OpenCloud backend (e.g. Radicale)
- Month, week, and day views with drag & drop event rescheduling
- Multiple calendar support with color coding and visibility toggles
- Calendar sharing, share links, and invitation management
- Tasks (VTODO), Journals (VJOURNAL), and Contacts (CardDAV) panels
- ICS import and export
- Location autocomplete via OpenStreetMap Nominatim
- All-day, timed, and recurring events with ETag-based conflict detection
- OpenCloud light/dark theme integration and RTL layout support
- Multi-language support (English, German) synced with user profile

## Installation & Updating

### Option A: Automated Install / Update Script (Recommended)

Use [`scripts/update.sh`](scripts/update.sh) to download a release of `web-calendar.zip` from GitHub Releases, verify its SHA-256 checksum (when published), validate `manifest.json`, and atomically swap the target directory with automatic rollback on failure:

```bash
# Install or update to the latest release
./scripts/update.sh --dir /var/lib/opencloud/web/assets/apps/web-calendar

# Install a specific release tag
./scripts/update.sh --dir /var/lib/opencloud/web/assets/apps/web-calendar --version v1.3.1

# Preview URL, target path, and planned actions without modifying disk
./scripts/update.sh --dry-run --dir /var/lib/opencloud/web/assets/apps/web-calendar

# Replace without keeping a timestamped .bak directory
./scripts/update.sh --dir /var/lib/opencloud/web/assets/apps/web-calendar --no-backup
```

Run `./scripts/update.sh --help` for all options and environment variable defaults (`OPENCLOUD_CALENDAR_DIR`, `OPENCLOUD_CALENDAR_VERSION`, `OPENCLOUD_CALENDAR_REPO`).

### Option B: Manual Installation

Download `web-calendar.zip` from the [Releases](https://github.com/LordGuenni/opencloud-web-calendar/releases) page (and optionally verify it against `web-calendar.zip.sha256`).

The archive contains a top-level `web-calendar/` folder, so extract it into your OpenCloud web apps directory:

```bash
unzip -o web-calendar.zip -d /var/lib/opencloud/web/assets/apps/
```

This creates `/var/lib/opencloud/web/assets/apps/web-calendar/` containing `manifest.json` and `csp.defaults.yaml`. OpenCloud automatically discovers extensions placed in this directory.

### 2. Configure Content Security Policy (CSP)

#### OpenCloud 9.3.0+ (Per-App CSP — Recommended)

`web-calendar` ships its required CSP directives in `csp.defaults.yaml` (built from [`public/csp.defaults.yaml`](public/csp.defaults.yaml)) next to `manifest.json`. Configure `PROXY_CSP_CONFIG_FILE_LOCATION` to merge per-app CSP files alongside your global `csp.yaml`:

```yaml
# docker-compose.yml (or OpenCloud environment)
environment:
  PROXY_CSP_CONFIG_FILE_LOCATION: '/var/lib/opencloud/web/assets/apps/*/csp.yaml,/var/lib/opencloud/web/assets/apps/*/csp.defaults.yaml,/etc/opencloud/csp.yaml'
```

_(Adjust the app path prefix to match your `WEB_ASSET_APPS_PATH`, e.g. `/web/apps/*/csp.defaults.yaml` in the local dev stack.)_

#### Manual CSP Configuration (OpenCloud < 9.3.0 or Custom `csp.yaml`)

If you manage a single `csp.yaml` manually, allow `data:` in `font-src` (for FullCalendar's bundled icon font) and `https://nominatim.openstreetmap.org/` in `connect-src` (for location search):

```yaml
# csp.yaml
directives:
  font-src:
    - "'self'"
    - 'data:'
  connect-src:
    - "'self'"
    - 'https://nominatim.openstreetmap.org/'
```

### 3. Configure CalDAV / CardDAV Backend Proxy (if not already set up)

The calendar requires a CalDAV/CardDAV backend (e.g., Radicale). If your OpenCloud proxy is not already configured to route CalDAV/CardDAV requests, add the following routes:

```yaml
# proxy.yaml
additional_policies:
  - name: default
    routes:
      - endpoint: /caldav/
        backend: http://your-caldav-server:5232
        remote_user_header: X-Remote-User
        skip_x_access_token: true
        additional_headers:
          - X-Script-Name: /caldav
      - endpoint: /.well-known/caldav
        backend: http://your-caldav-server:5232
        remote_user_header: X-Remote-User
        skip_x_access_token: true
        additional_headers:
          - X-Script-Name: /caldav
      - endpoint: /carddav/
        backend: http://your-caldav-server:5232
        remote_user_header: X-Remote-User
        skip_x_access_token: true
        additional_headers:
          - X-Script-Name: /carddav
      - endpoint: /.well-known/carddav
        backend: http://your-caldav-server:5232
        remote_user_header: X-Remote-User
        skip_x_access_token: true
        additional_headers:
          - X-Script-Name: /carddav
```

### 4. Restart OpenCloud

Restart OpenCloud to pick up the new extension and CSP/proxy configuration.

## Kubernetes / Helm Deployment

For Kubernetes deployments using the OpenCloud Helm chart:

### 1. Configure CSP

On OpenCloud 9.3.0+, enable per-app CSP globbing in `PROXY_CSP_CONFIG_FILE_LOCATION` so `web-calendar/csp.defaults.yaml` is picked up automatically. Alternatively, add the directives directly to your Helm values / ConfigMap:

```yaml
# values.yaml or ConfigMap
csp:
  directives:
    font-src:
      - "'self'"
      - 'data:'
    connect-src:
      - "'self'"
      - 'https://nominatim.openstreetmap.org/'
```

### 2. Configure CalDAV / CardDAV Proxy Routes (if not already set up)

```yaml
# proxy.yaml ConfigMap
additional_policies:
  - name: default
    routes:
      - endpoint: /caldav/
        backend: http://opencloud-radicale:5232
        remote_user_header: X-Remote-User
        skip_x_access_token: true
        additional_headers:
          - X-Script-Name: /caldav
      - endpoint: /.well-known/caldav
        backend: http://opencloud-radicale:5232
        remote_user_header: X-Remote-User
        skip_x_access_token: true
        additional_headers:
          - X-Script-Name: /caldav
      - endpoint: /carddav/
        backend: http://opencloud-radicale:5232
        remote_user_header: X-Remote-User
        skip_x_access_token: true
        additional_headers:
          - X-Script-Name: /carddav
      - endpoint: /.well-known/carddav
        backend: http://opencloud-radicale:5232
        remote_user_header: X-Remote-User
        skip_x_access_token: true
        additional_headers:
          - X-Script-Name: /carddav
```

### 3. Deploy Extension Files

Use an init container (or `scripts/update.sh`) to extract `web-calendar.zip` into `/var/lib/opencloud/web/assets/apps/web-calendar/`.

## Development

### Prerequisites

- [Node.js](https://nodejs.org/) >= 22
- [pnpm](https://pnpm.io/installation) (see `packageManager` field in `package.json` for the exact version)
- Docker and Docker Compose (for local OpenCloud 9.3.0 dev server)

### Build with Docker (no local Node/pnpm required)

The `builder` and `builder-watch` services run under your host `UID`/`GID` (`${UID:-1000}:${GID:-1000}`) so generated `dist/` files are not owned by `root`:

```bash
# Build production bundle to dist/
UID=$(id -u) GID=$(id -g) docker compose run --rm builder

# Or watch mode during development
UID=$(id -u) GID=$(id -g) docker compose run --rm builder-watch
```

### Setup (Host Node.js)

```bash
pnpm install
pnpm build:w
```

### Local Development Server

`docker-compose.yml` starts OpenCloud `9.3.0` (override via `OC_IMAGE`), Traefik, and Radicale, mounts `./dist` at `/web/apps/web-calendar`, and enables OpenCloud 9.3.0 per-app CSP merging:

```bash
docker compose up
```

Then open `https://host.docker.internal:9200` (default credentials: `admin`/`admin`).

### Build & Quality Checks (Host Node.js)

```bash
pnpm check:types
pnpm lint
pnpm format:check
pnpm test:unit -- --run
pnpm build
```

The production build is output to `dist/` (including `dist/manifest.json` and `dist/csp.defaults.yaml`).

## Architecture

The application is built with:

- **Vue 3** with Composition API
- **FullCalendar** for calendar rendering
- **CalDAV / CardDAV** protocols for calendar, task, journal, and contact synchronization
- **ical.js** for iCalendar parsing and generation
- **Tailwind CSS** with `@opencloud-eu/extension-sdk` theme tokens

### Key Components

- `CalendarView.vue` - Main calendar component using FullCalendar
- `CalendarToolbar.vue` - Navigation and view switching controls
- `CalendarSidebar.vue` - Calendar list with visibility toggles
- `EventDialog.vue` - Event creation and editing modal
- `TasksPanel.vue` / `JournalsPanel.vue` / `ContactsPanel.vue` - Radicale CalDAV/CardDAV panels

### Composables

- `useCalendars` - Calendar list management
- `useEvents` - Event fetching and caching
- `useEventEditor` - Event creation/editing state machine

### CalDAV Integration

The CalDAV client (`src/caldav/client.ts`) handles:

- Calendar discovery via PROPFIND
- Event fetching via REPORT
- Event creation, updates, and deletion via PUT/DELETE
- ETag-based conflict detection

## License

[Apache-2.0](LICENSE)
