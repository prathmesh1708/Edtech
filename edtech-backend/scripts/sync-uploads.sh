#!/usr/bin/env bash
#
# Pull the live site's uploaded study material down to this computer.
#
# Uploads live on the disk of the server that received them (edtech-backend/uploads),
# while only the link is kept in the database. A developer's backend connected to the
# online database therefore knows about every file the live server holds but has none
# of them, and every View/Download gives:
#
#     {"message":"Not Found - /api/uploads/<name>"}
#
# This script copies them across so those links resolve locally. It is one-way on
# purpose: files are only ever fetched, never sent. Uploading from a local admin panel
# is refused by middleware/uploadGuard.js for the same reason.
#
# Usage:
#   ./scripts/sync-uploads.sh              # fetch anything missing
#   ./scripts/sync-uploads.sh --dry-run    # list what it would fetch, copy nothing
#
# Override the source with environment variables:
#   UPLOADS_REMOTE_HOST   default studywisely.in
#   UPLOADS_REMOTE_USER   default studywisely
#   UPLOADS_REMOTE_PATH   default /home/studywisely/app/edtech-backend/uploads
#   UPLOADS_REMOTE_PORT   default 22
#
set -euo pipefail

REMOTE_HOST="${UPLOADS_REMOTE_HOST:-studywisely.in}"
REMOTE_USER="${UPLOADS_REMOTE_USER:-studywisely}"
REMOTE_PATH="${UPLOADS_REMOTE_PATH:-/home/studywisely/app/edtech-backend/uploads}"
REMOTE_PORT="${UPLOADS_REMOTE_PORT:-22}"

# Resolve from this script, not the shell's working directory, so it can be run from
# anywhere — the same reason UPLOAD_DIR in routes/uploadRoutes.js is resolved that way.
LOCAL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/uploads"

DRY_RUN=()
IS_DRY_RUN=no
case "${1:-}" in
  --dry-run) DRY_RUN=(--dry-run); IS_DRY_RUN=yes ;;
  "") ;;
  *) echo "Unknown option: $1 (expected --dry-run)" >&2; exit 2 ;;
esac

command -v rsync >/dev/null || { echo "rsync is not installed." >&2; exit 1; }

mkdir -p "$LOCAL_DIR"

echo "Source: ${REMOTE_USER}@${REMOTE_HOST}:${REMOTE_PATH}/"
echo "Target: ${LOCAL_DIR}/"
if [ "$IS_DRY_RUN" = yes ]; then echo "(dry run — nothing will be written)"; fi
echo

# --ignore-existing: a name is a timestamp plus 8 random bytes, so a name that matches
#   is the same file; never re-transfer one, and never overwrite a local test upload.
# No --delete: files you uploaded locally with ALLOW_LOCAL_UPLOADS=true are kept.
# ${DRY_RUN[@]+...} so an empty array is not an unbound variable under `set -u`,
# which bash 3.2 (still the default /bin/bash on macOS) treats as a fatal error.
rsync -rtvz --progress --ignore-existing ${DRY_RUN[@]+"${DRY_RUN[@]}"} \
  -e "ssh -p ${REMOTE_PORT}" \
  "${REMOTE_USER}@${REMOTE_HOST}:${REMOTE_PATH}/" \
  "${LOCAL_DIR}/"

echo
echo "Local uploads: $(find "$LOCAL_DIR" -type f | wc -l | tr -d ' ') files."
