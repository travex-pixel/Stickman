import { expect, test } from "@playwright/test";
import { collectErrors, game, waitForGame } from "./helpers";

/**
 * A Reckoning, played: a strong synthetic warrior with the Mirror Knight bound and fielded (a mirror
 * match) starts tier I through the controller, fights it in the Knight's arena on AUTO (its rules
 * untouched), wins, and is paid on the result card; then back to farming.
 */
const SETUP = `c => {
  const p = c.profile;
  p.tutorial.finished = true;
  p.player.level = 600;
  p.player.autoCast = true;
  p.player.rank = 5;
  p.skills.unlocked = ['c1', 'c2', 'c3'];
  p.player.statLevels = { attack: 900, maxHp: 900, attackSpeed: 40, critChance: 60, critDamage: 400, defense: 600 };
  p.player.abilityRanks = { arc_slash: 4, thunder_strike: 4, void_nova: 4, soul_burst: 4, ascendant_fury: 4 };
  p.summons.firstSummonSeen = true;
  p.summons.totalAttempts = 40;
  p.summons.collection = ['bastion', 'ashborn_bulwark', 'hollow_warden', 'rift_caller', 'mirror_knight'].map((d, i) => ({ instanceId: 'r' + i, defId: d, level: 40, xp: 0, bond: 10, shards: 0, stars: 5, deployed: true, recruitedAt: 1 + i }));
  p.progress.bestStage = 70;
  p.progress.currentStage = 70;
  p.settings.battleSpeed = 2;
  c.refreshKeys();
  c['commit']();
  c.startRun(70);
  const w = window;
  w.__rk = [];
  const proto = Object.getPrototypeOf(c.world);
  if (!proto.__rkTap) {
    const drain = proto.drainEvents;
    proto.drainEvents = function () {
      const out = drain.call(this);
      for (const e of out) if (e.type === 'reckoning_start' || e.type === 'reckoning_end' || e.type === 'boss_stagger' || e.type === 'boss_intro' || e.type === 'boss_phase' || e.type === 'essence_available') w.__rk.push(e);
      return out;
    };
    proto.__rkTap = true;
  }
}`;

type Ev = { type: string; defId?: string; tier?: number; won?: boolean; crowns?: number; seconds?: number; mech?: string; duration?: number };

test("a Reckoning: started through the controller, fought in the Sovereign's arena, won, and paid in Crowns", async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await waitForGame(page);
  await game(page, SETUP);

  expect(await game<boolean>(page, "c => c.startReckoning('mirror_knight', 2)")).toBe(false);
  expect(await game<boolean>(page, "c => c.startReckoning('mirror_knight', 1)")).toBe(true);
  expect(await game<string>(page, "c => c.world.mode")).toBe("reckoning");
  await expect(page.getByTestId("boss-bar")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => game<string | null>(page, "c => c.world.boss ? c.world.boss.defId : null"), { timeout: 30_000 }).toBe("mirror_knight");
  // The renderer stages it in the Knight's own arena (keyed off the boss).
  expect(await game<string | null>(page, "c => c.renderer.background?.arena ?? null")).toBe("mirror_hall");

  // The fight runs on its own; on a loaded machine the page draws a few frames a second, so the test
  // also steps the controller itself (the same simulate the loop calls), until the result card is up.
  await expect
    .poll(() => game<boolean>(page, "c => { for (let i = 0; i < 900 && !c.uiStore.get().modal; i++) c.simulate(1 / 60); return !!c.uiStore.get().modal; }"), { timeout: 240_000, intervals: [100] })
    .toBe(true);
  await expect(page.getByTestId("modal-mode_result")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#mode-result-title")).toContainText(/reckoned/i);
  const evs = await game<Ev[]>(page, "c => window.__rk");
  expect(evs[0]).toMatchObject({ type: "reckoning_start", defId: "mirror_knight", tier: 1 });
  expect(evs.some((e) => e.type === "boss_intro" && e.defId === "mirror_knight")).toBe(true);
  expect(evs.some((e) => e.type === "boss_phase")).toBe(true);
  expect(evs.some((e) => e.type === "essence_available")).toBe(false);
  const end = evs.find((e) => e.type === "reckoning_end")!;
  expect(end).toMatchObject({ won: true, crowns: 6, tier: 1, defId: "mirror_knight" });
  const staggers = evs.filter((e) => e.type === "boss_stagger");
  console.log(`tier I won in ${end.seconds} s with ${staggers.length} staggers (${staggers.map((s) => s.mech).join(", ")})`);

  expect(await game<number>(page, "c => c.profile.player.crowns")).toBe(6);
  expect(await game<number>(page, "c => c.profile.modes.reckoning.mirror_knight.cleared")).toBe(1);
  expect(await game<number>(page, "c => c.profile.modes.reckoning.mirror_knight.best[0]")).toBe(end.seconds);
  expect(await game<number>(page, "c => c.profile.modes.keys.reckoning")).toBe(3);
  expect(await game<number>(page, "c => c.profile.progress.bestStage")).toBe(70);

  await page.getByTestId("mode-return").click();
  await expect.poll(() => game<string>(page, "c => c.world.mode")).toBe("campaign");
  expect(await game<string | null>(page, "c => c.renderer.background?.arena ?? null")).toBeNull();
  expect(errors).toEqual([]);
});
