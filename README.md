# media-finder

LLM skill repo for looking up already-ingested local media in `media_manifest.jsonl` files (media-tagger v1.1 schema).

## What this is

- LLM skill entrypoint: `SKILL.md`
- Lookup script: `scripts/find.ts` (Bun, zero dependencies)
- Lookup-only by design: never downloads, never tags, never contacts a network — see [docs/adr/0001-lookup-only.md](docs/adr/0001-lookup-only.md)
- Manifests come from [media-ingester](https://github.com/Benson-mk/media-ingester) (stock media fetch) and [media-tagger](https://github.com/Benson-mk/media-tagger) (tag existing local media)

## Prerequisites

- [Bun](https://bun.sh) v1.3+

No install step, no API keys, no `.env`.

## Usage

Show help:

```sh
bun run scripts/find.ts --help
```

Keyword lookup (scans `**/media_manifest.jsonl` from the current directory):

```sh
bun run scripts/find.ts sunset beach
```

Filter by type and orientation, scanning another project's library:

```sh
bun run scripts/find.ts sunset --type image --orientation landscape --root /path/to/project
```

Machine-readable output:

```sh
bun run scripts/find.ts sunset --json --limit 5
```

## Output

Table mode prints one shortlist line per hit to stdout:

```
[1/1] image 6000x3376 q8.2 "Stunning sunset over a rocky beach..." | beautiful, clouds, coastline, dusk, evening light | pexels | /abs/path/to/file.jpeg
```

Fields: `[matched/total keywords]`, media type, dimensions, quality score (`q-` when absent), title, first 5 core tags, license, absolute path to the media file.

`--json` emits an array with `asset_id`, absolute `source_file` and `sidecar` paths, dimensions, orientation, `match_count`, `quality`, `license`, and top core tags.

A summary always goes to stderr: hits, entries, manifests scanned, plus stale / superseded / malformed counts. Manifests are append-only, so the script dedupes by `asset_id` (newest wins) and skips entries whose media file no longer exists. No hits is a valid outcome (`No matching media found.`, exit 0).

## Related projects

- **[media-ingester](https://github.com/Benson-mk/media-ingester)** — searches and downloads stock media (Pexels, Pixabay, Unsplash, Wikimedia Commons), writing the sidecars and manifests this repo reads.
- **[media-tagger](https://github.com/Benson-mk/media-tagger)** — tags existing local media into the same v1.1 sidecar/manifest schema.

## Tests

```sh
bun test
```
