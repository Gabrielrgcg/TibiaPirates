#!/usr/bin/env node
/**
 * otbm-slice CLI. Run with: node --max-old-space-size=8192 src/cli.ts <command> ...
 * (or `npm run cli -- <command> ...` inside tools/otbm-slice).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { loadDatapackCatalog } from "./catalog.ts";
import { collectItemIds, compareItemSets, convertMap, suggestIdMap } from "./convert.ts";
import { parseItemsOtb } from "./itemsotb.ts";
import { parseItemsXml } from "./itemsxml.ts";
import { roundTripReport } from "./roundtrip.ts";
import { parseBoxes } from "./geometry.ts";
import { formatInspect, inspectStream, tilesInBoxes } from "./inspect.ts";
import { findPath, isTool, Walker, type WalkerOptions } from "./reach.ts";
import { extractStream } from "./extract.ts";
import { annotate } from "./annotate.ts";
import { verify } from "./verify.ts";
import { filterSpawnXml, parseSpawnXml, spawnsForTemplate } from "./spawns.ts";
import { decodeMap, encodeMap } from "./otbm.ts";
import { checkClosedArea, generateMap, houseXml, spawnXml, type LayoutConfig } from "./generate.ts";
import { renderLayoutPreview } from "./png.ts";
import { loadRegionConfig, scriptedEdge, templateBoxes } from "./region.ts";
import { auditRegion, buildTemplate, formatAudit } from "./pipeline.ts";

const DEFAULT_DATAPACK = new URL("../../../third_party/tfs/data", import.meta.url);

function write(path: string, data: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

function json(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (x instanceof Map ? Object.fromEntries(x) : x), 2) + "\n";
}

const USAGE = `otbm-slice <command> [options]

  roundtrip <map>                               decode+re-encode every node, report byte differences
  compare-items <map> --src-otb F --src-xml F --dst-otb F --dst-xml F [--out F] [--id-map-out F.json]
  convert <map> --target-otb F [--id-map F.json ...] [--spawn-file N] [--house-file N]
          [--description S] --out F [--report F]
  inspect <map> --box x1,y1,z1:x2,y2,z2 [--box ...] [--datapack DIR] [--json] [--all]
  extract <map> --box ... [--box ...] --out F [--report F]
  annotate <template.otbm> --config region.json --out F [--report F]
  route <map> --box ... --from x,y,z --to x,y,z [--tools rope,shovel,pick,scythe,machete] [--within N] [--max-level N] [--path]
        [--config region.json]                  (also walks the region's leverGates and scriptedTransitions)
                                                BFS path over the tiles inside the boxes (for sizing boxes)
  verify <template.otbm> --config region.json [--datapack DIR]
  spawns <spawn.xml> --config region.json --out F
  filter-spawns <spawn.xml> --monsters DIR --out F [--keep-npcs]
  generate <layout.json> --out F.otbm [--report F.json] [--preview F.png] [--target-otb F] [--datapack DIR]
                                                our own map from an ASCII layout (writes <spawnFile>/<houseFile> next to --out)
  build <map> --config region.json --spawn F --out-dir DIR [--datapack DIR] [--suggest-exits] [--check]
                                                extract + annotate + verify + spawns in one go
                                                (--check: also fail on view cuts, see check)
  check <map> <region.json> [<region.json> ...] [--spawn F] [--datapack DIR] [--json]
                                                closed-map audit (user rule 2026-10-22): reachable tiles whose 15x11
                                                view shows a hard black cut where the master map goes on, and floor
                                                changes or teleports leading out of the template that aren't closed
`;

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const { values: o, positionals: pos } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      box: { type: "string", multiple: true },
      out: { type: "string" },
      "out-dir": { type: "string" },
      report: { type: "string" },
      config: { type: "string" },
      datapack: { type: "string" },
      json: { type: "boolean" },
      all: { type: "boolean" },
      "src-otb": { type: "string" },
      "src-xml": { type: "string" },
      "dst-otb": { type: "string" },
      "dst-xml": { type: "string" },
      "target-otb": { type: "string" },
      "id-map": { type: "string", multiple: true },
      "id-map-out": { type: "string" },
      "spawn-file": { type: "string" },
      "house-file": { type: "string" },
      description: { type: "string" },
      spawn: { type: "string" },
      monsters: { type: "string" },
      "keep-npcs": { type: "boolean" },
      from: { type: "string" },
      to: { type: "string" },
      tools: { type: "string" },
      within: { type: "string" },
      "max-level": { type: "string" },
      "suggest-exits": { type: "boolean" },
      check: { type: "boolean" },
      path: { type: "boolean" },
      preview: { type: "string" },
    },
  });
  const datapack = o.datapack ?? DEFAULT_DATAPACK.pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const needBoxes = (b: string[] | undefined): string[] => {
    if (!b?.length) throw new Error(`missing --box

${USAGE}`);
    return b;
  };
  const need = (v: string | undefined, name: string): string => {
    if (!v) throw new Error(`missing ${name}\n\n${USAGE}`);
    return v;
  };

  switch (cmd) {
    case "roundtrip": {
      const r = roundTripReport(readFileSync(need(pos[0], "<map>")));
      process.stdout.write(json({ ...r, mismatchedAreas: r.mismatchedAreas.slice(0, 20), mismatchCount: r.mismatchedAreas.length }));
      return r.identical ? 0 : 1;
    }
    case "compare-items": {
      const buf = readFileSync(need(pos[0], "<map>"));
      const used = collectItemIds(buf);
      const names = (p: string) => new Map([...parseItemsXml(readFileSync(p, "latin1"))].map(([id, x]) => [id, x.name]));
      const src = parseItemsOtb(readFileSync(need(o["src-otb"], "--src-otb")));
      const dst = parseItemsOtb(readFileSync(need(o["dst-otb"], "--dst-otb")));
      const srcNames = names(need(o["src-xml"], "--src-xml"));
      const dstNames = names(need(o["dst-xml"], "--dst-xml"));
      const r = compareItemSets(used, src, dst, srcNames, dstNames);
      const sug = suggestIdMap(used, src, dst, srcNames, dstNames);
      if (o["id-map-out"]) {
        write(o["id-map-out"], json({ _comment: "source server id -> target server id (generated by otbm-slice compare-items)", ...Object.fromEntries([...sug.map].map(([k, v]) => [String(k), v])) }));
      }
      const out = { suggestion: sug, source: { major: src.major, minor: src.minor, build: src.build, csd: src.csd, items: src.items.size }, target: { major: dst.major, minor: dst.minor, build: dst.build, csd: dst.csd, items: dst.items.size }, ...r };
      if (o.out) write(o.out, json(out));
      const { missingInTarget, deprecatedInTarget, clientIdChanged, nameChanged, ...summary } = r;
      process.stdout.write(json({ ...summary, remapSuggested: sug.map.size, remapInstances: sug.notes.reduce((a, n) => a + n.count, 0), flagged: sug.flagged.length, unresolved: sug.unresolved.length, missingInTarget: missingInTarget.length, deprecatedInTarget: deprecatedInTarget.length, clientIdChanged: clientIdChanged.length, nameChanged: nameChanged.length }));
      return 0;
    }
    case "convert": {
      const buf = readFileSync(need(pos[0], "<map>"));
      const target = parseItemsOtb(readFileSync(need(o["target-otb"], "--target-otb")));
      // several --id-map files: later files override earlier ones; keys starting with "_" are comments
      const idMap = new Map<number, number>();
      for (const f of o["id-map"] ?? []) {
        for (const [k, v] of Object.entries(JSON.parse(readFileSync(f, "utf8")) as Record<string, unknown>)) {
          if (/^\d+$/.test(k) && typeof v === "number") idMap.set(Number(k), v);
        }
      }
      const r = convertMap(buf, { target, idMap, spawnFile: o["spawn-file"], houseFile: o["house-file"], description: o.description });
      write(need(o.out, "--out"), r.bytes);
      const rep = { header: { ...r.header, identifier: undefined, rootExtra: undefined }, dropped: r.dropped, droppedChildren: r.droppedChildren, remapped: r.remapped, droppedPositions: r.droppedPositions.slice(0, 500), droppedPositionCount: r.droppedPositions.length };
      if (o.report) write(o.report, json(rep));
      process.stdout.write(json({ ...rep, droppedPositions: undefined }));
      return 0;
    }
    case "inspect": {
      const boxes = parseBoxes(needBoxes(o.box));
      const r = inspectStream(readFileSync(need(pos[0], "<map>")), boxes, loadDatapackCatalog(datapack), { all: !!o.all });
      process.stdout.write(o.json ? json(r) : formatInspect(r, { all: !!o.all }));
      return 0;
    }
    case "route": {
      const boxes = parseBoxes(needBoxes(o.box));
      const cat = loadDatapackCatalog(datapack);
      const p3 = (v: string) => {
        const [x, y, z] = v.split(",").map(Number);
        return { x: x!, y: y!, z: z! };
      };
      const tiles = [...tilesInBoxes(readFileSync(need(pos[0], "<map>")), boxes)];
      const maxLevel = o["max-level"] !== undefined ? Number(o["max-level"]) : undefined;
      // --config region.json: walk the region's lever gates and scripted transitions too (source coordinates)
      const region = o.config ? loadRegionConfig(o.config) : undefined;
      const wopt: WalkerOptions = {
        ...(maxLevel !== undefined ? { maxLevel } : {}),
        ...(region ? { gates: (region.leverGates ?? []).map((g) => ({ pos: g.gate, itemId: g.itemId })), scripted: (region.scriptedTransitions ?? []).map((t) => scriptedEdge(t)) } : {}),
      };
      const r = findPath(new Walker(tiles, cat, wopt), cat, p3(need(o.from, "--from")), p3(need(o.to, "--to")), {
        tools: (o.tools ?? "").split(",").filter(isTool),
        within: o.within !== undefined ? Number(o.within) : 1,
      });
      const floors: Record<number, { minX: number; maxX: number; minY: number; maxY: number; steps: number }> = {};
      for (const q of r.path) {
        const f = (floors[q.z] ??= { minX: q.x, maxX: q.x, minY: q.y, maxY: q.y, steps: 0 });
        f.minX = Math.min(f.minX, q.x);
        f.maxX = Math.max(f.maxX, q.x);
        f.minY = Math.min(f.minY, q.y);
        f.maxY = Math.max(f.maxY, q.y);
        f.steps++;
      }
      process.stdout.write(json({ found: r.found, start: r.start, steps: r.steps, explored: r.explored, toolsUsed: r.toolsUsed, doors: r.doors, doorsOnPath: r.doorsOnPath, transitions: r.transitions, pathBoundsByFloor: floors, ...(o.path ? { path: r.path.map((q) => `${q.x},${q.y},${q.z}`) } : {}) }));
      return r.found ? 0 : 1;
    }
    case "generate": {
      const cfgPath = need(pos[0], "<layout.json>");
      const cfg = JSON.parse(readFileSync(cfgPath, "utf8")) as LayoutConfig;
      const otb = parseItemsOtb(readFileSync(o["target-otb"] ?? `${datapack}/items/items.otb`));
      cfg.itemsMajor ??= otb.major;
      cfg.itemsMinor ??= otb.minor;
      const known = (id: number) => {
        const it = otb.items.get(id);
        return it !== undefined && it.group !== 14;
      };
      const g = generateMap(cfg, { known });
      const out = need(o.out, "--out");
      const bytes = encodeMap(g.map);
      const rt = encodeMap(decodeMap(bytes));
      const roundTrip = rt.length === bytes.length && rt.every((b, i) => b === bytes[i]);
      const check = checkClosedArea(g.map, g.temple, loadDatapackCatalog(datapack), { excused: g.excused, targets: g.targets });
      write(out, bytes);
      write(join(dirname(out), cfg.spawnFile ?? "lobby-spawn.xml"), spawnXml(g.npcs));
      write(join(dirname(out), cfg.houseFile ?? "lobby-house.xml"), houseXml());
      if (o.preview) write(o.preview, renderLayoutPreview(cfg.grid, cfg.legend));
      const towns = g.map.nodes.flatMap((n) => (n.kind === "towns" ? n.towns : []));
      const rep = {
        name: cfg.name,
        origin: cfg.origin,
        size: g.size,
        tiles: g.tiles,
        bytes: bytes.length,
        roundTrip,
        header: { version: g.map.version, itemsMajor: g.map.itemsMajor, itemsMinor: g.map.itemsMinor, attrs: g.map.attrs },
        towns,
        temple: g.temple,
        npcs: g.npcs,
        labelled: g.labelled,
        itemsUsed: Object.fromEntries(Object.entries(g.itemsUsed).map(([id, n]) => [id, { count: n, name: loadDatapackCatalog(datapack).name(Number(id)) }])),
        check,
      };
      if (o.report) write(o.report, json(rep));
      process.stdout.write(json({ ...rep, labelled: undefined, check: { ...check, unreachable: check.unreachable.slice(0, 10), openEdges: check.openEdges.slice(0, 10), nonPz: check.nonPz.slice(0, 10) } }));
      return roundTrip && check.ok ? 0 : 1;
    }
    case "extract": {
      const boxes = parseBoxes(needBoxes(o.box));
      const r = extractStream(readFileSync(need(pos[0], "<map>")), boxes);
      write(need(o.out, "--out"), encodeMap(r.map));
      const rep = { origin: r.origin, size: r.size, tiles: r.tiles, strippedHouseTiles: r.strippedHouseTiles };
      if (o.report) write(o.report, json(rep));
      process.stdout.write(json(rep));
      return 0;
    }
    case "annotate": {
      const cfg = loadRegionConfig(need(o.config, "--config"));
      const map = decodeMap(readFileSync(need(pos[0], "<template>")));
      const r = annotate(map, cfg);
      write(need(o.out, "--out"), encodeMap(map));
      if (o.report) write(o.report, json(r));
      process.stdout.write(json(r));
      return r.missingObjectives.length ? 1 : 0;
    }
    case "verify": {
      const cfg = loadRegionConfig(need(o.config, "--config"));
      const map = decodeMap(readFileSync(need(pos[0], "<template>")));
      const r = verify(map, cfg, loadDatapackCatalog(datapack));
      process.stdout.write(json(r));
      return r.ok ? 0 : 1;
    }
    case "spawns": {
      const cfg = loadRegionConfig(need(o.config, "--config"));
      const sp = parseSpawnXml(readFileSync(need(pos[0], "<spawn.xml>"), "latin1"));
      const r = spawnsForTemplate(sp, templateBoxes(cfg), cfg.origin);
      write(need(o.out, "--out"), json(r));
      process.stdout.write(json(r.byName));
      return 0;
    }
    case "filter-spawns": {
      const r = filterSpawnXml(readFileSync(need(pos[0], "<spawn.xml>"), "latin1"), need(o.monsters, "--monsters"), { keepNpcs: !!o["keep-npcs"] });
      write(need(o.out, "--out"), r.xml);
      process.stdout.write(json({ ...r, xml: undefined }));
      return 0;
    }
    case "build": {
      const cfg = loadRegionConfig(need(o.config, "--config"));
      const r = buildTemplate(readFileSync(need(pos[0], "<map>")), cfg, {
        spawnXml: readFileSync(need(o.spawn, "--spawn"), "latin1"),
        catalog: loadDatapackCatalog(datapack),
      });
      const dir = need(o["out-dir"], "--out-dir");
      write(`${dir}/${cfg.id}.otbm`, r.bytes);
      write(`${dir}/${cfg.id}.json`, json(r.report));
      const { features: _f, strippedUids: _u, ...brief } = r.report;
      process.stdout.write(json({ ...brief, spawns: r.report.spawns.byName, verify: { ok: r.report.verify.ok, errors: r.report.verify.errors, routes: r.report.verify.checks.routes } }));
      if (o["suggest-exits"]) {
        const ex = r.report.verify.errors
          .filter((e) => e.kind.endsWith("-outside") && e.itemId !== undefined)
          .map((e) => ({ pos: e.sourcePos, itemId: e.itemId, reason: `${e.kind}: ${e.detail.replace(/ \d+,\d+,\d+, outside the template$/, " outside the template")}` }));
        process.stderr.write(JSON.stringify(ex, null, 2) + "\n");
      }
      if (o.check && !r.report.view.ok) {
        process.stderr.write(`view check: ${r.report.view.cuts} cut tiles seen from ${r.report.view.viewers} reachable tiles; grow the boxes to ${JSON.stringify(r.report.view.grow)}\n`);
        return 1;
      }
      return r.report.verify.ok ? 0 : 1;
    }
    case "check": {
      const buf = readFileSync(need(pos[0], "<map>"));
      const configs = pos.slice(1);
      if (!configs.length) throw new Error(`missing <region.json>\n\n${USAGE}`);
      const catalog = loadDatapackCatalog(datapack);
      const spawn = o.spawn ? readFileSync(o.spawn, "latin1") : "<spawns></spawns>";
      const rows = configs.map((path) => auditRegion(buf, loadRegionConfig(path), { spawnXml: spawn, catalog }));
      if (o.json) process.stdout.write(json(rows));
      else process.stdout.write(rows.map(formatAudit).join("\n") + `\ncheck: ${rows.filter((x) => x.ok).length} passed, ${rows.filter((x) => !x.ok).length} failed\n`);
      return rows.every((x) => x.ok) ? 0 : 1;
    }
    default:
      process.stdout.write(USAGE);
      return cmd ? 2 : 0;
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e: unknown) => {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(2);
  },
);
