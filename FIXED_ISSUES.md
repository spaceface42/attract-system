# Fixed Issues and Improvements

## Lifecycle and scene management

- Prevented stale scene mounts from affecting replacement scenes.
- Prevented old mount timeouts from aborting newer scenes.
- Added Wake Lock cleanup during rapid enter/exit and disconnect flows.
- Added explicit lifecycle states: `disconnected`, `idle`, `mounting`, `active`, and `exiting`.
- Prevented `unmount()` from running on scenes that were never mounted.
- Added scene names to `attract:error` event details.

## Stage and template handling

- Added a transparent built-in stage fallback when no HTML template is present.
- Enabled safe programmatic creation of `<attract-mode>`.
- Added safe handling when `template-id` changes.
- Preserved custom HTML stage templates when supplied.

## Media and cursor behavior

- Detects media that is already playing when attract mode connects.
- Removes paused, ended, or disconnected media from the active-media set.
- Kept cursor creation opt-in: the shared kernel no longer creates `<ascii-cursor>` automatically.
- Cursor activation is controlled explicitly by the app's `boot.ts`.

## Floating images

- Made the floating-image overlay transparent.
- Fixed invalid `height: auto%` CSS.
- Added responsive SVG sizing.
- Added collision-aware initial placement to reduce overlap.
- Added validation for speed, repulsion, and hover configuration values.

## Asset loading

- Improved image-load abort cleanup.
- Removed image event handlers after load, error, or cancellation.
- Added an abort check after image decoding completes.

## Build and verification

- Made `npm run build` build the Spaceface app by default.
- Added validation that generated HTML references an existing compiled entrypoint.
- Added `npm test` with floating-image placement tests.
- Verified Spaceface, starter, and cursor builds.

## Documentation

- Updated the README for template fallback behavior.
- Documented lifecycle state and `sceneName` error-event details.
- Documented that cursor creation is opt-in.
