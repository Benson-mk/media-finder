#!/usr/bin/env bun
// media-finder lookup: scan media_manifest.jsonl files, print compact shortlist.
// Lookup-only (see docs/adr/0001-lookup-only.md). Zero dependencies, no network.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

type Entry = {
  asset_id?: string;
  source_file?: string;
  media_type?: string;
  updated_at?: string;
  technical?: { width?: number; height?: number; orientation?: string | null };
  summary?: { title?: string; short_caption?: string; detailed_caption?: string };
  tags?: Record<string, string[]>;
  quality?: { overall_score?: number };
  rights?: { license?: string };
};

const USAGE = `Usage: bun run scripts/find.ts <keywords...> [options]

Options:
  --type image|video|audio                 filter by media type
  --orientation landscape|portrait|square filter by orientation (derived from WxH when null)
  --root <dir>                             scan root (default: cwd)
  --limit N                                max shortlist rows (default: 20)
  --json                                   emit JSON array instead of table lines
  --help                                   show this help

Scans **/media_manifest.jsonl under --root (skips node_modules, .git, dot-dirs).
Keywords are OR-matched (case-insensitive substring) against title, captions, and all tag buckets.`;

function fail(msg: string): never {
  console.error(msg + "\n\n" + USAGE);
  process.exit(1);
}

// --- arg parsing ---
const args = process.argv.slice(2);
const keywords: string[] = [];
let type: string | undefined;
let orientation: string | undefined;
let root = process.cwd();
let limit = 20;
let json = false;

for (let i = 0; i < args.length; i++) {
  const a = args[i]!;
  if (a === "--help" || a === "-h") {
    console.log(USAGE);
    process.exit(0);
  } else if (a === "--type") {
    type = args[++i];
    if (!type || !["image", "video", "audio"].includes(type)) fail("--type must be image|video|audio");
  } else if (a === "--orientation") {
    orientation = args[++i];
    if (!orientation || !["landscape", "portrait", "square"].includes(orientation))
      fail("--orientation must be landscape|portrait|square");
  } else if (a === "--root") {
    root = resolve(args[++i] ?? "");
  } else if (a === "--limit") {
    limit = Number(args[++i]);
    if (!Number.isInteger(limit) || limit < 1) fail("--limit must be a positive integer");
  } else if (a === "--json") {
    json = true;
  } else if (a.startsWith("-")) {
    fail(`Unknown flag: ${a}`);
  } else {
    keywords.push(a.toLowerCase());
  }
}

if (keywords.length === 0 && !type && !orientation) fail("Provide keywords or at least one filter.");
if (!existsSync(root) || !statSync(root).isDirectory()) fail(`--root is not a directory: ${root}`);

// --- discovery ---
function findManifests(dir: string, out: string[]): void {
  let dirents;
  try {
    dirents = readdirSync(dir, { withFileTypes: true });
  } catch {
    return; // unreadable dir: skip
  }
  for (const d of dirents) {
    if (d.isDirectory()) {
      if (d.name === "node_modules" || d.name.startsWith(".")) continue;
      findManifests(resolve(dir, d.name), out);
    } else if (d.name === "media_manifest.jsonl") {
      out.push(resolve(dir, d.name));
    }
  }
}
const manifests: string[] = [];
findManifests(root, manifests);

// --- parse + dedupe ---
let malformed = 0;
let totalLines = 0;
const byId = new Map<string, { entry: Entry; manifestDir: string }>();
let superseded = 0;

for (const m of manifests) {
  const mDir = dirname(m);
  for (const line of readFileSync(m, "utf8").split("\n")) {
    if (!line.trim()) continue;
    totalLines++;
    let e: Entry;
    try {
      e = JSON.parse(line);
    } catch {
      malformed++;
      continue;
    }
    const id = e.asset_id ?? `line:${m}:${totalLines}`;
    const prev = byId.get(id);
    if (prev) {
      superseded++;
      // keep latest updated_at; ties/missing -> last occurrence wins
      if ((prev.entry.updated_at ?? "") > (e.updated_at ?? "")) continue;
    }
    byId.set(id, { entry: e, manifestDir: mDir });
  }
}

// --- existence check ---
// ponytail: source_file resolution is three fixed attempts (root, manifestDir,
// manifestDir+basename). Ceiling: manifests moved after ingest with deep
// relative paths. Upgrade path: ancestor-walk resolution.
function resolveSource(e: Entry, mDir: string): string | null {
  if (!e.source_file) return null;
  for (const c of [resolve(root, e.source_file), resolve(mDir, e.source_file), resolve(mDir, basename(e.source_file))]) {
    if (existsSync(c)) return c;
  }
  return null;
}

// --- matching ---
function deriveOrientation(e: Entry): string | null {
  const o = e.technical?.orientation;
  if (o) return o;
  const w = e.technical?.width;
  const h = e.technical?.height;
  if (typeof w !== "number" || typeof h !== "number") return null;
  return w > h ? "landscape" : w < h ? "portrait" : "square";
}

function matchCount(e: Entry): number {
  if (keywords.length === 0) return 0;
  const hay: string[] = [];
  const s = e.summary;
  for (const t of [s?.title, s?.short_caption, s?.detailed_caption]) if (t) hay.push(t.toLowerCase());
  for (const bucket of Object.values(e.tags ?? {})) {
    if (Array.isArray(bucket)) for (const tag of bucket) hay.push(String(tag).toLowerCase());
  }
  let n = 0;
  for (const kw of keywords) if (hay.some((h) => h.includes(kw))) n++;
  return n;
}

type Hit = { e: Entry; path: string; matched: number; orientation: string | null };
let stale = 0;
const hits: Hit[] = [];

for (const { entry: e, manifestDir } of byId.values()) {
  if (type && e.media_type !== type) continue;
  const ori = deriveOrientation(e);
  if (orientation && ori !== orientation) continue;
  const matched = matchCount(e);
  if (keywords.length > 0 && matched === 0) continue;
  const path = resolveSource(e, manifestDir);
  if (!path) {
    stale++;
    continue;
  }
  hits.push({ e, path, matched, orientation: ori });
}

hits.sort((a, b) => {
  if (b.matched !== a.matched) return b.matched - a.matched;
  const qa = a.e.quality?.overall_score;
  const qb = b.e.quality?.overall_score;
  if (qa !== qb) return (qb ?? -1) - (qa ?? -1); // missing quality last
  return (b.e.updated_at ?? "").localeCompare(a.e.updated_at ?? "");
});
const shown = hits.slice(0, limit);

// --- output ---
if (json) {
  console.log(
    JSON.stringify(
      shown.map((h) => {
        // ingester writes <name>.media.json with the media extension replaced;
        // also try appended form for tools that keep it.
        const candidates = [h.path.replace(/\.[^./]+$/, "") + ".media.json", h.path + ".media.json"];
        const sidecar = candidates.find((c) => existsSync(c)) ?? null;
        return {
          asset_id: h.e.asset_id ?? null,
          source_file: h.path,
          sidecar,
          media_type: h.e.media_type ?? null,
          width: h.e.technical?.width ?? null,
          height: h.e.technical?.height ?? null,
          orientation: h.orientation,
          title: h.e.summary?.title ?? null,
          match_count: h.matched,
          quality: h.e.quality?.overall_score ?? null,
          license: h.e.rights?.license ?? null,
          tags_core: (h.e.tags?.core ?? []).slice(0, 10),
        };
      }),
      null,
      2,
    ),
  );
} else if (shown.length === 0) {
  console.log("No matching media found.");
} else {
  for (const h of shown) {
    const t = h.e.technical;
    const dims = t?.width && t?.height ? `${t.width}x${t.height}` : "?x?";
    const q = h.e.quality?.overall_score != null ? `q${h.e.quality.overall_score}` : "q-";
    let title = h.e.summary?.title ?? "(untitled)";
    if (title.length > 60) title = title.slice(0, 57) + "...";
    const tags = (h.e.tags?.core ?? []).slice(0, 5).join(", ") || "-";
    const license = h.e.rights?.license ?? "-";
    console.log(
      `[${h.matched}/${keywords.length}] ${h.e.media_type ?? "?"} ${dims} ${q} "${title}" | ${tags} | ${license} | ${h.path}`,
    );
  }
}

console.error(
  `${hits.length} hits from ${byId.size} entries in ${manifests.length} manifests ` +
    `(${stale} stale skipped, ${superseded} superseded, ${malformed} malformed)`,
);
