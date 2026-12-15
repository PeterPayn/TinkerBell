#!/usr/bin/env bash
# All JS tests in one place: `make check` and both release workflows run this.
set -euo pipefail
cd "$(dirname "$0")/.."
node --experimental-strip-types --test tools/snooze.test.mjs
node --experimental-strip-types --test tools/received.test.mjs
node --test tools/theme.test.mjs
node --test tools/compose.test.mjs
node --test tools/tasks.test.mjs
node --test tools/brief.test.mjs
node --test tools/sync.test.mjs
node --test tools/syncfile.test.mjs
node --test tools/wifi.test.mjs
node --test tools/lists.test.mjs
node --test tools/views.test.mjs
node --test tools/shortcuts.test.mjs
node --test tools/backup.test.mjs
node --test tools/reminders.test.mjs
node --test tools/attach.test.mjs
node --test tools/share.test.mjs
node --test tools/task-edit.test.mjs
node --experimental-strip-types --test tools/task-capture.test.mjs
node --experimental-strip-types --test tools/batch.test.mjs
node --test tools/system-words.test.mjs
node --test tools/motion.test.mjs
node --test tools/back.test.mjs
node --test tools/overlay.test.mjs
node --test tools/css-radius.test.mjs
node --experimental-strip-types --test tools/attachment-upload.test.mjs
node --experimental-strip-types --test tools/undo.test.mjs
node --experimental-strip-types --test tools/entryline.test.mjs
node --experimental-strip-types --test tools/motion-token.test.mjs
node --test tools/frames.test.mjs
node --test tools/qr-roundtrip.test.mjs
node --test tools/widgets.test.mjs
node tools/sync-jsqr.mjs --check
