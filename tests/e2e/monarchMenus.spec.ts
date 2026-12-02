import { expect, test, type Page } from "@playwright/test";
import { collectErrors, game, waitForGame } from "./helpers";

/**
 * The Monarch update's menus, played with taps and holds on a synthetic veteran: the Reckonings (the
 * Rift's row, the list, a tier's card, FIGHT, the result card and its Crowns), crowning a shadow in
 * Army, awakening the weapon path in Skills, Buy max in Hero and Enhance all in Gear.
 */
const SETUP = `c => {
  const p = c.profile;
  p.tutorial.finished = true;
  p.player.level = 600;
  p.player.autoCast = true;
  p.player.rank = 5;
  p.skills.unlocked = ['c1', 'c2', 'c3'];
  p.player.weaponPath = 'stormblade';
  p.player.statLevels = { attack: 900, maxHp: 900, attackSpeed: 40, critChance: 60, critDamage: 400, defense: 600 };
  p.player.abilityRanks = { arc_slash: 4, thunder_strike: 4, void_nova: 4, soul_burst: 4, ascendant_fury: 4 };
  p.summons.firstSummonSeen = true;
  p.summons.totalAttempts = 40;
  p.summons.collection = ['bastion', 'ashborn_bulwark', 'hollow_warden', 'rift_caller', 'mirror_knight'].map((d, i) => ({ instanceId: 'r' + i, defId: d, level: 40, xp: 0, bond: 10, shards: 0, stars: 5, deployed: true, recruitedAt: 1 + i }));
  const t = { weapon: 'warden_cleaver', helm: 'hollow_visage', chest: 'ashplate', gloves: 'grip_of_the_deep', boots: 'greaves_of_the_verge', relic: 'essence_locket' };
  const stat = { weapon: 'attack', helm: 'maxHp', chest: 'maxHp', gloves: 'attackSpeed', boots: 'defense', relic: 'critChance' };
  p.equipment.inventory = Object.keys(t).map((slot, i) => ({ uid: 'g' + i, templateId: t[slot], slot, rarity: 'legendary', level: 1, mainStat: stat[slot], mainValue: stat[slot] === 'attackSpeed' || stat[slot] === 'critChance' ? 0.02 : 120, substats: [] }));
  p.equipment.equipped = Object.fromEntries(p.equipment.inventory.map((i) => [i.slot, i.uid]));
  p.progress.bestStage = 70;
  p.progress.currentStage = 70;
  p.player.crowns = 0;
  p.player.riftCores = 20;
  p.player.gold = 0;
  p.settings.battleSpeed = 2;
  c.refreshKeys();
  c['commit']();
  c.startRun(70);
}`;

/** Press and hold a control (a HoldConfirm) until it fires. */
async function hold(page: Page, testId: string, ms = 1400): Promise<void> {
  const box = (await page.getByTestId(testId).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

/** Cards the fight left waiting (a technique learned, a perk) are not under test here: set them aside. */
async function clearCards(page: Page): Promise<void> {
  await game(page, "c => { for (let i = 0; i < 8 && c.uiStore.get().modal; i++) c.closeModal(); }");
  await page.waitForTimeout(400);
}

/** Wait for a sheet to finish sliding in. */
async function settled(page: Page, modal: string): Promise<void> {
  await page.waitForFunction(
    (m) => {
      const sheet = document.querySelector(`[data-testid=${m}] .panel-surface`);
      if (!sheet) return false;
      const t = getComputedStyle(sheet).transform;
      return t === "none" || t === "matrix(1, 0, 0, 1, 0, 0)";
    },
    modal,
    { timeout: 15_000 },
  );
}

test("Reckonings, crowning, awakening, Buy max and Enhance all, by hand", async ({ page }) => {
  test.setTimeout(600_000);
  const errors = collectErrors(page);
  await waitForGame(page);
  await game(page, SETUP);

  // --- Reckonings: the Rift's row opens the list; a tier opens its card; only FIGHT starts it.
  await page.getByTestId("tab-rift").click();
  const row = page.getByTestId("mode-reckoning");
  await expect(row).toBeVisible();
  await expect(row).toContainText("Reckoning");
  await expect(row).toContainText("3 left");
  await row.click();
  await expect(page.getByTestId("modal-reckoning_pick")).toBeVisible();
  // Crowns show in the top bar while the Reckonings are open.
  await expect(page.getByTestId("crowns")).toHaveText("0");
  await expect(page.getByTestId("reckoning-mirror_knight")).toHaveAttribute("data-bound", "true");
  await expect(page.getByTestId("reckoning-storm_titan-status")).toHaveText("Beat stage 75 and bind the Storm Titan");
  await expect(page.getByTestId("reckoning-mirror_knight-1")).toHaveAttribute("data-open", "true");
  await expect(page.getByTestId("reckoning-mirror_knight-2")).toContainText("Clear I first");
  await expect(page.getByTestId("reckoning-storm_titan-1")).toBeDisabled();
  await page.getByTestId("reckoning-mirror_knight-1").click();
  await expect(page.getByTestId("modal-reckoning_ready")).toBeVisible();
  await settled(page, "modal-reckoning_ready");
  await expect(page.getByTestId("reckoning-stagger")).toHaveText("Answer a mechanic and it staggers: ×1.75 damage for 3 s.");
  await expect(page.getByTestId("reckoning-key")).toContainText("no key");
  await expect(page.getByTestId("boss-mechanics").locator("[data-testid^=boss-mechanic-]")).toHaveCount(3);
  await expect(page.getByTestId("reckoning-pays")).toContainText("6 Crowns");
  // Opening the card started nothing.
  expect(await game<string>(page, "c => c.world.mode")).toBe("campaign");
  await page.getByTestId("reckoning-fight").click();
  await expect.poll(() => game<string>(page, "c => c.world.mode")).toBe("reckoning");
  await expect(page.getByTestId("reckoning-label")).toBeVisible();
  // The quest pill steps aside as in a boss fight; Retreat is there instead.
  await expect(page.getByTestId("mode-leave")).toBeVisible();
  await expect(page.locator("[data-guide=quest-claim]")).toHaveCount(0);

  // The fight runs on AUTO; a loaded machine draws few frames, so the test steps the controller too.
  await expect
    .poll(() => game<boolean>(page, "c => { for (let i = 0; i < 900 && !c.uiStore.get().modal; i++) c.simulate(1 / 60); return c.uiStore.get().modal?.kind === 'mode_result'; }"), { timeout: 240_000, intervals: [100] })
    .toBe(true);
  await expect(page.getByTestId("modal-mode_result")).toBeVisible();
  await expect(page.locator("#mode-result-title")).toContainText(/reckoned/i);
  await expect(page.getByTestId("mode-result")).toContainText("+6");
  await expect(page.getByTestId("reckoning-result-key")).toContainText("no key spent");
  await expect(page.getByTestId("mode-again")).toContainText("Next: Reckoning II");
  expect(await game<number>(page, "c => c.profile.player.crowns")).toBe(6);
  await expect(page.getByTestId("crowns")).toHaveText("6");
  // Never retried on its own: the card waits.
  await page.waitForTimeout(1500);
  expect(await game<number>(page, "c => c.world.reckoning.tier")).toBe(1);
  await page.getByTestId("mode-return").click();
  await expect.poll(() => game<string>(page, "c => c.world.mode")).toBe("campaign");

  // --- Crowning: the Knight's card in Army, a hold, and the crown pips fill.
  await clearCards(page);
  // From here the field stands still, so gold and cores earned in the background never blur a count.
  await game(page, "c => { c.world.update = () => {}; }");
  await game(page, "c => { c.profile.player.crowns = 10; c['commit'](); }");
  await page.getByTestId("tab-summons").click();
  await page.getByTestId("summon-card-mirror_knight").click();
  await expect(page.getByTestId("shadow-crown-pips")).toHaveAttribute("data-crown", "0");
  await expect(page.getByTestId("crown-button")).toContainText("10");
  await page.getByTestId("crown-button").click();
  await expect(page.getByTestId("modal-crown")).toBeVisible();
  await settled(page, "modal-crown");
  await expect(page.getByTestId("crown-ability")).toContainText("Hall of Blades");
  await expect(page.getByTestId("legion-strike-state")).toHaveText("Not in play");
  // A tap is not enough: Crowns are spent on a hold.
  await page.getByTestId("crown-confirm").click();
  expect(await game<number>(page, "c => c.profile.player.crowns")).toBe(10);
  await hold(page, "crown-confirm");
  await expect.poll(() => game<number>(page, "c => c.profile.summons.collection.find((s) => s.defId === 'mirror_knight').crown ?? 0")).toBe(1);
  expect(await game<number>(page, "c => c.profile.player.crowns")).toBe(0);
  await expect(page.getByTestId("crown-pips")).toHaveAttribute("data-crown", "1");
  await expect(page.getByTestId("legion-strike-state")).toContainText("In play");
  await expect(page.getByTestId("crown-confirm")).toContainText("Needs 18 Crowns");
  await page.getByTestId("crown-close").click();
  await expect(page.getByTestId("shadow-crown-pips")).toHaveAttribute("data-crown", "1");
  await clearCards(page);

  // --- Awakening: the card at the head of the seals, a hold, rank I.
  await page.getByTestId("tab-skills").click();
  await page.getByTestId("branch-power").click();
  const card = page.getByTestId("awakening-card-button");
  await expect(card).toHaveAttribute("data-rank", "0");
  await expect(card).toHaveAttribute("data-ready", "true");
  await card.click();
  await expect(page.getByTestId("modal-awakening")).toBeVisible();
  await settled(page, "modal-awakening");
  await expect(page.getByTestId("awakening-pairing")).toContainText("Shadow Storm");
  const cores = await game<number>(page, "c => c.profile.player.riftCores");
  await hold(page, "awaken-confirm");
  await expect.poll(() => game<number>(page, "c => c.profile.player.awakening.stormblade")).toBe(1);
  expect(await game<number>(page, "c => c.profile.player.riftCores")).toBe(cores - 6);
  await expect(page.getByTestId("awakening-pips")).toHaveAttribute("data-rank", "1");
  await page.getByTestId("awakening-close").click();
  await expect(card).toHaveAttribute("data-rank", "1");
  await clearCards(page);

  // --- Buy max: one tap buys what holding would, and the cell said how much first.
  await game(page, "c => { c.profile.player.gold = 5e6; c.profile.player.statLevels.maxHp = 120; c['commit'](); }");
  await page.getByTestId("tab-hero").click();
  await page.getByTestId("buy-mode").click();
  await expect(page.getByTestId("buy-mode")).toHaveAttribute("data-mode", "max");
  const cell = page.getByTestId("upgrade-maxHp");
  const levels = Number(await cell.getAttribute("data-max-levels"));
  const cost = Number(await cell.getAttribute("data-max-cost"));
  expect(levels).toBeGreaterThan(5);
  await expect(page.getByTestId("stat-level-maxHp")).toHaveText(`+${levels} · Lv ${120 + levels}`);
  await cell.click();
  await expect.poll(() => game<number>(page, "c => c.profile.player.statLevels.maxHp")).toBe(120 + levels);
  expect(await game<number>(page, "c => c.profile.player.gold")).toBe(5e6 - cost);
  // Back to one at a time: the hold is still there.
  await page.getByTestId("buy-mode").click();
  await expect(page.getByTestId("buy-mode")).toHaveAttribute("data-mode", "one");

  // --- Enhance all: every worn piece, cheapest first, in one tap.
  await game(page, "c => { c.profile.player.gold = 3e5; c['commit'](); }");
  await page.getByTestId("tab-gear").click();
  await page.getByTestId("gear-view-worn").click();
  const enhance = page.getByTestId("enhance-all");
  const eLevels = Number(await enhance.getAttribute("data-levels"));
  const eCost = Number(await enhance.getAttribute("data-cost"));
  expect(eLevels).toBeGreaterThan(20);
  await enhance.click();
  await expect.poll(() => game<number>(page, "c => c.profile.equipment.inventory.reduce((a, i) => a + i.level - 1, 0)")).toBe(eLevels);
  expect(await game<number>(page, "c => c.profile.player.gold")).toBe(3e5 - eCost);

  // --- The Power sheet: crowned shadows and awakening, each leading to its panel.
  await page.getByTestId("tab-hero").click();
  await page.getByTestId("power-button").click();
  await expect(page.getByTestId("power-row-crowned")).toBeVisible();
  await expect(page.getByTestId("power-row-awakening")).toContainText("Tempest Awakened rank 1");
  await page.getByTestId("power-row-crowned").click();
  await expect.poll(() => game<string>(page, "c => c.uiStore.get().panel")).toBe("summons");

  expect(errors).toEqual([]);
});
