#!/usr/bin/env bash
set -euo pipefail

# OpenCloud Web Calendar updater
# Downloads a release archive of web-calendar from GitHub Releases, validates
# manifest.json (and optional SHA-256 checksum), and atomically swaps the
# target OpenCloud web apps directory with automatic rollback on failure.

readonly SCRIPT_NAME="$(basename "$0")"
readonly ASSET_NAME="web-calendar.zip"
readonly DEFAULT_REPO="LordGuenni/opencloud-web-calendar"
readonly DEFAULT_VERSION="latest"
readonly DEFAULT_DIR="/var/lib/opencloud/web/assets/apps/web-calendar"

REPO="${OPENCLOUD_CALENDAR_REPO:-$DEFAULT_REPO}"
VERSION="${OPENCLOUD_CALENDAR_VERSION:-$DEFAULT_VERSION}"
TARGET_DIR="${OPENCLOUD_CALENDAR_DIR:-$DEFAULT_DIR}"
BACKUP=1
DRY_RUN=0

TMP_DIR=""
STAGE_TARGET=""
TEMP_OLD=""

cleanup() {
  if [[ -n "$STAGE_TARGET" && -d "$STAGE_TARGET" ]]; then
    rm -rf "$STAGE_TARGET"
  fi
  if [[ -n "$TEMP_OLD" && -d "$TEMP_OLD" ]]; then
    rm -rf "$TEMP_OLD"
  fi
  if [[ -n "$TMP_DIR" && -d "$TMP_DIR" ]]; then
    rm -rf "$TMP_DIR"
  fi
}
trap cleanup EXIT

log() {
  printf '[update-web-calendar] %s\n' "$*"
}

warn() {
  printf '[update-web-calendar] WARNING: %s\n' "$*" >&2
}

die() {
  printf '[update-web-calendar] ERROR: %s\n' "$*" >&2
  exit 1
}

usage() {
  cat <<EOF
Usage: ${SCRIPT_NAME} [OPTIONS]

Install or update the OpenCloud Web Calendar extension from GitHub Releases.

Options:
  -d, --dir <path>        Target app directory to install/update
                          (default: ${DEFAULT_DIR})
                          Env: OPENCLOUD_CALENDAR_DIR
  -v, --version <tag>     Release tag (e.g. v1.3.1) or "latest"
                          (default: ${DEFAULT_VERSION})
                          Env: OPENCLOUD_CALENDAR_VERSION
      --repo <owner/repo> GitHub repository slug
                          (default: ${DEFAULT_REPO})
                          Env: OPENCLOUD_CALENDAR_REPO
      --backup            Keep a timestamped backup of the previous install (default)
      --no-backup         Remove previous install after successful atomic swap
      --dry-run           Show planned URL, target path, and actions without modifying disk
  -h, --help              Show this help message and exit

Examples:
  ${SCRIPT_NAME} --dir /var/lib/opencloud/web/assets/apps/web-calendar
  ${SCRIPT_NAME} --dir /var/lib/opencloud/web/assets/apps/web-calendar --version v1.3.1
  ${SCRIPT_NAME} --dry-run --dir /tmp/test-cal --version v1.3.1
EOF
}

require_value() {
  local opt="$1"
  local val="${2:-}"
  if [[ -z "$val" ]]; then
    die "Option '${opt}' requires a value. Run '${SCRIPT_NAME} --help' for usage."
  fi
}

parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      -d|--dir)
        require_value "$1" "${2:-}"
        TARGET_DIR="$2"
        shift 2
        ;;
      --dir=*)
        TARGET_DIR="${1#*=}"
        require_value "--dir" "$TARGET_DIR"
        shift
        ;;
      -v|--version)
        require_value "$1" "${2:-}"
        VERSION="$2"
        shift 2
        ;;
      --version=*)
        VERSION="${1#*=}"
        require_value "--version" "$VERSION"
        shift
        ;;
      --repo)
        require_value "$1" "${2:-}"
        REPO="$2"
        shift 2
        ;;
      --repo=*)
        REPO="${1#*=}"
        require_value "--repo" "$REPO"
        shift
        ;;
      --backup)
        BACKUP=1
        shift
        ;;
      --no-backup)
        BACKUP=0
        shift
        ;;
      --dry-run)
        DRY_RUN=1
        shift
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      *)
        printf '[update-web-calendar] ERROR: Unknown option: %s\n\n' "$1" >&2
        usage >&2
        exit 1
        ;;
    esac
  done
}

validate_inputs() {
  # Strip trailing slashes unless TARGET_DIR is "/"
  while [[ "$TARGET_DIR" != "/" && "$TARGET_DIR" == */ ]]; do
    TARGET_DIR="${TARGET_DIR%/}"
  done

  if [[ -z "$TARGET_DIR" || "$TARGET_DIR" == "/" ]]; then
    die "Invalid target directory: '${TARGET_DIR}'"
  fi

  if [[ ! "$REPO" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]]; then
    die "Invalid GitHub repository slug: '${REPO}' (expected owner/repo)"
  fi

  if [[ -z "$VERSION" || "$VERSION" == *"/"* || "$VERSION" == *".."* || "$VERSION" =~ [[:space:]] ]]; then
    die "Invalid version tag: '${VERSION}'"
  fi
}

detect_tools() {
  if command -v curl >/dev/null 2>&1; then
    DOWNLOADER="curl"
  elif command -v wget >/dev/null 2>&1; then
    DOWNLOADER="wget"
  else
    die "Required command not found: install 'curl' or 'wget'."
  fi

  if ! command -v unzip >/dev/null 2>&1; then
    die "Required command not found: install 'unzip'."
  fi

  if command -v sha256sum >/dev/null 2>&1; then
    SHA256_CMD="sha256sum"
  elif command -v shasum >/dev/null 2>&1; then
    SHA256_CMD="shasum"
  else
    SHA256_CMD=""
  fi
}

download_file() {
  local url="$1"
  local dest="$2"
  if [[ "$DOWNLOADER" == "curl" ]]; then
    curl -fsSL --retry 3 --retry-delay 1 -o "$dest" "$url"
  else
    wget -q --tries=3 -O "$dest" "$url"
  fi
}

compute_sha256() {
  local file="$1"
  if [[ "$SHA256_CMD" == "sha256sum" ]]; then
    sha256sum "$file" | awk '{print $1}'
  elif [[ "$SHA256_CMD" == "shasum" ]]; then
    shasum -a 256 "$file" | awk '{print $1}'
  else
    return 1
  fi
}

get_dir_mode() {
  local dir="$1"
  stat -c '%a' "$dir" 2>/dev/null || stat -f '%Lp' "$dir" 2>/dev/null || true
}

get_dir_owner() {
  local dir="$1"
  stat -c '%u:%g' "$dir" 2>/dev/null || stat -f '%u:%g' "$dir" 2>/dev/null || true
}

locate_app_root() {
  local extract_dir="$1"

  if [[ -f "${extract_dir}/web-calendar/manifest.json" ]]; then
    printf '%s\n' "${extract_dir}/web-calendar"
    return 0
  fi

  if [[ -f "${extract_dir}/manifest.json" ]]; then
    printf '%s\n' "$extract_dir"
    return 0
  fi

  local found_dirs=()
  local entry
  for entry in "$extract_dir"/*; do
    if [[ -d "$entry" && -f "${entry}/manifest.json" ]]; then
      found_dirs+=("$entry")
    fi
  done

  if [[ "${#found_dirs[@]}" -eq 1 ]]; then
    printf '%s\n' "${found_dirs[0]}"
    return 0
  fi

  return 1
}

main() {
  parse_args "$@"
  validate_inputs
  detect_tools

  local download_url checksum_url
  if [[ "$VERSION" == "latest" ]]; then
    download_url="https://github.com/${REPO}/releases/latest/download/${ASSET_NAME}"
    checksum_url="https://github.com/${REPO}/releases/latest/download/${ASSET_NAME}.sha256"
  else
    download_url="https://github.com/${REPO}/releases/download/${VERSION}/${ASSET_NAME}"
    checksum_url="https://github.com/${REPO}/releases/download/${VERSION}/${ASSET_NAME}.sha256"
  fi

  local backup_label="enabled (keep timestamped backup)"
  if [[ "$BACKUP" -eq 0 ]]; then
    backup_label="disabled (remove previous version after swap)"
  fi

  if [[ "$DRY_RUN" -eq 1 ]]; then
    log "DRY RUN — no files will be downloaded or modified."
    printf '  Repository:   %s\n' "$REPO"
    printf '  Version:      %s\n' "$VERSION"
    printf '  Archive URL:  %s\n' "$download_url"
    printf '  Checksum URL: %s\n' "$checksum_url"
    printf '  Target dir:   %s\n' "$TARGET_DIR"
    printf '  Backup mode:  %s\n' "$backup_label"
    printf '  Downloader:   %s\n' "$DOWNLOADER"
    printf '\nPlanned actions:\n'
    printf '  1. Download %s into a temporary staging directory\n' "$ASSET_NAME"
    printf '  2. Verify SHA-256 checksum if %s.sha256 is published for this release\n' "$ASSET_NAME"
    printf '  3. Extract archive and verify manifest.json is present\n'
    printf '  4. Stage extracted files beside %s (preserving existing permissions/ownership)\n' "$TARGET_DIR"
    if [[ "$BACKUP" -eq 1 ]]; then
      printf '  5. Atomically swap into %s and keep previous install as %s.bak.<timestamp>\n' "$TARGET_DIR" "$TARGET_DIR"
    else
      printf '  5. Atomically swap into %s and remove previous install on success\n' "$TARGET_DIR"
    fi
    exit 0
  fi

  TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/web-calendar-update.XXXXXX")"
  local archive_path="${TMP_DIR}/${ASSET_NAME}"
  local checksum_path="${TMP_DIR}/${ASSET_NAME}.sha256"
  local extract_dir="${TMP_DIR}/extract"
  mkdir -p "$extract_dir"

  log "Downloading ${download_url} ..."
  if ! download_file "$download_url" "$archive_path"; then
    die "Failed to download ${download_url}"
  fi

  if [[ -n "$SHA256_CMD" ]]; then
    if download_file "$checksum_url" "$checksum_path" 2>/dev/null; then
      local expected_hash actual_hash
      expected_hash="$(awk 'NR==1 {print $1}' "$checksum_path")"
      if [[ ! "$expected_hash" =~ ^[A-Fa-f0-9]{64}$ ]]; then
        die "Invalid SHA-256 checksum format in ${checksum_url}"
      fi
      actual_hash="$(compute_sha256 "$archive_path")"
      if [[ "${actual_hash,,}" != "${expected_hash,,}" ]]; then
        die "SHA-256 checksum mismatch! Expected ${expected_hash}, got ${actual_hash}"
      fi
      log "SHA-256 checksum verified (${actual_hash})."
    else
      warn "Checksum file (${ASSET_NAME}.sha256) not available for release '${VERSION}'; skipping verification."
    fi
  else
    warn "Neither 'sha256sum' nor 'shasum' is available; skipping checksum verification."
  fi

  log "Extracting ${ASSET_NAME} ..."
  if ! unzip -q "$archive_path" -d "$extract_dir"; then
    die "Failed to extract ${archive_path}"
  fi

  local app_src_dir
  if ! app_src_dir="$(locate_app_root "$extract_dir")"; then
    die "Archive validation failed: manifest.json not found in extracted archive."
  fi
  log "Validated manifest.json in extracted archive."

  local parent_dir app_basename orig_mode orig_owner
  parent_dir="$(dirname "$TARGET_DIR")"
  app_basename="$(basename "$TARGET_DIR")"
  orig_mode=""
  orig_owner=""

  if [[ -e "$TARGET_DIR" && ! -d "$TARGET_DIR" ]]; then
    die "Target path exists and is not a directory: ${TARGET_DIR}"
  fi

  if [[ -d "$TARGET_DIR" ]]; then
    orig_mode="$(get_dir_mode "$TARGET_DIR")"
    orig_owner="$(get_dir_owner "$TARGET_DIR")"
  fi

  mkdir -p "$parent_dir"
  STAGE_TARGET="$(mktemp -d "${parent_dir}/.${app_basename}.staging.XXXXXX")"
  cp -a "${app_src_dir}/." "$STAGE_TARGET/"

  if [[ -n "$orig_mode" ]]; then
    chmod "$orig_mode" "$STAGE_TARGET" 2>/dev/null || warn "Could not preserve directory mode ${orig_mode}."
  else
    chmod 755 "$STAGE_TARGET" 2>/dev/null || true
  fi

  if [[ -n "$orig_owner" && "$(id -u)" -eq 0 ]]; then
    chown -R "$orig_owner" "$STAGE_TARGET" || warn "Could not preserve ownership ${orig_owner}."
  fi

  if [[ -d "$TARGET_DIR" ]]; then
    local old_dest
    if [[ "$BACKUP" -eq 1 ]]; then
      local ts
      ts="$(date +%Y%m%d%H%M%S)"
      old_dest="${TARGET_DIR}.bak.${ts}"
      if [[ -e "$old_dest" ]]; then
        old_dest="${TARGET_DIR}.bak.${ts}.$$"
      fi
    else
      old_dest="${parent_dir}/.${app_basename}.old.$$"
      TEMP_OLD="$old_dest"
    fi

    log "Swapping ${TARGET_DIR} ..."
    mv "$TARGET_DIR" "$old_dest"

    if ! mv "$STAGE_TARGET" "$TARGET_DIR"; then
      warn "Atomic swap failed; rolling back to previous installation..."
      if mv "$old_dest" "$TARGET_DIR"; then
        TEMP_OLD=""
        die "Update failed and was rolled back cleanly."
      else
        TEMP_OLD=""
        die "Update AND rollback failed! Previous installation is preserved at: ${old_dest}"
      fi
    fi
    STAGE_TARGET=""

    if [[ "$BACKUP" -eq 1 ]]; then
      log "Previous installation backed up to: ${old_dest}"
    else
      rm -rf "$old_dest"
      TEMP_OLD=""
    fi
  else
    log "Installing into ${TARGET_DIR} ..."
    mv "$STAGE_TARGET" "$TARGET_DIR"
    STAGE_TARGET=""
  fi

  log "Successfully installed web-calendar (${VERSION}) to ${TARGET_DIR}."
  if [[ -f "${TARGET_DIR}/csp.defaults.yaml" ]]; then
    log "Found per-app CSP file: ${TARGET_DIR}/csp.defaults.yaml (OpenCloud 9.3.0+)."
  fi
  log "Restart OpenCloud if required for asset or CSP changes to take effect."
}

main "$@"
