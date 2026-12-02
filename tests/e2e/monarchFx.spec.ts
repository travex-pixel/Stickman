import { expect, test } from "@playwright/test";
import { collectErrors, game, waitForGame } from "./helpers";

/**
 * The Monarch update on the battlefield, from a real fight: a strong warrior with an awakened
 * Stormblade and a crowned army (the Knight, the Titan and the Queen crowned, the Queen's Reckoning
 * under way) fights on AUTO. The renderer titles the Reckoning, stages a stagger, the crowned
 * abilities, a Legion Strike and the path's sky bolts, dresses the crowned shadows in their crowned
 * form and the warrior's blade in the path's colour, without a page error; reduced effects stages
 * the calmer version and flashes nothing.
 */
const SETUP = (reduced: boolean) => `c => {
  const p = c.profile;
  p.tutorial.finished = true;
  p.player.level = 600;
  p.player.autoCast = true;
  p.player.rank = 5;
  p.skills.unlocked = ['c1', 'c2', 'c3'];
  p.player.statLevels = { attack: 900, maxHp: 900, attackSpeed: 40, critChance: 60, critDamage: 400, defense: 600 };
  p.player.abilityRanks = { arc_slash: 4, thunder_strike: 4, void_nova: 4, soul_burst: 4, ascendant_fury: 4 };
  p.player.weaponPath = 'stormblade';
  p.player.awakening = { stormblade: 5, infernal: 0, voidfang: 0 };
  p.summons.firstSummonSeen = true;
  p.summons.totalAttempts = 40;
  const crowns = { mirror_knight: 3, storm_titan: 2, void_queen: 1 };
  p.summons.collection = ['mirror_knight', 'storm_titan', 'void_queen', 'bastion', 'hollow_warden'].map((d, i) => ({ instanceId: 'm' + i, defId: d, level: 60, xp: 0, bond: 10, shards: 0, stars: 5, deployed: true, recruitedAt: 1 + i, ...(crowns[d] ? { crown: crowns[d] } : {}) }));
  p.progress.bestStage = 70;
  p.progress.currentStage = 70;
  p.settings.battleSpeed = 2;
  p.settings.reducedEffects = ${reduced};
  c.refreshKeys();
  c['commit']();
  c.renderer.setReducedEffects(${reduced});
  c.startRun(70);
}`;

/** Step the fight (the controller's own simulate, as the loop calls it) until the renderer has staged each moment. */
const STEP = `c => {
  for (let i = 0; i < 900; i++) {
    const m = c.renderer.monarch.counters;
    if (m.staggers > 0 && m.crowns > 0 && m.legions > 0 && m.procs > 0) break;
    const p = c.world.player;
    if (!p.dead && p.hp < p.stats.maxHp * 0.5) p.hp = p.stats.maxHp * 0.5;
    const b = c.world.boss;
    if (b && !b.dead && b.hp < b.stats.maxHp * 0.3) b.hp = b.stats.maxHp * 0.3;
    c.simulate(1 / 60);
    if (i % 4 === 0) c.render(1, 1 / 15);
  }
  const m = c.renderer.monarch.counters;
  return { staggers: m.staggers, crowns: m.crowns, legions: m.legions, procs: m.procs, titles: m.titles, legionImages: m.legionImages, blows: m.blows, flashes: m.flashes, mode: c.world.mode };
}`;

type Counters = { staggers: number; crowns: number; legions: number; procs: number; titles: number; legionImages: number; blows: number; flashes: number; mode: string };

for (const reduced of [false, true]) {
  test(`a Reckoning with a crowned army and an awakened path: stagger, crowned abilities, Legion Strike, sky bolts${reduced ? " (reduced effects)" : ""}`, async ({ page }) => {
    test.setTimeout(300_000);
    const errors = collectErrors(page);
    await waitForGame(page);
    await game(page, SETUP(reduced));
    expect(await game<boolean>(page, "c => c.startReckoning('void_queen', 1)")).toBe(true);
    await expect.poll(() => game<string | null>(page, "c => c.world.boss ? c.world.boss.defId : null"), { timeout: 30_000 }).toBe("void_queen");
    // The title came with the boss; the crowned shadows wear their crowned form; his blade is the storm's.
    await expect.poll(() => game<number>(page, "c => c.renderer.monarch.counters.titles"), { timeout: 30_000 }).toBe(1);
    const crowned = await game<number[]>(page, "c => [...c.world.entities.values()].filter(e => e.kind === 'summon' && !e.summon?.temporary).map(e => c.renderer.views.get(e.id)?.rig.crownLevel ?? -1)");
    expect(crowned.filter((n) => n > 0).sort()).toEqual([1, 2, 3]);
    expect(await game<number>(page, "c => c.renderer.monarch.bladeSparks")).toBe(0x9ee6ff);

    await expect
      .poll(
        async () => {
          const last = await game<Counters>(page, STEP);
          return last.staggers > 0 && last.crowns > 0 && last.legions > 0 && last.procs > 0;
        },
        { timeout: 240_000, intervals: [100] },
      )
      .toBe(true);
    // A few more frames: the Legion's images arrive a breath after its blink.
    const c = await game<Counters>(page, "c => { for (let i = 0; i < 30; i++) { c.simulate(1 / 60); c.render(1, 1 / 60); } const m = c.renderer.monarch.counters; return { ...m, mode: c.world.mode }; }");
    console.log(JSON.stringify(c));
    expect(c.legionImages).toBeGreaterThan(0);
    expect(c.blows).toBeGreaterThan(0);
    if (reduced) expect(c.flashes).toBe(0);
    else expect(c.flashes).toBeGreaterThan(0);
    // Frames keep drawing through all of it.
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
  });
}
