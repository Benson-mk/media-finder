---
name: media-finder
description: Look up already-ingested local media by searching media_manifest.jsonl files (media-tagger v1.1 schema) to find a suitable photo, video, or audio asset. Lookup-only - never downloads or tags.
---

# media-finder

## Overview

Lookup skill for local media libraries. Runs a Lookup over `media_manifest.jsonl` Manifests written by media-ingester and media-tagger, and returns a compact Shortlist. The agent - not the script - judges suitability. This skill never downloads media, never tags media, and never contacts a network (see `docs/adr/0001-lookup-only.md`).

## When to Use

- find a suitable local photo, video, or audio asset for a task
- look up ingested assets by keyword, media type, or orientation
- pick media from a project's local library before fetching anything new
- search `media_manifest.jsonl` entries

## When Not to Use

- fetching NEW stock media (use [media-ingester](https://github.com/Benson-mk/media-ingester))
- tagging untagged local files (use [media-tagger](https://github.com/Benson-mk/media-tagger))
- semantic/embedding similarity search (keyword substring matching only)

## Workflow

1. **Lookup** - run the script from this repo:

   ```sh
   bun run scripts/find.ts <keywords...> [--type image|video|audio] [--orientation landscape|portrait|square] [--root <dir>] [--limit N] [--json]
   ```

   - Keywords are OR-matched (case-insensitive substring) against title, captions, and every tag bucket. More matched terms = listed first.
   - `--root` defaults to the current working directory; point it at the project whose media library you are searching.
   - `--orientation` is derived from width/height when the manifest field is null.
   - `--json` emits a machine-readable array including each hit's absolute `source_file` and `sidecar` path - prefer it for programmatic use.
   - Stale entries (missing files, superseded duplicates) are skipped automatically; counts go to stderr.

2. **Read the Shortlist** - each line: `[matched/total] type WxH q<score> "title" | top core tags | license | absolute path`.

3. **Deep-dive finalists via the Sidecar** - for each candidate worth considering, read its `.media.json` sidecar (the exact path is in the `--json` output's `sidecar` field) and check `summary.best_use`, `summary.not_recommended_for`, the full tag buckets, and `rights` before choosing.

4. **Judge suitability yourself** - the script only filters. Weigh the task's needs (subject, mood, orientation, license) against the sidecar detail.

## On a Miss

A Lookup that finds nothing suitable is a valid outcome. Suggest to the user - never run yourself:

- **[media-ingester](https://github.com/Benson-mk/media-ingester)** - fetch new stock media from Pexels, Pixabay, Unsplash, or Wikimedia Commons.
- **[media-tagger](https://github.com/Benson-mk/media-tagger)** - tag existing untagged local media into the same v1.1 schema so future Lookups can find it.

## Rights Reminder

Before publishing any selected asset, verify `rights.license` and the credits in its Sidecar. Provider attribution rules differ (Pexels, Pixabay, Unsplash, Wikimedia Commons) - the sidecar records what is required.
