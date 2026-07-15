import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FIND = join(import.meta.dir, "find.ts");

function run(...args: string[]) {
  const p = Bun.spawnSync(["bun", "run", FIND, ...args]);
  return {
    code: p.exitCode,
    out: p.stdout.toString(),
    err: p.stderr.toString(),
  };
}

function entry(over: Record<string, unknown>): string {
  return JSON.stringify({
    schema_version: "1.1",
    asset_id: "sha256:x",
    source_file: "a.jpg",
    media_type: "image",
    updated_at: "2026-01-01T00:00:00.000Z",
    technical: { width: 200, height: 100, orientation: null },
    summary: { title: "a title", short_caption: "", detailed_caption: "" },
    tags: { core: [] },
    rights: { license: "Test License" },
    ...over,
  });
}

function makeLib(lines: string[], files: string[]): string {
  const root = mkdtempSync(join(tmpdir(), "mf-"));
  const lib = join(root, "lib");
  mkdirSync(lib, { recursive: true });
  writeFileSync(join(lib, "media_manifest.jsonl"), lines.join("\n") + "\n");
  for (const f of files) writeFileSync(join(lib, f), "");
  return root;
}

describe("find.ts", () => {
  test("1. OR matching: coast/dusk tags match 'beach dusk' with count 1", () => {
    const root = makeLib(
      [entry({ asset_id: "sha256:1", source_file: "a.jpg", tags: { core: ["coast", "dusk"] } })],
      ["a.jpg"],
    );
    const r = run("beach", "dusk", "--root", root);
    expect(r.code).toBe(0);
    expect(r.out).toContain("[1/2]");
  });

  test("2. dedupe by asset_id keeps newer updated_at", () => {
    const root = makeLib(
      [
        entry({ asset_id: "sha256:d", source_file: "old.jpg", updated_at: "2026-01-01T00:00:00.000Z", tags: { core: ["dog"] } }),
        entry({ asset_id: "sha256:d", source_file: "new.jpg", updated_at: "2026-02-01T00:00:00.000Z", tags: { core: ["dog"] } }),
      ],
      ["old.jpg", "new.jpg"],
    );
    const r = run("dog", "--root", root);
    expect(r.out).toContain("new.jpg");
    expect(r.out).not.toContain("old.jpg");
    expect(r.err).toContain("1 superseded");
  });

  test("3. stale entry (missing source_file) skipped and counted", () => {
    const root = makeLib(
      [
        entry({ asset_id: "sha256:s1", source_file: "gone.jpg", tags: { core: ["cat"] } }),
        entry({ asset_id: "sha256:s2", source_file: "here.jpg", tags: { core: ["cat"] } }),
      ],
      ["here.jpg"],
    );
    const r = run("cat", "--root", root);
    expect(r.out).toContain("here.jpg");
    expect(r.out).not.toContain("gone.jpg");
    expect(r.err).toContain("1 stale skipped");
  });

  test("4. null orientation derived from dims: 100x200 is portrait only", () => {
    const root = makeLib(
      [entry({ asset_id: "sha256:o", technical: { width: 100, height: 200, orientation: null }, tags: { core: ["tree"] } })],
      ["a.jpg"],
    );
    expect(run("tree", "--root", root, "--orientation", "portrait").out).toContain("a.jpg");
    expect(run("tree", "--root", root, "--orientation", "landscape").out).toContain("No matching media found.");
  });

  test("5. --type video excludes image entries", () => {
    const root = makeLib(
      [
        entry({ asset_id: "sha256:i", source_file: "img.jpg", media_type: "image", tags: { core: ["sun"] } }),
        entry({ asset_id: "sha256:v", source_file: "vid.mp4", media_type: "video", tags: { core: ["sun"] } }),
      ],
      ["img.jpg", "vid.mp4"],
    );
    const r = run("sun", "--root", root, "--type", "video");
    expect(r.out).toContain("vid.mp4");
    expect(r.out).not.toContain("img.jpg");
  });

  test("6. missing quality prints q- / json quality null", () => {
    const root = makeLib([entry({ asset_id: "sha256:q", tags: { core: ["fox"] } })], ["a.jpg"]);
    expect(run("fox", "--root", root).out).toContain("q-");
    const j = JSON.parse(run("fox", "--root", root, "--json").out);
    expect(j[0].quality).toBeNull();
  });

  test("7. malformed line skipped without crash", () => {
    const root = makeLib(
      ["{not json!!!", entry({ asset_id: "sha256:m", tags: { core: ["owl"] } })],
      ["a.jpg"],
    );
    const r = run("owl", "--root", root);
    expect(r.code).toBe(0);
    expect(r.out).toContain("a.jpg");
    expect(r.err).toContain("1 malformed");
  });

  test("8. --json includes sidecar path when .media.json exists", () => {
    const root = makeLib(
      [entry({ asset_id: "sha256:j", tags: { core: ["ant"] } })],
      ["a.jpg", "a.jpg.media.json"],
    );
    const j = JSON.parse(run("ant", "--root", root, "--json").out);
    expect(j[0].sidecar).toEndWith("a.jpg.media.json");
    expect(j[0].source_file).toEndWith("a.jpg");
    expect(j[0].match_count).toBe(1);
  });

  test("9. node_modules manifests are not scanned", () => {
    const root = makeLib([entry({ asset_id: "sha256:n", tags: { core: ["bee"] } })], ["a.jpg"]);
    const nm = join(root, "node_modules", "pkg");
    mkdirSync(nm, { recursive: true });
    writeFileSync(join(nm, "media_manifest.jsonl"), entry({ asset_id: "sha256:nm", source_file: "x.jpg", tags: { core: ["bee"] } }) + "\n");
    writeFileSync(join(nm, "x.jpg"), "");
    const r = run("bee", "--root", root);
    expect(r.err).toContain("in 1 manifests");
    expect(r.out).not.toContain("x.jpg");
  });
});
