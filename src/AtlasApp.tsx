import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Globe2,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Crosshair,
  Layers3,
  ArrowUpRight,
  X,
  MoveUpRight,
  ChevronDown,
  Info,
  LoaderCircle,
} from 'lucide-react';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import GlobeView from './GlobeView';
import type { Territory } from './types';
import { assetUrl } from './urls';
import { createAtlasLoader } from './atlas-loader.mjs';
import {
  ATLAS_START,
  ATLAS_END,
  activeRows,
  clampAtlasYear,
  formatYear,
  frameContext,
  frameYearsOf,
  historicalYear,
  resolveFrame,
  shardsForYear,
  stepYear,
} from './atlas.mjs';

interface AtlasRow {
  i: number;
  n: string;
  f: number;
  t: number;
  a: number;
  c: string;
  m?: string;
  w?: string;
  q?: string;
  s: string;
}
interface AtlasIndex {
  source: {
    name: string;
    author: string;
    license: string;
    licenseUrl: string;
    url: string;
    paper: string;
    inputSha256: string;
    changes: string;
  };
  stats: { drawn: number; skippedUmbrella: number; skippedRelation: number };
  shards: { file: string; minFrom: number; maxTo: number; rows: number; sha256: string }[];
  rows: AtlasRow[];
}
type Coordinates = number[][][][];

const SPEEDS = [10, 25, 100, 400];
const LABEL_YEARS = [-3400, -2000, -1000, -500, 1, 500, 1000, 1500, 2026];
// Eurasia/Mediterranean is where most of the dataset's early polities sit.
const HOME = { lat: 30, lng: 40, altitude: 2.0 };
const EMPTY: Territory[] = [];

/** `?year=-500` deep-links to a year (negative = BCE); anything invalid opens at 1 CE. */
function initialYear(): number {
  const raw = new URLSearchParams(window.location.search).get('year');
  const value = raw === null || raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(value) ? historicalYear(clampAtlasYear(value)) : 1;
}

const span = (row: AtlasRow) =>
  row.f === row.t ? formatYear(row.f) : `${formatYear(row.f)} – ${formatYear(row.t)}`;

export default function AtlasApp() {
  const loader = useRef(createAtlasLoader({ urlFor: assetUrl }));
  const [index, setIndex] = useState<AtlasIndex | null>(null);
  const [land, setLand] = useState<Feature<Polygon | MultiPolygon>[]>([]);
  const [year, setYear] = useState(initialYear);
  const [yearDraft, setYearDraft] = useState(() => String(initialYear()));
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(100);
  const [borders, setBorders] = useState(true);
  const [panel, setPanel] = useState<'sources' | 'layers' | 'help' | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [resetToken, setResetToken] = useState(0);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [territories, setTerritories] = useState<Territory[]>(EMPTY);
  const [loadedKey, setLoadedKey] = useState('');
  const [bootAttempt, setBootAttempt] = useState(0);
  const yearRef = useRef(year);
  const timeline = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const yearInteger = historicalYear(year);
  const frame = useMemo(() => resolveFrame(yearInteger), [yearInteger]);
  const rows = useMemo<AtlasRow[]>(
    () => (index ? (activeRows(index.rows, yearInteger) as AtlasRow[]) : []),
    [index, yearInteger],
  );
  const frameYears = useMemo<number[]>(() => (index ? frameYearsOf(index.rows) : []), [index]);
  const context = useMemo(() => frameContext(frameYears, yearInteger), [frameYears, yearInteger]);
  const selectionKey = rows.map((r) => r.i).join(',');
  const visible = loadedKey === selectionKey ? territories : EMPTY;
  const progress = ((year - ATLAS_START) / (ATLAS_END - ATLAS_START)) * 100;
  const legend = useMemo(
    () =>
      [...rows]
        .sort((a, b) => b.a - a.a)
        .slice(0, 12)
        .map((r) => ({ id: `c${r.i}`, name: r.n, color: r.c })),
    [rows],
  );

  useEffect(() => setYearDraft(String(yearInteger)), [yearInteger]);
  useEffect(() => {
    yearRef.current = year;
  }, [year]);
  const boot = useCallback(() => setBootAttempt((n) => n + 1), []);
  useEffect(() => {
    const abort = new AbortController();
    setError(null);
    setLoading(true);
    Promise.all([
      loader.current.boot(abort.signal),
      fetch(assetUrl('data/land.geojson'), { signal: abort.signal }).then((r) => {
        if (!r.ok) throw new Error(`Could not load land context (${r.status})`);
        return r.json();
      }),
    ])
      .then(([i, l]) => {
        if (abort.signal.aborted) return;
        setIndex(i as AtlasIndex);
        setLand(l.features);
      })
      .catch((e) => {
        if (abort.signal.aborted) return;
        setError(e.message);
        setLoading(false);
        setPlaying(false);
      });
    return () => abort.abort();
  }, [bootAttempt]);
  useEffect(() => {
    if (!index) return;
    const abort = new AbortController();
    setHover(null);
    setFocus(null);
    setError(null);
    if (!rows.length) {
      setTerritories(EMPTY);
      setLoadedKey(selectionKey);
      setLoading(false);
      return () => abort.abort();
    }
    setLoading(true);
    const files = shardsForYear(index.shards, yearInteger).map((s: { file: string }) => s.file);
    loader.current
      .loadShards(files, abort.signal)
      .then((geometries: Map<number, Coordinates>) => {
        if (abort.signal.aborted) return;
        const built: Territory[] = [];
        for (const row of rows) {
          const g = geometries.get(row.i);
          if (!g) continue;
          built.push({
            type: 'Feature',
            geometry: { type: 'MultiPolygon', coordinates: g },
            properties: {
              id: `c${row.i}`,
              name:
                row.m && row.m !== row.n
                  ? `${row.n} · ${row.m} · ${span(row)}`
                  : `${row.n} · ${span(row)}`,
              color: row.c,
              sourceId: 'cliopatria',
              precision: `Source frame covering ${span(row)}`,
              representation: 'source-political',
              review: 'source-snapshot',
              upstreamNames: row.m ? [row.m] : [],
            },
          });
        }
        setTerritories(built);
        setLoadedKey(selectionKey);
        setLoading(false);
      })
      .catch((e) => {
        if (abort.signal.aborted) return;
        setError(e.message);
        setLoading(false);
        setPlaying(false);
      });
    return () => abort.abort();
  }, [index, rows, selectionKey, yearInteger]);
  useEffect(() => {
    if (!playing || loading || !ready) return;
    let animation: number;
    let previous = 0;
    const tick = (time: number) => {
      if (previous) {
        const delta = Math.min((time - previous) / 1000, 0.1);
        const next = clampAtlasYear(yearRef.current + delta * speed);
        yearRef.current = next;
        setYear(next);
        if (next >= ATLAS_END) {
          setPlaying(false);
          return;
        }
      }
      previous = time;
      animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animation);
  }, [playing, speed, loading, ready]);
  const seek = useCallback((value: number) => {
    const next = clampAtlasYear(value);
    setPlaying(false);
    yearRef.current = next;
    setYear(next);
  }, []);
  const stepYears = useCallback((delta: number) => seek(stepYear(yearRef.current, delta)), [seek]);
  const togglePlayback = useCallback(() => {
    if (error || !ready || loading) return;
    if (yearRef.current >= ATLAS_END) {
      yearRef.current = ATLAS_START;
      setYear(ATLAS_START);
    }
    setPlaying((p) => !p);
  }, [error, ready, loading]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest('input, select, textarea, button, dialog')
      )
        return;
      if (event.code === 'Space') {
        event.preventDefault();
        togglePlayback();
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        const size = event.shiftKey ? 10 : 1;
        stepYears((event.key === 'ArrowLeft' ? -1 : 1) * size);
      }
      if (event.key === '[') stepYears(-100);
      if (event.key === ']') stepYears(100);
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [stepYears, togglePlayback]);
  useEffect(() => {
    const element = timeline.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const amount = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      const factor = event.deltaMode === 1 ? 10 : event.deltaMode === 2 ? 100 : 1;
      seek(yearRef.current + amount * factor * (event.shiftKey ? 1 : 4));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [seek]);
  useEffect(() => {
    if (panel) {
      if (!dialog.current?.open) dialog.current?.showModal();
    } else if (dialog.current?.open) dialog.current.close();
  }, [panel]);
  const onReady = useCallback(() => setReady(true), []);
  const covered = rows.length > 0;
  const status = error
    ? 'Borders unavailable — load error'
    : loading
      ? 'Loading borders'
      : frame.extended
        ? frame.label
        : covered
          ? context.isFrame
            ? `${rows.length} polities · source frame year`
            : context.frame !== null
              ? `${rows.length} polities · frame of ${formatYear(context.frame)}, carried by the source${context.carriedTo === null ? '' : ` to ${formatYear(context.carriedTo)}`}`
              : `${rows.length} polities`
          : 'No source frame for this year';
  return (
    <main
      className="app"
      data-playing={playing}
      data-view="atlas"
      data-loaded-year={covered && loadedKey === selectionKey ? yearInteger : ''}
      data-loading={loading}
      data-error={error ?? ''}
      data-year={yearInteger}
      data-polities={rows.length}
      data-coverage={error ? 'error' : loading ? 'loading' : covered ? 'covered' : 'gap'}
    >
      <header className="topbar">
        <a className="brand" href={assetUrl('')} aria-label="World Borders home">
          <span className="brand-icon">
            <Globe2 size={25} strokeWidth={1.3} />
          </span>
          <span>
            WORLD <b>BORDERS</b>
          </span>
        </a>
        <div className="region-tag">
          <span className="tiny-dot" /> WORLD ATLAS{' '}
          <span className="pilot-tag">3400 BCE — 2026 CE</span>
        </div>
        <div className="topbar-actions">
          <a className="sources-button" href={`${assetUrl('')}?view=pilot`}>
            Reviewed pilot <ArrowUpRight size={14} />
          </a>
          <button className="sources-button" onClick={() => setPanel('sources')}>
            Sources & coverage <ArrowUpRight size={14} />
          </button>
        </div>
      </header>
      <section className="globe-stage" aria-label="Historical globe">
        <div className="space-glow" />
        <div className="orbit-ring ring-one" />
        <div className="orbit-ring ring-two" />
        {land.length > 0 && (
          <GlobeView
            territories={visible}
            land={land}
            resetToken={resetToken}
            focus={focus}
            borders={borders}
            onHover={setHover}
            onReady={onReady}
            home={HOME}
          />
        )}
        <aside className="date-panel">
          <div className="eyebrow">
            <span className="short-line" /> THROUGH TIME
          </div>
          <div className="year-display" aria-live={playing ? 'off' : 'polite'}>
            {Math.abs(yearInteger)}
            <span>{yearInteger < 0 ? 'BCE' : 'CE'}</span>
          </div>
          <div className="coverage-status">
            <span className={covered ? 'status-dot' : 'status-dot dim'} />
            {status}
          </div>
          <div className="date-rule" />
          {covered && !loading && !error && loadedKey === selectionKey && (
            <>
              <div className="legend-title">LARGEST POLITIES</div>
              <div className="territory-legend">
                {legend.map((item) => (
                  <button
                    key={item.id}
                    className={focus === item.id ? 'legend-item selected' : 'legend-item'}
                    onClick={() => setFocus(focus === item.id ? null : item.id)}
                    aria-pressed={focus === item.id}
                    title={`Highlight ${item.name}`}
                  >
                    <span style={{ background: item.color }} />
                    {item.name}
                  </button>
                ))}
              </div>
              <button className="precision-note" onClick={() => setPanel('sources')}>
                <Info size={12} /> Generalized reconstruction
              </button>
              <div className="claim-note">Territorial extent · not effective control</div>
            </>
          )}
        </aside>
        <div className="globe-tools">
          <button
            aria-label="Reset view"
            title="Reset view"
            onClick={() => setResetToken((n) => n + 1)}
          >
            <Crosshair size={18} />
          </button>
          <button
            aria-label="Open layer controls"
            title="Layers"
            onClick={() => setPanel('layers')}
          >
            <Layers3 size={18} />
          </button>
        </div>
        <div className="globe-caption">
          <span className="caption-cross">+</span>
          {hover ?? 'DRAG TO ORBIT'}
          <span className="caption-separator" />
          SCROLL TO ZOOM
        </div>
        {(!ready || loading) && !error && (
          <div className="loading-indicator" role="status">
            <LoaderCircle size={17} className="spin" />
            {!ready ? 'Preparing globe' : 'Loading borders'}
          </div>
        )}
        {error && (
          <div className="error-box" role="alert">
            <p>{error}</p>
            <button onClick={boot}>Retry loading</button>
          </div>
        )}
      </section>
      <footer className="timeline-panel">
        <div className="timeline-topline">
          <div className="timeline-heading">
            <span className="tiny-dot" /> THE TIMELINE{' '}
            <span className="range-caption">3400 BCE — PRESENT</span>
          </div>
          <div className="snapshot-caption">
            {rows.length} polities in {formatYear(yearInteger)}{' '}
            <button aria-label="Show coverage" onClick={() => setPanel('sources')}>
              <Info size={13} />
            </button>
          </div>
        </div>
        <div className="timeline" ref={timeline} aria-label="Scrollable historical timeline">
          <div className="timeline-track">
            <div className="timeline-progress" style={{ width: `${progress}%` }} />
            <div className="timeline-playhead" style={{ left: `${progress}%` }}>
              <span>{formatYear(yearInteger)}</span>
              <i />
            </div>
          </div>
          <input
            className="timeline-input"
            type="range"
            min={ATLAS_START}
            max={ATLAS_END}
            step="1"
            value={year}
            onChange={(e) => seek(Number(e.target.value))}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault();
                stepYears((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1));
              }
            }}
            aria-label="Timeline year"
            aria-valuetext={`${formatYear(yearInteger)}${covered ? '' : ', no source frame'}`}
          />
          <div className="timeline-labels">
            {LABEL_YEARS.map((y) => (
              <span
                key={y}
                style={{ left: `${((y - ATLAS_START) / (ATLAS_END - ATLAS_START)) * 100}%` }}
              >
                {y === ATLAS_END ? 'PRESENT' : formatYear(y)}
              </span>
            ))}
          </div>
        </div>
        <div className="playback-row">
          <div className="playback-controls">
            <button
              className="step-button"
              aria-label="Back one century"
              title="Back one century ["
              onClick={() => stepYears(-100)}
            >
              <SkipBack size={16} />
            </button>
            <button
              className="play-button"
              aria-label={playing ? 'Pause timeline' : 'Play timeline'}
              title="Play or pause (Space)"
              onClick={togglePlayback}
              disabled={!ready || loading || !!error}
            >
              {playing ? (
                <Pause size={18} fill="currentColor" />
              ) : (
                <Play size={18} fill="currentColor" />
              )}
            </button>
            <button
              className="step-button"
              aria-label="Forward one century"
              title="Forward one century ]"
              onClick={() => stepYears(100)}
            >
              <SkipForward size={16} />
            </button>
            <span className="control-divider" />
            <label className="speed-control">
              <span className="sr-only">Playback speed</span>
              <select
                aria-label="Playback speed"
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
              >
                {SPEEDS.map((s) => (
                  <option value={s} key={s}>
                    {s} yr/s
                  </option>
                ))}
              </select>
              <ChevronDown size={12} />
            </label>
          </div>
          <div className="scrub-hint">
            Scroll or drag to travel through time <MoveUpRight size={13} />
          </div>
          <label className="jump-to">
            <span>JUMP TO (− = BCE)</span>
            <input
              aria-label="Jump to year"
              type="number"
              min={ATLAS_START}
              max={ATLAS_END}
              value={yearDraft}
              onFocus={() => setPlaying(false)}
              onChange={(e) => setYearDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              onBlur={() => {
                const value = Number(yearDraft);
                if (yearDraft && Number.isFinite(value)) {
                  const next = historicalYear(clampAtlasYear(value));
                  seek(next);
                  setYearDraft(String(next));
                } else setYearDraft(String(yearInteger));
              }}
            />
          </label>
        </div>
      </footer>
      <dialog
        ref={dialog}
        className="detail-dialog"
        onCancel={() => setPanel(null)}
        onClose={() => setPanel(null)}
        onClick={(e) => {
          if (e.target === dialog.current) setPanel(null);
        }}
      >
        <div className="dialog-body">
          <div className="dialog-top">
            <span className="eyebrow">WORLD BORDERS</span>
            <button aria-label="Close panel" onClick={() => setPanel(null)}>
              <X size={20} />
            </button>
          </div>
          {panel === 'sources' && (
            <>
              <h2>Sources & coverage</h2>
              <p className="dialog-intro">
                Every polygon is a published scholarly reconstruction, not a map drawn for this
                project. Territory is a source claim of extent; it does not establish effective
                control, and Indigenous and unrecorded territories are not shown. Where the source
                has no polygon the land stays neutral.
              </p>
              {index && (
                <a className="source-card" href={index.source.url} target="_blank" rel="noreferrer">
                  <div>
                    <h3>
                      Cliopatria <ArrowUpRight size={14} />
                    </h3>
                    <span>
                      {index.source.author} · {index.source.license}
                    </span>
                    <p>{index.source.name}</p>
                    <p>
                      Borders were redrawn by hand from printed historical atlases and regional
                      sources, then reviewed by Seshat historians (Bennett et al. 2025,{' '}
                      {index.source.paper}).
                    </p>
                    <p>Changes: {index.source.changes}</p>
                  </div>
                </a>
              )}
              <div className="data-notice">
                <Info size={16} />
                <p>
                  The source drew {index ? frameYears.length : 'about 500'} map frames across 3400
                  BCE to 2024 CE and carries each forward until the next frame (median 8 years, up
                  to 977). Most years are therefore carried, not drawn; the status line says which,
                  and the hover caption shows each polygon’s span. Events with a specific date, such
                  as Newfoundland joining Canada on 31 March 1949, appear for the whole frame. Years
                  2025–2026 reuse the 2024 frame and say so. Before 3400 BCE, around the earliest
                  writing, the source has no polygons.
                </p>
              </div>
              <h3 className="limitations-heading">How overlapping borders are decided</h3>
              <ul className="limitations">
                <li>
                  Alliance and nominal-subjection rows and umbrella aggregates (for example “British
                  Empire”) are not drawn; their member polities are, so one area is never painted
                  twice.
                </li>
                <li>
                  Where polities still overlap, the larger one is painted first and the smaller,
                  more specific one on top. Colours group polities of one empire.
                </li>
                <li>
                  {index
                    ? `${index.stats.drawn.toLocaleString()} polity rows drawn; ${index.stats.skippedUmbrella.toLocaleString()} aggregates and ${index.stats.skippedRelation.toLocaleString()} relations omitted.`
                    : ''}
                </li>
              </ul>
              <div className="license-note">
                Application code: GPL-3.0. Cliopatria data: CC BY 4.0 (changes noted above).
              </div>
            </>
          )}
          {panel === 'layers' && (
            <>
              <h2>Layers</h2>
              <div className="layer-row">
                <div>
                  <h3>Territorial borders</h3>
                  <p>Outline the visible historical regions.</p>
                </div>
                <button
                  role="switch"
                  aria-checked={borders}
                  aria-label="Territorial borders"
                  className={`switch ${borders ? 'on' : ''}`}
                  onClick={() => setBorders((b) => !b)}
                >
                  <span />
                </button>
              </div>
              <div className="layer-row">
                <div>
                  <h3>Physical land</h3>
                  <p>Modern land context, always visible.</p>
                </div>
                <span className="fixed-label">ON</span>
              </div>
            </>
          )}
        </div>
      </dialog>
    </main>
  );
}
