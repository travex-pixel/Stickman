import { describe, expect, it, vi } from "vitest";

// Bitmap text needs a canvas to lay out glyphs; a stand-in with fixed advances keeps the pool's own
// rules (merging, sizing, the cap, the view, the Settings choice) testable without a browser.
vi.mock("pixi.js", async (orig) => {
  const px = await orig<typeof import("pixi.js")>();
  class StandInText extends px.Container {
    text: string;
    private shade = 0xffffff;
    override get tint(): number {
      return this.shade;
    }
    override set tint(v: number) {
      this.shade = v;
    }
    readonly anchor = { x: 0, y: 0, set(x: number, y = x) { this.x = x; this.y = y; } };
    constructor(o: { text: string }) {
      super();
      this.text = o.text;
    }
    override get width(): number {
      return this.text.length * 24;
    }
    override set width(_v: number) {}
    override get height(): number {
      return 44;
    }
    override set height(_v: number) {}
  }
  return { ...px, BitmapText: StandInText };
});

import { DamageNumbers, fmtNum } from "../../src/game/render/DamageNumbers";
import { PrismNumbers } from "../../src/game/render/apex/PrismNumbers";
import { ALLY_FADED_ALPHA, COVER_FULL, EDGE_MARGIN, MAX_FIGURES_SMALL, fitFor, ImportanceRef, MAX_FIGURES, MAX_WORDS, MERGE_WINDOW, SIZE_MAX, SIZE_MIN, TOP_MARGIN, HUD_GAP, admits, allyDepth, canMerge, clampInto, coverShare, fadeTarget, fadedAlpha, fmtDamage } from "../../src/game/render/clarity";
import { DAMAGE_NUMBER_MODES } from "../../src/game/data/monarch";

interface Slot {
  active: boolean;
  style: string;
  kind: string;
  sum: number;
  text: { text: string };
  label: { text: string };
  holder: { x: number; y: number; scale: { x: number }; visible: boolean };
  w: number;
  h: number;
}
const slots = (n: DamageNumbers): Slot[] => (n as unknown as { pool: Slot[] }).pool;
const live = (n: DamageNumbers): Slot[] => slots(n).filter((s) => s.active);
const figures = (n: DamageNumbers): Slot[] => live(n).filter((s) => s.style !== "label" && s.style !== "word");
const blow = (n: DamageNumbers, target: number, amount: number, style: "normal" | "crit" | "taken" = "normal", kind?: "minor" | "major") => n.hit(100, 100, 10, 1, fmtNum(amount), 0xffffff, style, true, undefined, false, { target, amount, kind });

describe("the damage formatter", () => {
  it("prints at most four significant characters, with K, M, B, T and beyond", () => {
    expect(fmtDamage(0)).toBe("0");
    expect(fmtDamage(7.4)).toBe("7");
    expect(fmtDamage(3939)).toBe("3939");
    expect(fmtDamage(9999)).toBe("9999");
    expect(fmtDamage(10_000)).toBe("10.0K");
    expect(fmtDamage(26_300)).toBe("26.3K");
    expect(fmtDamage(650_000_000)).toBe("650M");
    // What the owner's fights printed as 4250.7M and 1116.8M.
    expect(fmtDamage(4_250_700_000)).toBe("4.25B");
    expect(fmtDamage(1_116_800_000)).toBe("1.12B");
    expect(fmtDamage(1.5e12)).toBe("1.50T");
    expect(fmtDamage(2.345e15)).toBe("2.35Qa");
    expect(fmtNum).toBe(fmtDamage);
  });

  it("never rolls over into four digits before a suffix (999,950 is 1.00M, not 1000K)", () => {
    expect(fmtDamage(999_950)).toBe("1.00M");
    expect(fmtDamage(99_960)).toBe("100K");
    expect(fmtDamage(999_499)).toBe("999K");
    for (let e = 0; e < 36; e += 0.0371) {
      const s = fmtDamage(Math.pow(10, e));
      const digits = s.replace(/[^0-9]/g, "").length;
      expect(digits, s).toBeLessThanOrEqual(4);
      if (Math.pow(10, e) >= 10_000) expect(digits, s).toBe(3);
      expect(s.length, s).toBeLessThanOrEqual(6);
    }
  });
});

describe("merging small blows", () => {
  it("folds small blows on one body within the window into one running total", () => {
    const n = new DamageNumbers(16);
    const h = blow(n, 7, 1200);
    expect(blow(n, 7, 800)).toBe(h);
    n.update(MERGE_WINDOW * 0.8);
    expect(blow(n, 7, 3000)).toBe(h);
    expect(figures(n)).toHaveLength(1);
    expect(figures(n)[0]!.text.text).toBe("5000");
    expect(n.counters.merged).toBe(2);
    expect(n.spawned).toBe(1);
  });

  it("starts a new figure for another body, after the window, or for a crit", () => {
    const n = new DamageNumbers(16);
    const h = blow(n, 1, 100);
    expect(blow(n, 2, 100)).not.toBe(h);
    expect(blow(n, 1, 100, "crit")).not.toBe(h);
    n.update(MERGE_WINDOW + 0.05);
    expect(blow(n, 1, 100)).not.toBe(h);
    expect(figures(n)).toHaveLength(4);
  });

  it("keeps the identity of crits, signature and echo figures (they never fold)", () => {
    const n = new DamageNumbers(16);
    const c1 = blow(n, 1, 100, "crit");
    expect(blow(n, 1, 100, "crit")).not.toBe(c1);
    // A signature skill's own figure (it folds its own repeats, with a mark).
    const own = n.hit(0, 0, 10, 1, "50", 0x9f7fff, "normal", true, undefined, true, { target: 3, amount: 50 });
    expect(blow(n, 3, 10)).not.toBe(own);
    // An echo mark on a plain figure ends its folding.
    const plain = blow(n, 4, 10);
    expect(n.amend(plain, "20", "×2", 0xd6e6ff)).toBe(true);
    expect(blow(n, 4, 10)).not.toBe(plain);
  });

  it("canMerge only joins the same body and class, inside the window", () => {
    const c = { target: 5, group: "plain", age: 0.2, since: 0.1, mergeable: true };
    expect(canMerge(c, 5, "plain")).toBe(true);
    expect(canMerge(c, 6, "plain")).toBe(false);
    expect(canMerge(c, 5, "crit")).toBe(false);
    expect(canMerge({ ...c, since: MERGE_WINDOW + 0.01 }, 5, "plain")).toBe(false);
    expect(canMerge({ ...c, age: 5 }, 5, "plain")).toBe(false);
    expect(canMerge({ ...c, mergeable: false }, 5, "plain")).toBe(false);
    expect(canMerge(c, -1, "plain")).toBe(false);
  });

  it("folds a body's heals into one rising total", () => {
    const n = new DamageNumbers(8);
    n.heal(1, 500, 0, 0, false);
    n.heal(1, 700, 0, 0, false);
    expect(live(n)).toHaveLength(1);
    expect(live(n)[0]!.text.text).toBe("+1200");
  });
});

describe("size by importance", () => {
  it("sizes a figure against the recent ones, within bounds", () => {
    const r = new ImportanceRef();
    expect(r.scale(1000)).toBe(1);
    for (let t = 0; t < 10; t += 0.1) r.note(1e6, t);
    expect(r.scale(1e6)).toBeCloseTo(1, 2);
    expect(r.scale(1e7)).toBeGreaterThan(1.1);
    expect(r.scale(1e5)).toBeLessThan(0.9);
    expect(r.scale(1e30)).toBe(SIZE_MAX);
    expect(r.scale(1)).toBe(SIZE_MIN);
  });
});

describe("never off screen", () => {
  it("clamps a figure inside the view with its margins", () => {
    const view = { minX: 0, maxX: 400, minY: 0, maxY: 800 };
    const out = { x: 0, y: 0 };
    clampInto(-50, -50, 20, 10, view, 1, 0, out);
    expect(out.x).toBe(EDGE_MARGIN + 20);
    expect(out.y).toBe(TOP_MARGIN + 10);
    clampInto(1000, 1000, 20, 10, view, 2, 100, out);
    expect(out.x).toBe(400 - EDGE_MARGIN / 2 - 20);
    expect(out.y).toBeLessThanOrEqual(800 - 100 / 2 - 10);
    // Wider than the view: centred.
    clampInto(10, 300, 500, 10, view, 1, 0, out);
    expect(out.x).toBe(200);
  });

  it("keeps every figure inside the view over its life, even where the warrior's box pushes it out", () => {
    const n = new DamageNumbers(32);
    n.setZoom(1.3);
    n.setBounds(0, 412, 0, 600, 40);
    // The warrior at the right edge: a figure that must keep off him is pushed right, past the edge.
    n.setAvoid(330, 300, 412, 420);
    const inside = () => {
      for (const s of live(n)) {
        const sc = s.holder.scale.x;
        expect(s.holder.x - (s.w * sc) / 2).toBeGreaterThanOrEqual(0);
        expect(s.holder.x + (s.w * sc) / 2).toBeLessThanOrEqual(412);
        expect(s.holder.y - (s.h * sc) / 2).toBeGreaterThanOrEqual(0);
        expect(s.holder.y + (s.h * sc) / 2).toBeLessThanOrEqual(600);
      }
    };
    for (let i = 0; i < 30; i++) {
      n.hit(395, 360 - i * 4, 20, 1, fmtNum(4_250_700_000 + i), 0xdab86c, "crit", true, undefined, false, { target: i, amount: 4e9 });
      n.hit(5, 10, 20, -1, fmtNum(1e9), 0xffffff, "normal", true, undefined, false, { target: 100 + i, amount: 1e9, kind: "major" });
      inside();
      n.update(1 / 60);
      inside();
    }
  });

  it("keeps figures pressed to one edge from piling on each other or on a prismatic figure", () => {
    const n = new DamageNumbers(32);
    n.setZoom(1);
    n.setBounds(0, 412, 0, 800, 0);
    n.setObstacles([{ x: 380, y: 300, hw: 40, hh: 25 }], 1);
    for (let i = 0; i < 6; i++) n.heal(i, 1000 + i, 600, 300, false);
    n.update(1 / 60);
    const ls = live(n);
    expect(ls).toHaveLength(6);
    const box = (s: Slot) => ({ x: s.holder.x, y: s.holder.y, hw: (s.w * s.holder.scale.x) / 2, hh: (s.h * s.holder.scale.x) / 2 });
    const apart = (a: { x: number; y: number; hw: number; hh: number }, b: { x: number; y: number; hw: number; hh: number }) => Math.abs(a.x - b.x) >= a.hw + b.hw - 0.01 || Math.abs(a.y - b.y) >= a.hh + b.hh - 0.01;
    for (let i = 0; i < ls.length; i++) {
      expect(apart(box(ls[i]!), { x: 380, y: 300, hw: 40, hh: 25 })).toBe(true);
      for (let j = i + 1; j < ls.length; j++) expect(apart(box(ls[i]!), box(ls[j]!))).toBe(true);
    }
  });

  it("keeps under the interface's top cluster (a boss fight's bar and army row), never above the status bar's margin", () => {
    const view = { minX: 0, maxX: 400, minY: 0, maxY: 800 };
    const out = { x: 0, y: 0 };
    clampInto(100, 0, 20, 10, view, 1, 0, out, 120);
    expect(out.y).toBe(120 + HUD_GAP + 10);
    clampInto(100, 0, 20, 10, view, 2, 0, out, 120);
    expect(out.y).toBe((120 + HUD_GAP) / 2 + 10);
    clampInto(100, 0, 20, 10, view, 1, 0, out, 12);
    expect(out.y).toBe(TOP_MARGIN + 10);
    const n = new DamageNumbers(8);
    n.setZoom(1);
    n.setBounds(0, 412, 0, 800, 0, 130);
    n.hit(200, 20, 10, 1, "4.25B", 0xffffff, "crit", true, undefined, false, { target: 1, amount: 4e9 });
    n.spawn(200, 10, "STAGGERED", 0xffd77a, "word");
    for (let i = 0; i < 20; i++) n.update(1 / 60);
    for (const s of live(n)) expect(s.holder.y - (s.h * s.holder.scale.x) / 2).toBeGreaterThanOrEqual(130 + HUD_GAP - 0.01);
  });

  it("a word keeps its place over figures, and figures and words keep out of a banner, to its nearer side", () => {
    const n = new DamageNumbers(32);
    n.setZoom(1);
    n.setBounds(0, 412, 0, 800, 0);
    const box = (s: Slot) => ({ x: s.holder.x, y: s.holder.y, hw: (s.w * s.holder.scale.x) / 2, hh: (s.h * s.holder.scale.x) / 2 });
    const apart = (a: { x: number; y: number; hw: number; hh: number }, b: { x: number; y: number; hw: number; hh: number }) => Math.abs(a.x - b.x) >= a.hw + b.hw - 0.01 || Math.abs(a.y - b.y) >= a.hh + b.hh - 0.01;
    // Figures already up where a word arrives: the word stays where it was put.
    for (let i = 0; i < 3; i++) n.hit(180, 300, 10, 1, "1.20M", 0xffffff, "crit", true, undefined, false, { target: i, amount: 1.2e6 });
    n.update(0.1);
    n.spawn(220, 290, "STAGGERED", 0xffd77a, "word");
    const word = live(n).find((s) => s.style === "word")!;
    const at = { x: word.holder.x, y: word.holder.y };
    n.update(1 / 60);
    expect(word.holder.x).toBeCloseTo(at.x, 3);
    expect(Math.abs(word.holder.y - at.y)).toBeLessThan(2);
    for (const s of live(n)) if (s !== word) expect(apart(box(s), box(word))).toBe(true);
    // A banner across the screen: none over it, and one above its middle goes above it.
    const band = { x: 206, y: 400, hw: 206, hh: 22 };
    n.clear();
    n.hit(100, 392, 10, 1, "3.10B", 0xffffff, "crit", true, undefined, false, { target: 9, amount: 3.1e9 });
    n.hit(300, 420, 10, 1, "2.40B", 0xffffff, "crit", true, undefined, false, { target: 8, amount: 2.4e9 });
    n.setBanners([band], 1);
    n.update(1 / 60);
    const [a, b] = live(n);
    expect(apart(box(a!), band)).toBe(true);
    expect(apart(box(b!), band)).toBe(true);
    expect(a!.holder.y).toBeLessThan(band.y);
    expect(b!.holder.y).toBeGreaterThan(band.y);
    n.setBanners([], 0);
  });

  it("keeps prismatic figures inside the view too", () => {
    // Its textures draw on a canvas; a context-less stand-in makes them plain white.
    const g = globalThis as unknown as { document?: unknown };
    g.document = { createElement: () => ({ getContext: () => null }) };
    let p: PrismNumbers;
    try {
      p = new PrismNumbers(4);
    } finally {
      delete g.document;
    }
    p.setZoom(1);
    p.setBounds(0, 412, 0, 600, 0);
    p.show(400, -200, 10, 1, "4.25B", "");
    p.update(1 / 60);
    const h = (p as unknown as { pool: { active: boolean; holder: { x: number; y: number } }[] }).pool.find((f) => f.active)!.holder;
    expect(h.y).toBeGreaterThan(TOP_MARGIN);
    expect(h.x).toBeLessThan(412);
  });
});

describe("the cap on figures", () => {
  it("never shows more than MAX_FIGURES figures and MAX_WORDS words at once", () => {
    const n = new DamageNumbers(32);
    for (let i = 0; i < 40; i++) {
      blow(n, i, 100 + i);
      n.spawn(0, 0, `Word${i}`, 0xffffff, "label");
      expect(figures(n).length).toBeLessThanOrEqual(MAX_FIGURES);
      expect(live(n).length - figures(n).length).toBeLessThanOrEqual(MAX_WORDS);
    }
  });

  it("lets a major figure in over the minor ones, and refuses a minor one past the cap", () => {
    const n = new DamageNumbers(32);
    for (let i = 0; i < MAX_FIGURES; i++) blow(n, i, 1000);
    expect(blow(n, 99, 1000, "crit")).toBeGreaterThanOrEqual(0);
    expect(figures(n).some((s) => s.style === "crit")).toBe(true);
    const before = n.counters.refused;
    for (let i = 0; i < MAX_FIGURES; i++) blow(n, 200 + i, 5000, "crit");
    expect(blow(n, 300, 1, "normal")).toBe(-1);
    expect(n.counters.refused).toBe(before + 1);
  });
});

describe("a narrow phone", () => {
  it("shows figures smaller (down to 0.8 at 320 px) and fewer at once", () => {
    expect(fitFor(412)).toBe(1);
    expect(fitFor(430)).toBe(1);
    expect(fitFor(360)).toBeCloseTo(360 / 412, 6);
    expect(fitFor(320)).toBe(0.8);
    const n = new DamageNumbers(32);
    n.setFit(fitFor(320));
    for (let i = 0; i < 20; i++) blow(n, i, 1000);
    expect(figures(n).length).toBe(MAX_FIGURES_SMALL);
  });
});

describe("the cap counts prismatic figures", () => {
  it("makes room for a prismatic figure (shown outside the pool) and counts it against the cap", () => {
    const n = new DamageNumbers(32);
    for (let i = 0; i < MAX_FIGURES; i++) blow(n, i, 1000);
    n.makeRoom();
    expect(figures(n).length + n.extraLive).toBeLessThanOrEqual(MAX_FIGURES);
    for (let i = 0; i < 5; i++) blow(n, 50 + i, 1000, "crit");
    expect(figures(n).length + n.extraLive).toBeLessThanOrEqual(MAX_FIGURES);
  });
});

describe("the damage numbers setting", () => {
  it("admits by mode: all, big (crits, abilities, signatures, the boss), off (words only)", () => {
    expect(DAMAGE_NUMBER_MODES).toEqual(["all", "big", "off"]);
    const kinds = ["minor", "major", "heal", "heal_major", "tally", "word", "chatter"] as const;
    const table = Object.fromEntries(DAMAGE_NUMBER_MODES.map((m) => [m, kinds.filter((k) => admits(m, k))]));
    expect(table).toEqual({
      all: [...kinds],
      big: ["major", "heal_major", "tally", "word", "chatter"],
      off: ["word"],
    });
  });

  it("filters the pool's figures by the mode", () => {
    const n = new DamageNumbers(16);
    n.setMode("big");
    expect(blow(n, 1, 100)).toBe(-1);
    expect(blow(n, 1, 100, "crit")).toBeGreaterThanOrEqual(0);
    expect(blow(n, 2, 100, "normal", "major")).toBeGreaterThanOrEqual(0);
    expect(n.hit(0, 0, 10, 1, "9", 0x9f7fff, "normal", true, undefined, true)).toBeGreaterThanOrEqual(0);
    n.heal(1, 10, 0, 0, false);
    n.heal(2, 10, 0, 0, true);
    expect(live(n).filter((s) => s.style === "heal")).toHaveLength(1);

    n.setMode("off");
    expect(live(n)).toHaveLength(0);
    expect(blow(n, 1, 100, "crit")).toBe(-1);
    n.heal(2, 10, 0, 0, true);
    n.spawn(0, 0, "Blocked", 0xb8b2a4, "label", "chatter");
    n.tallyAdd(100, 0xe9c97a);
    expect(n.tallyOn).toBe(false);
    expect(live(n)).toHaveLength(0);
    n.spawn(0, 0, "Perfect", 0xdab86c, "word");
    expect(live(n)).toHaveLength(1);

    n.setMode("all");
    expect(blow(n, 1, 100)).toBeGreaterThanOrEqual(0);
    n.tallyAdd(100, 0xe9c97a);
    expect(n.tallyOn).toBe(true);
  });
});

describe("the warrior always reads: his shadows give way", () => {
  const warrior = { minX: 100, maxX: 140, minY: 200, maxY: 300 };

  it("measures how much of the warrior's box a shadow covers", () => {
    expect(coverShare(warrior, { minX: 0, maxX: 50, minY: 0, maxY: 400 })).toBe(0);
    expect(coverShare(warrior, { minX: 0, maxX: 400, minY: 0, maxY: 400 })).toBe(1);
    expect(coverShare(warrior, { minX: 120, maxX: 400, minY: 250, maxY: 400 })).toBeCloseTo(0.25, 6);
  });

  it("fades a shadow by how much it covers him, fully at COVER_FULL, never one in a signature's show", () => {
    expect(fadeTarget(0, false)).toBe(0);
    expect(fadeTarget(COVER_FULL / 2, false)).toBeCloseTo(0.5, 6);
    expect(fadeTarget(COVER_FULL, false)).toBe(1);
    expect(fadeTarget(0.9, false)).toBe(1);
    // Its ultimate, or the bodies a signature skill's held focus names, are never faded.
    expect(fadeTarget(0.9, true)).toBe(0);
    expect(fadedAlpha(0)).toBe(1);
    expect(fadedAlpha(1)).toBeCloseTo(ALLY_FADED_ALPHA, 6);
    expect(fadedAlpha(2)).toBeCloseTo(ALLY_FADED_ALPHA, 6);
    expect(fadedAlpha(0.5)).toBeGreaterThan(ALLY_FADED_ALPHA);
  });

  it("draws an overlapping shadow behind him, and leaves one apart at its own depth", () => {
    expect(allyDepth(120, 100, true)).toBeLessThan(100);
    expect(allyDepth(80, 100, true)).toBe(80);
    expect(allyDepth(120, 100, false)).toBe(120);
  });
});
