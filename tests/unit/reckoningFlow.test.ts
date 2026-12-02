import { describe, expect, it } from "vitest";
import { FIXED_DT, type World } from "@/game/engine/World";
import type { Profile } from "@/game/progression/profile";
import type { GameEvent } from "@/game/engine/events";
import { RECKONING_TIER_DEFS } from "@/game/data/monarch";
import { RECKONING_STAGE } from "@/game/bosses/reckoning";
import { reckoningViews } from "@/game/progression/monarch";

type Modal = { kind: string; mode?: string; success?: boolean; reckoning?: { won: boolean; crowns: number; seconds: number; best: number; keySpent: boolean; unlocked: number | null; tier: number } } | null;

async function controller() {
  const { GameController } = await import("@/game/GameController");
  const c = new GameController() as unknown as {
    profile: Profile;
    world: World;
    startRun(stage: number, mode?: string): void;
    simulate(dt: number): void;
    startReckoning(sov: string, tier: number): boolean;
    returnToCampaign(): void;
    closeModal(): void;
    refreshKeys(now?: Date): void;
    uiStore: { get(): { modal: Modal } };
    modalQueue: Modal[];
  };
  const p = c.profile;
  p.tutorial.finished = true;
  p.player.level = 600;
  p.player.statLevels = { attack: 900, maxHp: 900, attackSpeed: 40, critChance: 60, critDamage: 400, defense: 600 };
  p.summons.firstSummonSeen = true;
  p.summons.totalAttempts = 40;
  p.progress.bestStage = 70;
  p.progress.currentStage = 70;
  // An army of the simulator's kind fielded, and the Mirror Knight bound on the bench.
  for (const [i, d] of ["bastion", "ashborn_bulwark", "gravewalker", "rift_caller", "hollow_warden"].entries()) p.summons.collection.push({ instanceId: `a${i}`, defId: d, level: 40, xp: 0, bond: 10, shards: 0, stars: 3, deployed: true, recruitedAt: 1 });
  p.summons.collection.push({ instanceId: "mk1", defId: "mirror_knight", level: 40, xp: 0, bond: 10, shards: 0, stars: 3, deployed: false, recruitedAt: 1 });
  p.skills.unlocked = ["c1", "c2", "c3"];
  p.player.rank = 5;
  p.player.autoCast = true;
  // Arts at rank V, as a warrior who binds Sovereigns has them.
  p.player.abilityRanks = { arc_slash: 4, thunder_strike: 4, void_nova: 4, soul_burst: 4, ascendant_fury: 4 };
  c.refreshKeys();
  c.startRun(70, "campaign");
  return c;
}
type C = Awaited<ReturnType<typeof controller>>;
const modals = (c: C) => [c.uiStore.get().modal, ...c.modalQueue].filter(Boolean) as NonNullable<Modal>[];
const result = (c: C) => modals(c).find((m) => m.kind === "mode_result" && m.mode === "reckoning");

/**
 * Steps the controller until `done`, collecting what the World sent. `mild`: the Sovereign's blows are
 * blunted (this synthetic warrior has none of a real one's sustain; the fights' balance is measured on
 * real saves, DESIGN.md "The Monarch update"): the flow is what is tested here.
 */
function until(c: C, done: () => boolean, seconds: number, log: GameEvent[] = [], mild = false): GameEvent[] {
  for (let i = 0; i < seconds / FIXED_DT && !done(); i++) {
    const w = c.world;
    if (mild && w.boss) w.boss.stats.attack = 1;
    const drain = w.drainEvents.bind(w);
    // Peek at the batch the controller is about to process.
    w.drainEvents = () => {
      const evs = drain();
      log.push(...evs);
      return evs;
    };
    c.simulate(FIXED_DT);
    w.drainEvents = drain;
  }
  return log;
}

describe("a Reckoning, through the controller", () => {
  it("first clear pays its Crowns without a key, opens the next tier, records the best; a repeat clear spends a key; a loss costs nothing and is never retried", async () => {
    const c = await controller();
    const p = c.profile;
    const keys = p.modes.keys.reckoning;
    expect(keys).toBe(3);
    // Tier II is shut until tier I is cleared; an unbound Sovereign is shut.
    expect(c.startReckoning("mirror_knight", 2)).toBe(false);
    expect(c.startReckoning("storm_titan", 1)).toBe(false);
    expect(c.world.mode).toBe("campaign");

    expect(c.startReckoning("mirror_knight", 1)).toBe(true);
    expect(c.world.mode).toBe("reckoning");
    expect(c.world.stage).toBe(RECKONING_STAGE.mirror_knight);
    const log = until(c, () => !!result(c), 400, [], true);
    const start = log.find((e) => e.type === "reckoning_start");
    expect(start).toEqual({ type: "reckoning_start", defId: "mirror_knight", tier: 1 });
    // The boss's own intro follows, and it is the Sovereign, scaled to the warrior (not the stage).
    expect(log.findIndex((e) => e.type === "boss_intro")).toBeGreaterThan(log.indexOf(start!));
    expect(log.find((e) => e.type === "boss_intro")).toMatchObject({ defId: "mirror_knight" });
    const end = log.find((e): e is Extract<GameEvent, { type: "reckoning_end" }> => e.type === "reckoning_end")!;
    expect(end).toMatchObject({ defId: "mirror_knight", tier: 1, won: true, crowns: RECKONING_TIER_DEFS[1].firstClearCrowns });
    expect(end.seconds).toBeGreaterThan(10);
    // No essence to BIND and no loot: a Reckoning pays Crowns.
    expect(log.some((e) => e.type === "essence_available")).toBe(false);
    expect(log.some((e) => e.type === "loot")).toBe(false);
    const r = result(c)!;
    expect(r.success).toBe(true);
    expect(r.reckoning).toMatchObject({ won: true, tier: 1, crowns: RECKONING_TIER_DEFS[1].firstClearCrowns, keySpent: false, unlocked: 2 });
    expect(r.reckoning!.seconds).toBe(end.seconds);
    expect(p.player.crowns).toBe(RECKONING_TIER_DEFS[1].firstClearCrowns);
    expect(p.modes.keys.reckoning).toBe(keys);
    expect(p.modes.reckoning.mirror_knight.cleared).toBe(1);
    expect(p.modes.reckoning.mirror_knight.best[0]).toBe(end.seconds);
    expect(p.progress.bestStage).toBe(70);
    const view = reckoningViews(p).find((v) => v.sovereign === "mirror_knight")!;
    expect(view.tiers[1]!.open.ok).toBe(true);
    expect(view.tiers[0]!.crowns).toBe(RECKONING_TIER_DEFS[1].repeatCrowns);

    // Back to farming; a repeat of tier I spends one key, on the win, and pays the repeat reward.
    c.returnToCampaign();
    expect(c.world.mode).toBe("campaign");
    expect(c.startReckoning("mirror_knight", 1)).toBe(true);
    expect(p.modes.keys.reckoning, "the key is spent on the clear, not on the start").toBe(keys);
    until(c, () => !!result(c), 400, [], true);
    expect(result(c)!.reckoning).toMatchObject({ won: true, keySpent: true, crowns: RECKONING_TIER_DEFS[1].repeatCrowns, unlocked: null });
    expect(p.modes.keys.reckoning).toBe(keys - 1);
    expect(p.player.crowns).toBe(RECKONING_TIER_DEFS[1].firstClearCrowns + RECKONING_TIER_DEFS[1].repeatCrowns);
    expect(p.modes.reckoning.mirror_knight.best[0]).toBeLessThanOrEqual(end.seconds);

    // A loss: the warrior falls. Nothing is paid or spent, and nothing starts again on its own.
    c.returnToCampaign();
    expect(c.startReckoning("mirror_knight", 2)).toBe(true);
    const lost: GameEvent[] = [];
    until(c, () => c.world.phase === "boss", 20, lost);
    c.world.applyRawDamage(c.world.player, c.world.player.stats.maxHp * 10, "void", c.world.boss!.id, false);
    until(c, () => !!result(c), 5, lost);
    expect(lost.find((e) => e.type === "reckoning_end")).toMatchObject({ won: false, crowns: 0, tier: 2 });
    expect(result(c)!.reckoning).toMatchObject({ won: false, crowns: 0, keySpent: false });
    expect(p.modes.reckoning.mirror_knight.cleared).toBe(1);
    expect(p.modes.keys.reckoning).toBe(keys - 1);
    const crowns = p.player.crowns;
    until(c, () => false, 30);
    expect(c.world.mode, "never retried").toBe("reckoning");
    expect(c.world.phase).toBe("defeat");
    expect(p.player.crowns).toBe(crowns);
    c.returnToCampaign();
    expect(c.world.mode).toBe("campaign");
  }, 120_000);

  it("refuses a repeat with no keys left, and while the warrior is down", async () => {
    const c = await controller();
    const p = c.profile;
    p.modes.reckoning.mirror_knight.cleared = 1;
    p.modes.keys.reckoning = 0;
    expect(c.startReckoning("mirror_knight", 1)).toBe(false);
    // A first clear needs none.
    expect(c.startReckoning("mirror_knight", 2)).toBe(true);
    expect(c.world.reckoning).toMatchObject({ sovereign: "mirror_knight", tier: 2, crowns: RECKONING_TIER_DEFS[2].firstClearCrowns });
  });
});
