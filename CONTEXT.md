# Media Finder

LLM skill for looking up already-ingested local media. Searches `media_manifest.jsonl` files produced by media-ingester (and media-tagger, same schema) to find a suitable asset for a task. Lookup-only: it never downloads or tags media itself.

## Language

**Manifest**
A `media_manifest.jsonl` file written by media-ingester or media-tagger: one JSON line per asset in media-tagger v1.1 schema. Append-only, so it may contain duplicate or stale entries. Discovered by scanning `**/media_manifest.jsonl` from the current working directory, plus any user-supplied path.
_Avoid_: index, database, catalog

**Sidecar**
The `<filename>.media.json` file next to each media asset — the full, current metadata record for that asset. The finder reads a sidecar only to deep-dive a shortlisted candidate; manifests are for scanning.
_Avoid_: metadata file, json file

**Lookup**
The finder's whole job: filter manifest entries by keyword, media type, and orientation, and return a compact shortlist. The LLM — not the script — judges suitability and ranks. A lookup that finds nothing is a valid outcome.
_Avoid_: search (too easily confused with media-ingester's provider `search` command), query

**Shortlist**
The compact one-line-per-hit output of a lookup: source file, media type, dimensions, title, top tags, quality score, license. Deliberately small so it fits in LLM context; full detail lives in the sidecar.
_Avoid_: results, matches, hits

**Stale entry**
A manifest line whose `source_file` no longer exists on disk, or that has been superseded by a later line with the same `asset_id`. Lookups dedupe by `asset_id` (last line wins) and skip missing files, reporting the skipped count.
_Avoid_: dead entry, orphan

**Miss**
A lookup that returns no suitable asset. On a miss the skill suggests — but never runs — the sister tools: media-ingester to fetch new stock media, or media-tagger to tag existing untagged local media.
_Avoid_: no results, failure
