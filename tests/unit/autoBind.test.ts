import { afterAll, describe, expect, it, vi } from "vitest";
import { FIXED_DT, type World } from "@/game/engine/World";
import { createDefaultProfile, type Profile } from "@/game/progression/profile";
import { applyOfflineProgress } from "@/game/progression/offline";
import { claimEssence } from "@/game/summons/recruitment";
import { ownedSpecies } from "@/game/summons/extraction";
import { TECHNIQUES } from "@/game/data/abilities";
import { ENEMIES } from "@/game/data/enemies";
import { SIGNATURE_IDS } from "@/game/data/signatures";

type Modal = { kind: string; orbId?: number; outcome?: { kind: string }; summonId?: string } | null;
type Ctl = {
  profile: Profile;
  world: World;
  rng: { next(): number };
  startRun(stage: number, mode?: string): void;
  simulate(dt: number): void;
  challengeBoss(): boolean;
  closeModal(): void;
  acceptAutoBind(): void;
  processEvents(e: unknown[]): void;
  toast(text: string, tone?: string, weight?: unknown): boolean;
  uiStore: { get(): { modal: Modal; autoBindOffer: boolean } };
  modalQueue: Modal[];
};

async function controller(stage = 12): Promise<{ c: Ctl; said: string[] }> {
  const { GameController } = await import("@/game/GameController");
  const c = new GameController() as unknown as Ctl;
  const p = c.profile;
  p.tutorial.finished = true;
  p.player.level = 200;
  p.player.statLevels = { attack: 400, maxHp: 400, attackSpeed: 30, critChance: 30, critDamage: 100, defense: 200 };
  p.progress.bestStage = stage;
  p.progress.currentStage = stage;
  // Every species the field can drop is sworn already (a new one's scene would hold the field),
  // but the Crownless King's, kept for the first-bind test.
  for (const id of new Set(Object.values(ENEMIES).map((e) => e.essenceSummonId))) if (id && id !== "crownless_king") claimEssence(p, id);
  // Every signature skill found and shown: a reveal's card would hold the field too.
  p.player.signatures.discovered = [...SIGNATURE_IDS];
  p.player.signatures.revealed = [...SIGNATURE_IDS];
  // A species that does not walk the field: its shards come only from the binds under test.
  claimEssence(p, "gravewalker");
  p.summons.firstSummonSeen = true;
  // Techniques learned already: their cards would hold the field (as any card does).
  p.player.techniques = [...TECHNIQUES];
  c.startRun(stage, "campaign");
  const said: string[] = [];
  const toast = c.toast.bind(c);
  c.toast = (text: string, tone?: string, weight?: unknown) => {
    // What reached the screen (low-weight news can be dropped while another line holds the spot).
    const shown = toast(text, tone, weight);
    if (shown) said.push(text);
    return shown;
  };
  return { c, said };
}

let nextId = 90_000;
/** An essence on the field, as the World leaves one (World.ts: an elite's, 14 s, one attempt). */
function orb(c: Ctl, summonId: string, opts: { elite?: boolean; isBoss?: boolean } = {}): number {
  const id = nextId++;
  c.world.orbs.push({ id, summonId, enemyDefId: "husk", pos: { x: 400, y: 300 }, remaining: 14, total: 14, claimed: false, isBoss: !!opts.isBoss, elite: opts.elite ?? true, attempts: opts.isBoss ? 3 : 1 });
  c.processEvents([{ type: "essence_available", orbId: id, summonId, pos: { x: 400, y: 300 }, isBoss: !!opts.isBoss }]);
  return id;
}
// The event pill keeps real time (a line's life, a refused summary's retry): here the clock runs with
// the steps, and the pill is ticked as the frame loop ticks it, so what is said is what reaches the screen.
let clock = 1_000_000;
const now = vi.spyOn(performance, "now").mockImplementation(() => clock);
afterAll(() => now.mockRestore());
type PillHost = { pill: { tick(now: number, ctx: unknown): boolean }; pillContext(): unknown; syncPill(): void };
const run = (c: Ctl, seconds: number) => {
  const h = c as unknown as PillHost;
  for (let i = 0; i < seconds / FIXED_DT; i++) {
    clock += FIXED_DT * 1000;
    c.simulate(FIXED_DT);
    if (h.pill.tick(clock, h.pillContext())) h.syncPill();
  }
};
const shards = (c: Ctl, defId: string) => c.profile.summons.collection.find((s) => s.defId === defId)!.shards;

describe("auto-bind", () => {
  it("off: nothing binds on its own", async () => {
    const { c } = await controller();
    const id = orb(c, "husk_blade");
    run(c, 3);
    expect(c.world.peekOrb(id), "the essence still waits for a tap").toBeDefined();
    expect(c.profile.summons.totalAttempts).toBe(0);
  });

  it("binds a repeat quietly, at a tap's chance, and sums repeats up in one line every few seconds", async () => {
    const { c, said } = await controller();
    c.profile.settings.autoBind = true;
    c.rng = { next: () => 0 };
    const sayTimes: number[] = [];
    const toast = c.toast.bind(c);
    c.toast = (text: string, tone?: string, weight?: unknown) => {
      const shown = toast(text, tone, weight);
      if (shown && text.startsWith("Auto-bind:")) sayTimes.push((c as unknown as { autoBindClock: number }).autoBindClock);
      return shown;
    };
    const before = shards(c, "gravewalker");
    const essence = c.profile.player.essence;
    for (let k = 0; k < 4; k++) orb(c, "gravewalker");
    run(c, 0.5);
    expect(c.profile.summons.totalAttempts, "it waits a moment, so the essence is seen").toBe(0);
    run(c, 3.5);
    expect(c.profile.summons.totalAttempts).toBe(4);
    expect(shards(c, "gravewalker")).toBe(before + 4);
    expect(c.profile.player.essence).toBeGreaterThan(essence);
    expect(c.world.orbs.filter((o) => !o.claimed)).toHaveLength(0);
    // Quiet: no reveal, no card; one summary line for the four.
    expect(c.uiStore.get().modal).toBeNull();
    // Said once the pill is free (the farm's own news goes first; the summary is low-weight).
    const burst = /^Auto-bind: [4-9] bound · \+\d+ essence, \+[4-9] shards$/;
    for (let s = 0; s < 30 && !said.some((l) => burst.test(l)); s++) run(c, 1);
    const lines = said.filter((t) => t.startsWith("Auto-bind:"));
    // (The live farm's own elites may leave essences of sworn species too: they bind the same way.)
    expect(lines.some((l) => burst.test(l)), `a burst is one line: ${lines.join(" | ")}`).toBe(true);
    // More, soon after: lines never come closer than the summary's four seconds.
    for (let k = 0; k < 6; k++) {
      orb(c, "gravewalker");
      run(c, 1);
    }
    run(c, 6);
    const times = sayTimes;
    expect(times.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!, "at most one line every four seconds").toBeGreaterThanOrEqual(4 - 1e-6);
  });

  it("a summary the pill cannot show yet (another line holds it) waits and is said whole, never lost", async () => {
    const { c, said } = await controller();
    c.profile.settings.autoBind = true;
    c.rng = { next: () => 0 };
    // Another line holds the spot for a while (as a fall's or an objective's would): news at weight 1.
    c.toast("Something else happened", "info", 1);
    const held = c as unknown as { pill: { shown: { until: number } | null } };
    held.pill.shown!.until = clock + 60_000;
    for (let k = 0; k < 3; k++) orb(c, "gravewalker");
    run(c, 6);
    expect(c.profile.summons.totalAttempts).toBeGreaterThanOrEqual(3);
    expect(said.some((t) => t.startsWith("Auto-bind:")), "nothing said while the spot is held").toBe(false);
    // The spot frees: the news that queued behind the held line has its turn first (the summary is
    // low-weight), then the waiting tally is said in one line, with every bind in it.
    held.pill.shown = null;
    for (let s = 0; s < 60 && !said.some((t) => t.startsWith("Auto-bind:")); s++) run(c, 1);
    const lines = said.filter((t) => t.startsWith("Auto-bind:"));
    expect(lines.length).toBeGreaterThanOrEqual(1);
    expect(lines[0]).toMatch(/^Auto-bind: [3-9] bound/);
  });

  it("is never a free success: a roll above the chance is refused, with a tap's pity and essence", async () => {
    const { c, said } = await controller();
    c.profile.settings.autoBind = true;
    c.rng = { next: () => 0.999 };
    const id = orb(c, "gravewalker");
    run(c, 2);
    expect(c.world.peekOrb(id)).toBeUndefined();
    expect(c.profile.summons.collection.find((s) => s.defId === "gravewalker")!.shards).toBe(0);
    expect(c.profile.summons.pity.gravewalker).toBe(1);
    // (The farm's own news, an achievement's line, may hold the spot a few seconds first.)
    const refused = (t: string) => t.startsWith("Auto-bind:") && t.includes("1 refused");
    for (let s = 0; s < 30 && !said.some(refused); s++) run(c, 1);
    expect(said.some(refused)).toBe(true);
  });

  it("a species' first bind keeps its full scene", async () => {
    const { c } = await controller();
    c.profile.settings.autoBind = true;
    c.rng = { next: () => 0 };
    expect(ownedSpecies(c.profile)).not.toContain("crownless_king");
    orb(c, "crownless_king");
    run(c, 2);
    const m = c.uiStore.get().modal;
    expect(m?.kind).toBe("summon_reveal");
    expect(m?.outcome?.kind).toBe("new");
    expect(m?.summonId).toBe("crownless_king");
    // While the scene plays, nothing else binds.
    const attempts = c.profile.summons.totalAttempts;
    orb(c, "husk_blade");
    run(c, 2);
    expect(c.profile.summons.totalAttempts).toBe(attempts);
  });

  it("offers itself once when three essences wait", async () => {
    const { c } = await controller();
    orb(c, "husk_blade");
    orb(c, "husk_blade");
    expect(c.uiStore.get().autoBindOffer).toBe(false);
    orb(c, "husk_blade");
    expect(c.uiStore.get().autoBindOffer).toBe(true);
    expect(c.profile.tutorial.tipsSeen["offer:autobind"]).toBe(1);
    c.acceptAutoBind();
    expect(c.profile.settings.autoBind).toBe(true);
    expect(c.uiStore.get().autoBindOffer).toBe(false);
    // Turned off again, it is never offered again.
    c.profile.settings.autoBind = false;
    for (let k = 0; k < 4; k++) orb(c, "husk_blade");
    expect(c.uiStore.get().autoBindOffer).toBe(false);
  });

  it("a Sovereign's first essence binds from its victory card with its full scene", async () => {
    const { GameController } = await import("@/game/GameController");
    const c = new GameController() as unknown as Ctl;
    const p = c.profile;
    p.tutorial.finished = true;
    p.player.level = 600;
    p.player.statLevels = { attack: 900, maxHp: 900, attackSpeed: 40, critChance: 60, critDamage: 400, defense: 600 };
    p.summons.firstSummonSeen = true;
    p.summons.totalAttempts = 40;
    p.progress.bestStage = 65;
    p.progress.currentStage = 65;
    p.progress.bossGate = 66;
    p.settings.autoBind = true;
    c.startRun(65, "campaign");
    expect(c.challengeBoss()).toBe(true);
    const modals = () => [c.uiStore.get().modal, ...c.modalQueue].filter(Boolean) as NonNullable<Modal>[];
    for (let i = 0; i < 240 / FIXED_DT && !modals().some((m) => m.kind === "summon_reveal"); i++) c.simulate(FIXED_DT);
    const reveal = modals().find((m) => m.kind === "summon_reveal");
    expect(reveal?.summonId).toBe("mirror_knight");
    expect(reveal?.outcome?.kind).toBe("new");
    expect(c.profile.summons.collection.some((s) => s.defId === "mirror_knight")).toBe(true);
    // The victory card waits behind the scene.
    expect(modals().some((m) => m.kind === "boss_victory")).toBe(true);
  }, 60_000);
});

describe("auto-bind while away", () => {
  function farmer(): Profile {
    const p = createDefaultProfile();
    p.tutorial.finished = true;
    p.player.level = 120;
    p.player.statLevels = { attack: 300, maxHp: 300, attackSpeed: 30, critChance: 30, critDamage: 80, defense: 150 };
    p.progress.bestStage = 20;
    p.progress.currentStage = 20;
    p.progress.bossWins = 20;
    for (const id of ["husk_blade", "ashborn_bulwark", "veilshot"]) claimEssence(p, id);
    p.summons.firstSummonSeen = true;
    return p;
  }

  it("binds the repeats the sampled cycles left, never a new species, and rolls the same gear", () => {
    const off = farmer();
    const on = farmer();
    on.settings.autoBind = true;
    const owned = ownedSpecies(on).length;
    const a = applyOfflineProgress(off, 8 * 3600, 77)!;
    const b = applyOfflineProgress(on, 8 * 3600, 77)!;
    expect(a.binds).toBeUndefined();
    expect(b.binds, "elites left essences to bind").toBeDefined();
    expect(b.binds!.bound).toBeGreaterThan(0);
    expect(ownedSpecies(on).length, "a first bind is the player's").toBe(owned);
    expect(on.summons.totalAttempts).toBe(b.binds!.bound + b.binds!.refused);
    expect(b.essence).toBeGreaterThan(a.essence);
    expect(b.items.map((i) => i.templateId + i.rarity)).toEqual(a.items.map((i) => i.templateId + i.rarity));
    expect(b.gold).toBe(a.gold);
    expect(b.kills).toBe(a.kills);
  });
});
