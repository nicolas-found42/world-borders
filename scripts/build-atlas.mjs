// Builds the deep-history atlas assets from Seshat Cliopatria (CC BY 4.0).
//
//   curl -L -o .data-cache/cliopatria.geojson.zip \
//     https://github.com/Seshat-Global-History-Databank/cliopatria/raw/main/cliopatria.geojson.zip
//   unzip -o .data-cache/cliopatria.geojson.zip -d .data-cache
//   npm run atlas:build -- --input .data-cache/cliopatria.geojson
//
// Conflict policy (documented in DATA_SOURCES.md):
//  * RELATION rows (alliances, nominal subjection) and umbrella aggregates (rows with
//    Components, named in parentheses) are NOT drawn: their territory is already drawn by
//    their member polities, and drawing both would double-paint one area.
//  * Overlaps between remaining polities are painted largest-first so the more specific
//    polity sits on top; the broader claim stays visible around it.
//  * Geometry is only simplified (Douglas–Peucker) and rounded, never invented.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

const SHARD_EDGES = [
  -3400, -2000, -1000, -500, 0, 300, 600, 900, 1100, 1300, 1500, 1650, 1750, 1800, 1850, 1900, 1930,
  1960, 1990, 2025,
];
const DECIMALS = 2;
const round = (n) => Math.round(n * 10 ** DECIMALS) / 10 ** DECIMALS;

function simplifyRing(ring, tolerance) {
  const keep = new Set([0, ring.length - 1]);
  const stack = [[0, ring.length - 1]];
  const limit = tolerance * tolerance;
  while (stack.length) {
    const [first, last] = stack.pop();
    const a = ring[first];
    const b = ring[last];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = dx * dx + dy * dy;
    let farthest = -1;
    let maximum = limit;
    for (let i = first + 1; i < last; i++) {
      const p = ring[i];
      const t = length
        ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length))
        : 0;
      const distance = (p[0] - a[0] - t * dx) ** 2 + (p[1] - a[1] - t * dy) ** 2;
      if (distance > maximum) {
        farthest = i;
        maximum = distance;
      }
    }
    if (farthest !== -1) {
      keep.add(farthest);
      stack.push([first, farthest], [farthest, last]);
    }
  }
  return ring.filter((_, i) => keep.has(i));
}

const extent = (ring) => {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return Math.max(maxX - minX, maxY - minY);
};

function cleanRing(ring) {
  // Tolerance scales with the ring so small polities stay recognisable.
  const tolerance = Math.min(0.12, Math.max(0.015, extent(ring) * 0.006));
  const rounded = [];
  for (const [x, y] of simplifyRing(ring, tolerance)) {
    const p = [round(x), round(y)];
    const last = rounded[rounded.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) rounded.push(p);
  }
  if (
    rounded.length &&
    (rounded[0][0] !== rounded.at(-1)[0] || rounded[0][1] !== rounded.at(-1)[1])
  )
    rounded.push(rounded[0]);
  return rounded.length >= 4 ? rounded : null;
}

export function cleanGeometry(geometry) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const out = [];
  for (const polygon of polygons) {
    const outer = cleanRing(polygon[0]);
    if (!outer) continue;
    const holes = polygon.slice(1).map(cleanRing).filter(Boolean);
    out.push([outer, ...holes]);
  }
  return out;
}

function hash(text) {
  return createHash('sha256').update(text).digest().readUInt32BE(0);
}
function hslToHex(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
/** Polities of one umbrella (e.g. Spanish Empire / Kingdom of Spain) share a hue. */
export function polityColor(name, memberOf) {
  const family = (memberOf || name).replace(/^\(|\)$/g, '');
  const h = hash(family) % 360;
  const l = 0.42 + (hash(name) % 17) / 100;
  return hslToHex(h, 0.52, l);
}

export function isDrawable(properties) {
  return properties.Type === 'POLITY' && !properties.Components;
}

export function shardFor(fromYear) {
  let index = 0;
  for (let i = 0; i < SHARD_EDGES.length; i++) if (fromYear >= SHARD_EDGES[i]) index = i;
  return index;
}

export async function buildAtlas({ input, outDir }) {
  const raw = await readFile(input);
  const inputSha256 = createHash('sha256').update(raw).digest('hex');
  const source = JSON.parse(raw.toString('utf8'));
  const shards = SHARD_EDGES.map((edge, i) => ({
    file: `atlas/shard-${String(i).padStart(2, '0')}.json`,
    minFrom: Infinity,
    maxTo: -Infinity,
    rows: [],
  }));
  const rows = [];
  const stats = { input: source.features.length, skippedUmbrella: 0, skippedRelation: 0 };
  for (const feature of source.features) {
    const p = feature.properties;
    if (!isDrawable(p)) {
      if (p.Type === 'RELATION') stats.skippedRelation++;
      else stats.skippedUmbrella++;
      continue;
    }
    if (!feature.geometry) continue;
    const coordinates = cleanGeometry(feature.geometry);
    if (!coordinates.length) continue;
    const i = rows.length;
    const shard = shards[shardFor(p.FromYear)];
    shard.minFrom = Math.min(shard.minFrom, p.FromYear);
    shard.maxTo = Math.max(shard.maxTo, p.ToYear);
    const memberOf = (p.MemberOf || '').replace(/^\(|\)$/g, '');
    rows.push({
      i,
      n: p.Name,
      f: p.FromYear,
      t: p.ToYear,
      a: Math.round(p.Area || 0),
      c: polityColor(p.Name, p.MemberOf),
      ...(memberOf ? { m: memberOf } : {}),
      ...(p.Wikidata ? { w: p.Wikidata } : {}),
      ...(p.SeshatID ? { q: p.SeshatID } : {}),
      s: shard.file,
    });
    shard.rows.push({ i, g: coordinates });
  }
  await rm(path.join(outDir, 'atlas'), { recursive: true, force: true });
  await mkdir(path.join(outDir, 'atlas'), { recursive: true });
  const usedShards = [];
  let bytes = 0;
  for (const shard of shards) {
    if (!shard.rows.length) continue;
    const body = JSON.stringify({ rows: shard.rows });
    bytes += body.length;
    await writeFile(path.join(outDir, shard.file), body);
    usedShards.push({
      file: shard.file,
      minFrom: shard.minFrom,
      maxTo: shard.maxTo,
      rows: shard.rows.length,
      sha256: createHash('sha256').update(body).digest('hex'),
    });
  }
  const index = {
    schemaVersion: 1,
    source: {
      id: 'cliopatria',
      name: 'Cliopatria: a geospatial database of world-wide political entities from 3400BCE to 2024CE',
      author: 'Seshat Global History Databank (Bennett et al., Scientific Data 2025)',
      license: 'CC BY 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      url: 'https://github.com/Seshat-Global-History-Databank/cliopatria',
      paper: 'https://doi.org/10.1038/s41597-025-04516-9',
      inputSha256,
      changes: `Simplified with Douglas–Peucker (tolerance 0.015–0.12° by ring size), coordinates rounded to ${DECIMALS} decimals, umbrella aggregates and relation rows omitted, polities regrouped into per-era shards.`,
    },
    range: [-3400, 2026],
    extensions: [
      {
        from: 2025,
        to: 2026,
        frameYear: 2024,
        label: 'Latest source frame (2024) shown; the source dataset ends in 2024.',
      },
    ],
    stats: { ...stats, drawn: rows.length, shardBytes: bytes },
    shards: usedShards,
    rows,
  };
  await writeFile(path.join(outDir, 'atlas-index.json'), JSON.stringify(index));
  return index;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: {
      input: { type: 'string', default: '.data-cache/cliopatria.geojson' },
      out: { type: 'string', default: 'public/data' },
    },
  });
  const index = await buildAtlas({ input: values.input, outDir: values.out });
  console.log(JSON.stringify({ ...index.stats, shards: index.shards.length }, null, 2));
}
