import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ATLAS_END,
  ATLAS_START,
  activeRows,
  formatYear,
  frameContext,
  frameYearsOf,
  gapRanges,
  historicalYear,
  resolveFrame,
  shardsForYear,
  stepYear,
  validateAtlasIndex,
  validateGeometryShape,
} from '../src/atlas.mjs';
import { createAtlasLoader } from '../src/atlas-loader.mjs';
import {
  buildAtlas,
  cleanGeometry,
  isDrawable,
  polityColor,
  shardFor,
} from '../scripts/build-atlas.mjs';

test('years have no year zero and BCE is negative', () => {
  assert.equal(historicalYear(0), 1);
  assert.equal(historicalYear(0.4), 1);
  assert.equal(historicalYear(-0.4), -1); // between 1 BCE and 1 CE rounds down into 1 BCE
  assert.equal(formatYear(-500), '500 BCE');
  assert.equal(formatYear(1), '1 CE');
  assert.equal(stepYear(-1, 1), 1);
  assert.equal(stepYear(1, -1), -1);
  assert.equal(stepYear(-3, 10), 8);
  assert.equal(stepYear(ATLAS_START, -5), ATLAS_START);
  assert.equal(stepYear(ATLAS_END, 5), ATLAS_END);
});

test('years after the source ends reuse the labelled last frame, never an unlabelled one', () => {
  assert.deepEqual(
    { ...resolveFrame(2024), label: null },
    { frameYear: 2024, extended: false, label: null },
  );
  const extended = resolveFrame(2026);
  assert.equal(extended.frameYear, 2024);
  assert.equal(extended.extended, true);
  assert.match(extended.label, /2024/);
});

test('active rows follow inclusive intervals and paint largest first', () => {
  const rows = [
    { i: 0, f: -10, t: -1, a: 5 },
    { i: 1, f: -10, t: 1, a: 50 },
    { i: 2, f: 2, t: 9, a: 500 },
  ];
  assert.deepEqual(
    activeRows(rows, -1).map((r) => r.i),
    [1, 0],
  );
  assert.deepEqual(
    activeRows(rows, 1).map((r) => r.i),
    [1],
  );
  assert.deepEqual(activeRows(rows, 10), []);
});

test('gap ranges expose uncovered years and honour the labelled extension', () => {
  const rows = [
    { f: -3400, t: -2 },
    { f: 1, t: 2024 },
  ];
  // 1 BCE is uncovered; 2025–2026 are covered only by the labelled extension.
  assert.deepEqual(gapRanges(rows), [[-1, -1]]);
  assert.deepEqual(gapRanges(rows, -3410, 2026), [
    [-3410, -3401],
    [-1, -1],
  ]);
  assert.deepEqual(gapRanges([{ f: 5, t: 6 }], 1, 8), [
    [1, 4],
    [7, 8],
  ]);
});

test('shards are selected by the frame year', () => {
  const shards = [
    { file: 'a', minFrom: -3400, maxTo: -1 },
    { file: 'b', minFrom: 1, maxTo: 2024 },
  ];
  assert.deepEqual(
    shardsForYear(shards, -5).map((s) => s.file),
    ['a'],
  );
  assert.deepEqual(
    shardsForYear(shards, 2026).map((s) => s.file),
    ['b'],
  );
});

test('only polity rows without components are drawn', () => {
  assert.equal(isDrawable({ Type: 'POLITY', Components: '' }), true);
  assert.equal(isDrawable({ Type: 'POLITY', Components: 'A;B' }), false); // umbrella aggregate
  assert.equal(isDrawable({ Type: 'RELATION', Components: 'A;B' }), false); // alliance
});

test('polities of one empire share a hue and colours are stable', () => {
  const hue = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    if (!d) return 0;
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return Math.round(((h * 60 + 360) % 360) / 10);
  };
  const a = polityColor('Kingdom of Spain', '(Spanish Empire)');
  const b = polityColor('Spanish Empire', '(Spanish Empire)');
  assert.match(a, /^#[0-9a-f]{6}$/);
  assert.equal(polityColor('Kingdom of Spain', '(Spanish Empire)'), a);
  assert.ok(Math.abs(hue(a) - hue(b)) <= 1);
});

test('shard buckets start at the row start year', () => {
  assert.equal(shardFor(-3400), 0);
  assert.equal(shardFor(-1), 3);
  assert.equal(shardFor(1990), 18);
  assert.equal(shardFor(2024), 18);
});

test('simplification keeps closed rings and drops degenerate slivers', () => {
  const ring = Array.from({ length: 200 }, (_, i) => [
    Math.cos((i / 200) * 2 * Math.PI) * 5,
    Math.sin((i / 200) * 2 * Math.PI) * 5,
  ]);
  ring.push(ring[0]);
  const [[outer]] = cleanGeometry({ type: 'Polygon', coordinates: [ring] });
  assert.ok(outer.length < ring.length);
  assert.deepEqual(outer[0], outer.at(-1));
  assert.deepEqual(
    cleanGeometry({
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [0.001, 0],
          [0, 0],
        ],
      ],
    }),
    [],
  );
});

const square = (x, y, size = 2) => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
  [x, y],
];
const feature = (properties, coordinates) => ({
  type: 'Feature',
  properties: { Area: 10, Components: '', MemberOf: '', Wikidata: '', SeshatID: '', ...properties },
  geometry: { type: 'Polygon', coordinates: [coordinates] },
});

test('build omits umbrellas and relations, keeps every other row, and indexes shards', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'atlas-'));
  const input = path.join(dir, 'in.geojson');
  await writeFile(
    input,
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        feature({ Name: 'Empire', Type: 'POLITY', FromYear: -5, ToYear: 10 }, square(0, 0)),
        feature(
          { Name: '(Union)', Type: 'POLITY', FromYear: -5, ToYear: 10, Components: 'Empire' },
          square(0, 0),
        ),
        feature(
          { Name: '(Pact)', Type: 'RELATION', FromYear: 1, ToYear: 2, Components: 'A;B' },
          square(1, 1),
        ),
        feature(
          { Name: 'Colony', Type: 'POLITY', FromYear: 20, ToYear: 30, MemberOf: '(Union)' },
          square(5, 5),
        ),
      ],
    }),
  );
  const index = await buildAtlas({ input, outDir: dir });
  validateAtlasIndex(index);
  assert.deepEqual(index.stats, {
    input: 4,
    skippedUmbrella: 1,
    skippedRelation: 1,
    drawn: 2,
    shardBytes: index.stats.shardBytes,
  });
  assert.deepEqual(
    index.rows.map((r) => r.n),
    ['Empire', 'Colony'],
  );
  assert.equal(index.rows[1].m, 'Union');
  assert.equal(index.source.license, 'CC BY 4.0');
  assert.equal(index.source.inputSha256.length, 64);
  for (const shard of index.shards) {
    const body = JSON.parse(await readFile(path.join(dir, shard.file), 'utf8'));
    for (const row of body.rows) validateGeometryShape(row);
  }
});

test('loader rejects tampered shards and caches verified ones', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'atlas-'));
  const input = path.join(dir, 'in.geojson');
  await writeFile(
    input,
    JSON.stringify({
      type: 'FeatureCollection',
      features: [feature({ Name: 'Empire', Type: 'POLITY', FromYear: 1, ToYear: 9 }, square(0, 0))],
    }),
  );
  await buildAtlas({ input, outDir: dir });
  let tamper = false;
  let requests = 0;
  const fetcher = async (url) => {
    requests++;
    const file = path.join(dir, url.replace(/^data\//, ''));
    let body = await readFile(file, 'utf8');
    if (tamper && url.includes('shard')) body = body.replace('[0,0]', '[1,1]');
    return { ok: true, status: 200, text: async () => body };
  };
  const loader = createAtlasLoader({ fetcher });
  const index = await loader.boot();
  const files = index.shards.map((s) => s.file);
  const first = await loader.loadShards(files);
  assert.equal(first.size, 1);
  const before = requests;
  await loader.loadShards(files);
  assert.equal(requests, before, 'verified shard is served from cache');
  const fresh = createAtlasLoader({ fetcher });
  await fresh.boot();
  tamper = true;
  await assert.rejects(fresh.loadShards(files), /digest mismatch/);
});

test('geometry validation rejects open, short and out-of-range rings', () => {
  assert.throws(
    () => validateGeometryShape({ i: 0, g: [[square(0, 0).slice(0, 4)]] }),
    /open ring/,
  );
  assert.throws(
    () =>
      validateGeometryShape({
        i: 0,
        g: [
          [
            [
              [0, 0],
              [1, 1],
              [0, 0],
            ],
          ],
        ],
      }),
    /short ring/,
  );
  assert.throws(() => validateGeometryShape({ i: 0, g: [[square(500, 0)]] }), /out of range/);
});

test('the published atlas covers every year 3400 BCE–2026 CE with a source frame', async () => {
  const index = JSON.parse(
    await readFile(new URL('../public/data/atlas-index.json', import.meta.url)),
  );
  validateAtlasIndex(index);
  const gaps = gapRanges(index.rows, ATLAS_START, ATLAS_END);
  assert.deepEqual(gaps, [], `years without a source polygon: ${JSON.stringify(gaps)}`);
  for (const year of [-3400, -1, 1, 1776, 2024, 2025, 2026])
    assert.ok(activeRows(index.rows, year).length > 0, `no polity drawn for ${year}`);
});

test('published frames pass the repository ownership checks', async () => {
  const index = JSON.parse(
    await readFile(new URL('../public/data/atlas-index.json', import.meta.url)),
  );
  const geometry = new Map();
  for (const shard of index.shards) {
    const body = JSON.parse(
      await readFile(new URL(`../public/data/${shard.file}`, import.meta.url)),
    );
    for (const row of body.rows) geometry.set(row.i, row.g);
  }
  const ring = (x, y, r) => {
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i];
      const [xj, yj] = r[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const owners = (lon, lat, year) =>
    activeRows(index.rows, year)
      .filter((row) =>
        geometry
          .get(row.i)
          .some((p) => ring(lon, lat, p[0]) && !p.slice(1).some((h) => ring(lon, lat, h))),
      )
      .map((row) => row.n);
  const jacksonville = [-81.66, 30.33];
  const stJohns = [-52.71, 47.56];
  const honolulu = [-157.85, 21.31];
  assert.ok(!owners(...jacksonville, 1815).includes('United States of America'));
  assert.ok(owners(...jacksonville, 1822).includes('United States of America'));
  assert.ok(!owners(...stJohns, 1938).includes('Canada'));
  assert.ok(owners(...stJohns, 1960).includes('Canada'));
  assert.ok(!owners(...honolulu, 1880).includes('United States of America'));
  assert.ok(owners(...honolulu, 1938).includes('United States of America'));
});

test('frame context separates drawn frame years from carried years', () => {
  const frames = [-3400, -3200, 1, 1776, 1778, 2024];
  assert.deepEqual(frameContext(frames, 1776), {
    frame: 1776,
    next: 1778,
    carriedTo: 1777,
    isFrame: true,
  });
  assert.deepEqual(frameContext(frames, 1777), {
    frame: 1776,
    next: 1778,
    carriedTo: 1777,
    isFrame: false,
  });
  assert.deepEqual(frameContext(frames, -2), {
    frame: -3200,
    next: 1,
    carriedTo: -1,
    isFrame: false,
  });
  assert.deepEqual(frameContext(frames, 2026), {
    frame: 2024,
    next: null,
    carriedTo: null,
    isFrame: true,
  });
  assert.equal(frameYearsOf([{ f: 5 }, { f: 2 }, { f: 5 }]).join(), '2,5');
});
