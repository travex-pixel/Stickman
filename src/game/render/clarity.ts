import { SUFFIXES, fmt } from "@/lib/format";
import type { DamageNumbersMode } from "../data/monarch";

/**
 * Battlefield clarity: the rules that keep the warrior and the damage figures readable in a crowded
 * late-game fight. Pure (no Pixi), so the renderer and its tests share them. Visual only: the
 * simulation never reads any of it.
 */

// ---------------------------------------------------------------------------------------------
// Figures: the formatter
// ---------------------------------------------------------------------------------------------

/**
 * A damage figure in at most four significant characters: whole numbers up to 9999, then three
 * significant digits and a suffix from the interface's own list (12.3K, 4.25B, 812T, 1.20Qa), in
 * the interface formatter's form. Rounded to three digits before the suffix is chosen, so 999,950
 * reads 1.00M (never "1000K") and no float drift turns 1e23 into "100.0Sx".
 */
export function fmtDamage(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n < 9999.5) return `${Math.round(n)}`;
  // Three significant digits as an integer (100 to 999) and the power of ten of the first.
  let e = Math.floor(Math.log10(n));
  let m = Math.round(n / Math.pow(10, e - 2));
  if (m >= 1000) {
    m = Math.round(m / 10);
    e += 1;
  } else if (m < 100) {
    m *= 10;
    e -= 1;
  }
  const tier = Math.floor(e / 3);
  // Past the named suffixes the interface's own form (scientific) applies.
  if (tier >= SUFFIXES.length) return fmt(n);
  const lead = e - tier * 3;
  const d = `${m}`;
  const body = lead === 0 ? `${d[0]}.${d.slice(1)}` : lead === 1 ? `${d.slice(0, 2)}.${d[2]}` : d;
  return body + SUFFIXES[tier];
}

// ---------------------------------------------------------------------------------------------
// Figures: which show in each mode
// ---------------------------------------------------------------------------------------------

/** What a figure or word is, for the Settings choice of which to show. */
export type FigureKind =
  /** An ordinary blow: the army's, the warrior's plain swings, a foe's on a soldier. */
  | "minor"
  /** A crit, an ability's or heavy blow, a signature skill's, a prismatic Apex blow, the boss's. */
  | "major"
  /** A heal. `major` heals (a real share of health) show in "big". */
  | "heal"
  | "heal_major"
  /** A running total (the Ascendant Fury's). */
  | "tally"
  /** A word that says what happened (Perfect, Guard broken, BREAK, an ability's name, Refused). */
  | "word"
  /** A word that is chatter (Blocked, on any guarded blow). */
  | "chatter";

/**
 * - "all": everything, small blows merged per target.
 * - "big": crits, abilities and heavy blows, signature skills, prismatic blows, the boss's blows
 *   and big heals; the running total; every word.
 * - "off": no figures at all (heals included: the health bar shows them); the words that say what
 *   happened stay, since they carry what a number cannot. Blocked, which repeats on every guarded
 *   blow, goes.
 */
export function admits(mode: DamageNumbersMode, kind: FigureKind): boolean {
  if (mode === "all") return true;
  if (mode === "big") return kind !== "minor" && kind !== "heal";
  return kind === "word";
}

// ---------------------------------------------------------------------------------------------
// Figures: merging, size by importance, the on-screen cap
// ---------------------------------------------------------------------------------------------

/** Small blows on one body within this long (seconds since the last added) fold into one total. */
export const MERGE_WINDOW = 0.42;
/** A merged total is not extended past this age (seconds): a new figure starts after it. */
export const MERGE_MAX_AGE = 1.1;

/** What merging needs to know of a live figure. */
export interface MergeCandidate {
  target: number;
  /** Figure class: only the same class folds together (a crit never into a plain total). */
  group: string;
  /** Seconds since the figure was shown, and since a blow was last added to it. */
  age: number;
  since: number;
  /** Folds allowed (plain blows and blows taken); crits, signature and echo figures keep their own. */
  mergeable: boolean;
}

/** Whether a new small blow on `target` folds into `c`. */
export function canMerge(c: MergeCandidate, target: number, group: string): boolean {
  return c.mergeable && target >= 0 && c.target === target && c.group === group && c.since <= MERGE_WINDOW && c.age <= MERGE_MAX_AGE;
}

/**
 * Size by importance: a figure's scale against the recent run of figures of its group (the log of
 * its value against a moving reference). A blow ten times the recent ones reads about a fifth
 * larger, a tenth of them a fifth smaller, within [SIZE_MIN, SIZE_MAX].
 */
export const SIZE_MIN = 0.8;
export const SIZE_MAX = 1.28;
const SIZE_SLOPE = 0.2;
/** The reference follows recent figures with this time constant (seconds). */
const REF_TAU = 2.5;

export class ImportanceRef {
  private ref = NaN;
  private t = 0;

  /** The scale for a figure of value `amount` (does not move the reference). */
  scale(amount: number): number {
    if (!(amount > 0) || Number.isNaN(this.ref)) return 1;
    const s = 1 + SIZE_SLOPE * (Math.log10(amount) - this.ref);
    return s < SIZE_MIN ? SIZE_MIN : s > SIZE_MAX ? SIZE_MAX : s;
  }

  /** Feed a figure's value at time `now` (seconds). */
  note(amount: number, now: number): void {
    if (!(amount > 0)) return;
    const l = Math.log10(amount);
    if (Number.isNaN(this.ref)) this.ref = l;
    else {
      const dt = Math.max(0, now - this.t);
      // At least a small step per figure, so a burst moves it even within one frame.
      const k = Math.max(0.08, 1 - Math.exp(-dt / REF_TAU));
      this.ref += (l - this.ref) * k;
    }
    this.t = now;
  }

  get value(): number {
    return this.ref;
  }
}

/**
 * Most figures on screen at once (damage and heals; words have their own few). Past it, the least
 * important figure gives way, or the new one is not shown when it is the least important.
 */
export const MAX_FIGURES = 8;
export const MAX_WORDS = 4;
/** On a narrow phone (figures fitted below FIT_SMALL of their size) fewer figures share the view. */
export const MAX_FIGURES_SMALL = 6;
export const FIT_SMALL = 0.9;

/**
 * Figures are designed at their size on a 412 px wide view; a narrower one shows them smaller, by
 * the width's share, down to FIT_MIN (a 320 px phone: 0.8).
 */
export const FIT_WIDTH = 412;
export const FIT_MIN = 0.8;
export function fitFor(width: number): number {
  const k = width / FIT_WIDTH;
  return k < FIT_MIN ? FIT_MIN : k > 1 ? 1 : k;
}

/** A live figure's standing for the cap: higher stays. */
export function rank(importance: number, age: number, life: number): number {
  // Importance first; among equals, the figure further through its life goes first.
  return importance - (life > 0 ? Math.min(1, age / life) * 0.5 : 0);
}

/** Importance of a figure: its size class plus its kind (a crit, a signature, a blow taken). */
export function importance(scale: number, crit: boolean, own: boolean, taken: boolean): number {
  return scale + (crit ? 0.4 : 0) + (own ? 0.8 : 0) + (taken ? 0.6 : 0);
}

// ---------------------------------------------------------------------------------------------
// Figures: never off screen
// ---------------------------------------------------------------------------------------------

/** The view in the figures' own coordinates, and its margins in screen px. */
export interface ViewBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Margins from the view's edges, in screen px: the sides, the status bar at the top, the bottom. */
export const EDGE_MARGIN = 8;
export const TOP_MARGIN = 46;
export const BOTTOM_MARGIN = 10;

/** Room kept under the interface's top cluster (the boss bar, the army row), screen px. */
export const HUD_GAP = 6;

/**
 * Keep a figure of half-size (hw, hh) centred at (x, y) inside `view`, `zoom` screen px per unit,
 * the bottom lifted by `insetBottom` screen px (a sheet over the field) and the top kept under
 * `insetTop` screen px (the foot of the interface's top cluster: in a boss fight the boss bar and
 * the army row; never less than the status bar's `TOP_MARGIN`). A figure wider than the view is
 * centred. Writes the result into `out`.
 */
export function clampInto(x: number, y: number, hw: number, hh: number, view: ViewBox, zoom: number, insetBottom: number, out: { x: number; y: number }, insetTop = 0): { x: number; y: number } {
  const z = zoom > 0 ? zoom : 1;
  const x0 = view.minX + EDGE_MARGIN / z + hw;
  const x1 = view.maxX - EDGE_MARGIN / z - hw;
  const y0 = view.minY + Math.max(TOP_MARGIN, insetTop > 0 ? insetTop + HUD_GAP : 0) / z + hh;
  const y1 = view.maxY - (BOTTOM_MARGIN + insetBottom) / z - hh;
  out.x = x0 > x1 ? (view.minX + view.maxX) / 2 : x < x0 ? x0 : x > x1 ? x1 : x;
  out.y = y0 > y1 ? (y0 + y1) / 2 : y < y0 ? y0 : y > y1 ? y1 : y;
  return out;
}

// ---------------------------------------------------------------------------------------------
// The warrior: his shadows give way
// ---------------------------------------------------------------------------------------------

export interface Rect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Share (0 to 1) of `a`'s area that `b` covers. */
export function coverShare(a: Rect, b: Rect): number {
  const w = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const h = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  if (w <= 0 || h <= 0) return 0;
  const area = (a.maxX - a.minX) * (a.maxY - a.minY);
  return area > 0 ? Math.min(1, (w * h) / area) : 0;
}

/** A shadow covering this share of the warrior's box is fully faded; less fades it in proportion. */
export const COVER_FULL = 0.3;
/** Opacity a shadow keeps when fully faded over the warrior, and its weapon trail's share. */
export const ALLY_FADED_ALPHA = 0.38;
export const ALLY_TRAIL_FADED = 0.3;
/** How fast the fade follows (per second, exponential): about 0.15 s to settle, either way. */
export const FADE_RATE = 14;

/**
 * How far (0 to 1) a shadow should fade this frame: by the share of the warrior's box its body
 * covers. A shadow in a signature skill's show (its own cast, a Sovereign shadow's ultimate, the
 * bodies a held focus names) never fades, and a dead one or a warrior out of sight asks nothing.
 */
export function fadeTarget(share: number, exempt: boolean): number {
  if (exempt || share <= 0) return 0;
  return share >= COVER_FULL ? 1 : share / COVER_FULL;
}

/** The opacity of a shadow faded `veil` (0 to 1). */
export function fadedAlpha(veil: number): number {
  return 1 - (1 - ALLY_FADED_ALPHA) * (veil < 0 ? 0 : veil > 1 ? 1 : veil);
}

/**
 * The depth a shadow is drawn at: its own, but never in front of the warrior while their bodies
 * overlap (he is always drawn above his own army).
 */
export function allyDepth(y: number, warriorY: number, overlapping: boolean): number {
  return overlapping && y >= warriorY ? warriorY - 0.01 : y;
}
