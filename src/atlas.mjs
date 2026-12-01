// Deep-history atlas: pure helpers shared by the build script, the viewer and tests.
// Source frames come from Seshat Cliopatria (CC BY 4.0). Years are astronomical-free:
// negative numbers are BCE, there is no year 0 (1 BCE is followed by 1 CE).

export const ATLAS_START = -3400;
export const ATLAS_END = 2026;

/** Years with no source frame that deliberately reuse an earlier frame, labelled in the UI. */
export const ATLAS_EXTENSIONS = [
  {
    from: 2025,
    to: 2026,
    frameYear: 2024,
    label: 'Latest source frame (2024) shown; the source dataset ends in 2024.',
  },
];

/** Map any numeric timeline value onto a historical year (no year 0). */
export function historicalYear(value) {
  const year = Math.floor(value);
  return year === 0 ? 1 : year;
}

export function clampAtlasYear(value) {
  return Math.max(ATLAS_START, Math.min(ATLAS_END, value));
}

/** Move by whole historical years, skipping the non-existent year 0. */
export function stepYear(year, delta) {
  let next = historicalYear(year) + delta;
  if (year < 0 && next >= 0 && delta > 0) next += 1;
  if (year > 0 && next <= 0 && delta < 0) next -= 1;
  return Math.max(ATLAS_START, Math.min(ATLAS_END, next === 0 ? (delta > 0 ? 1 : -1) : next));
}

export function formatYear(year) {
  const y = historicalYear(year);
  return y < 0 ? `${-y} BCE` : `${y} CE`;
}

/** Frame year used for lookups, plus the label when it differs from the requested year. */
export function resolveFrame(year, extensions = ATLAS_EXTENSIONS) {
  const requested = historicalYear(year);
  const extension = extensions.find((e) => requested >= e.from && requested <= e.to);
  return extension
    ? { frameYear: extension.frameYear, extended: true, label: extension.label }
    : { frameYear: requested, extended: false, label: null };
}

/**
 * Rows whose inclusive interval contains the frame year, drawn largest-first so that the
 * more specific (smaller) polity paints on top of a broader claim it overlaps.
 */
export function activeRows(rows, year) {
  const { frameYear } = resolveFrame(year);
  return rows.filter((r) => r.f <= frameYear && frameYear <= r.t).sort((a, b) => b.a - a.a);
}

/** Sorted distinct start years of all rows: the years the source actually drew a map for. */
export function frameYearsOf(rows) {
  return [...new Set(rows.map((r) => r.f))].sort((a, b) => a - b);
}

/**
 * Whether a year is a drawn source frame or sits between frames. The source stretches each
 * frame forward to the year before the next one, so most years are carried, not drawn.
 */
export function frameContext(frameYears, year) {
  const { frameYear } = resolveFrame(year);
  let frame = null;
  let next = null;
  for (const f of frameYears) {
    if (f <= frameYear) frame = f;
    else {
      next = f;
      break;
    }
  }
  const carriedTo = next === null ? null : next === 1 ? -1 : next - 1;
  return { frame, next, carriedTo, isFrame: frame === frameYear };
}

/** Shards that can contain a row active in the frame year. */
export function shardsForYear(shards, year) {
  const { frameYear } = resolveFrame(year);
  return shards.filter((s) => s.minFrom <= frameYear && frameYear <= s.maxTo);
}

/** Years (inclusive, no year 0) that no row covers, as [from, to] ranges. */
export function gapRanges(rows, start = ATLAS_START, end = ATLAS_END) {
  const covered = new Uint8Array(end - start + 1);
  for (const r of rows) {
    for (let y = Math.max(r.f, start); y <= Math.min(r.t, end); y++) covered[y - start] = 1;
  }
  for (const e of ATLAS_EXTENSIONS) {
    for (let y = e.from; y <= e.to; y++) if (y >= start && y <= end) covered[y - start] = 1;
  }
  const gaps = [];
  let open = null;
  for (let y = start; y <= end; y++) {
    if (y === 0) continue;
    if (!covered[y - start]) open ??= y;
    else if (open !== null) {
      gaps.push([open, y === 1 && open < 0 ? -1 : y - 1]);
      open = null;
    }
  }
  if (open !== null) gaps.push([open, end]);
  return gaps;
}

/** A shard row is `{ i, g }` where `g` is a list of polygons, each a list of closed rings. */
export function validateGeometryShape(row) {
  if (!row || !Number.isInteger(row.i) || !Array.isArray(row.g) || !row.g.length)
    throw new Error('Invalid atlas data: malformed shard row');
  for (const polygon of row.g) {
    if (!Array.isArray(polygon) || !polygon.length)
      throw new Error(`Invalid atlas data: empty polygon in row ${row.i}`);
    for (const ring of polygon) {
      if (!Array.isArray(ring) || ring.length < 4)
        throw new Error(`Invalid atlas data: short ring in row ${row.i}`);
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1])
        throw new Error(`Invalid atlas data: open ring in row ${row.i}`);
      for (const [x, y] of ring)
        if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90)
          throw new Error(`Invalid atlas data: coordinate out of range in row ${row.i}`);
    }
  }
}

export function validateAtlasIndex(index) {
  if (!index || index.schemaVersion !== 1) throw new Error('Invalid atlas index: schema version');
  if (!Array.isArray(index.rows) || !Array.isArray(index.shards))
    throw new Error('Invalid atlas index: rows and shards are required');
  const shardFiles = new Set(index.shards.map((s) => s.file));
  for (const r of index.rows) {
    if (!Number.isInteger(r.f) || !Number.isInteger(r.t) || r.f > r.t)
      throw new Error(`Invalid atlas index: bad interval for row ${r.i}`);
    if (!shardFiles.has(r.s)) throw new Error(`Invalid atlas index: unknown shard for row ${r.i}`);
    if (!/^#[0-9a-f]{6}$/.test(r.c)) throw new Error(`Invalid atlas index: bad colour on ${r.i}`);
  }
  return index;
}
