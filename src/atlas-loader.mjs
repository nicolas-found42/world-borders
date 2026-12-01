import { validateAtlasIndex, validateGeometryShape } from './atlas.mjs';

const checkAbort = (signal) => {
  if (signal?.aborted) throw new DOMException('Obsolete asset request', 'AbortError');
};

async function sha256Hex(text) {
  if (!globalThis.crypto?.subtle) throw new Error('Integrity checks require HTTPS or localhost.');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((n) => n.toString(16).padStart(2, '0')).join('');
}

/** Lazy, abort-aware, integrity-checked loader for the era shards of the world atlas. */
export function createAtlasLoader({ fetcher = globalThis.fetch, urlFor = (path) => path } = {}) {
  const shardCache = new Map();
  let index = null;
  async function text(path, signal) {
    checkAbort(signal);
    const response = await fetcher(urlFor(path), { signal });
    if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
    const body = await response.text();
    checkAbort(signal);
    return body;
  }
  return {
    async boot(signal) {
      index = validateAtlasIndex(JSON.parse(await text('data/atlas-index.json', signal)));
      return index;
    },
    /** Geometry for the rows of the requested shards, keyed by row index. */
    async loadShards(files, signal) {
      if (!index) throw new Error('Atlas index is not loaded');
      const geometries = new Map();
      await Promise.all(
        files.map(async (file) => {
          let entry = shardCache.get(file);
          if (!entry) {
            const meta = index.shards.find((s) => s.file === file);
            if (!meta) throw new Error(`Invalid atlas data: unknown shard ${file}`);
            const body = await text(`data/${file}`, signal);
            if ((await sha256Hex(body)) !== meta.sha256)
              throw new Error(`Invalid atlas data: digest mismatch for ${file}`);
            const parsed = JSON.parse(body);
            for (const row of parsed.rows) validateGeometryShape(row);
            entry = new Map(parsed.rows.map((row) => [row.i, row.g]));
            shardCache.set(file, entry);
          }
          for (const [i, g] of entry) geometries.set(i, g);
        }),
      );
      checkAbort(signal);
      return geometries;
    },
  };
}
