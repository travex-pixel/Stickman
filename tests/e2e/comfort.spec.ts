import { expect, test, type Page } from "@playwright/test";
import { collectErrors, game, waitForGame } from "./helpers";

/** A finished warrior farming stage 12 with a shadow sworn (husk_blade), every technique known. */
async function farmer(page: Page): Promise<void> {
  await waitForGame(page);
  await game(page, `c => {
    const p = c.profile;
    p.tutorial.finished = true;
    p.player.level = 60;
    p.player.autoCast = true;
    p.progress.bestStage = 12;
    p.progress.currentStage = 12;
    // Every species the field drops is sworn (a new one's scene would hold the field), and every
    // signature skill found (a reveal's card would too). The Crownless King is kept for a first bind.
    p.summons.collection = ['husk_blade', 'ashborn_bulwark', 'banner_bearer', 'bastion', 'ember_acolyte', 'ember_herald', 'hollow_warden', 'rift_caller', 'tidestalker', 'veilshot', 'gravewalker'].map((defId, i) => ({ instanceId: 'x' + i, defId, level: 20, xp: 0, bond: 1, shards: 0, stars: 0, deployed: i === 0, recruitedAt: i + 1 }));
    const sigs = ['void_collapse', 'shadow_storm', 'death_parade', 'time_fracture', 'legion_awakening', 'abyssal_devourer', 'kings_judgement', 'sovereign_awakening'];
    p.player.signatures.discovered = sigs.slice();
    p.player.signatures.revealed = sigs.slice();
    p.summons.firstSummonSeen = true;
    p.player.techniques = ['blade_tempest', 'chain_hook', 'blood_pact'];
    c['commit']();
    c.startRun(12);
    for (let i = 0; i < 6; i++) c.closeModal();
  }`);
}

/** Essences of a sworn species waiting on the field, as elites leave them (one the field never drops itself). */
async function essences(page: Page, n: number, from = 70_000): Promise<void> {
  await game(page, `c => {
    for (let k = 0; k < ${n}; k++) {
      const id = ${from} + k;
      c.world.orbs.push({ id, summonId: 'gravewalker', enemyDefId: 'husk', pos: { x: 420 + k * 30, y: 300 }, remaining: 14, total: 14, claimed: false, isBoss: false, elite: true, attempts: 1 });
      c['processEvents']([{ type: 'essence_available', orbId: id, summonId: 'gravewalker', pos: { x: 420, y: 300 }, isBoss: false }]);
    }
  }`);
}

test.describe("late-game comfort", () => {
  test("Settings: damage numbers, auto-bind and the frame-rate readout", async ({ page }) => {
    const errors = collectErrors(page);
    await farmer(page);
    await page.getByTestId("menu-button").click();
    await expect(page.getByTestId("damage-numbers")).toBeVisible();
    await page.getByTestId("damage-numbers-big").click();
    expect(await game<string>(page, "c => c.profile.settings.damageNumbers")).toBe("big");
    await expect(page.getByTestId("damage-numbers-detail")).toContainText("biggest");
    await page.getByTestId("damage-numbers-off").click();
    expect(await game<string>(page, "c => c.profile.settings.damageNumbers")).toBe("off");
    await page.getByTestId("damage-numbers-all").click();
    const autoBind = page.getByTestId("setting-auto-bind");
    await expect(autoBind).toHaveAttribute("aria-checked", "false");
    await autoBind.click();
    await expect(autoBind).toHaveAttribute("aria-checked", "true");
    expect(await game<boolean>(page, "c => c.profile.settings.autoBind")).toBe(true);
    await autoBind.click();
    await expect(page.getByTestId("fps-readout")).toHaveCount(0);
    await page.getByTestId("setting-show-fps").click();
    expect(await game<boolean>(page, "c => c.profile.settings.showFps")).toBe(true);
    await page.getByTestId("settings-close").click();
    // The last second's average and the tier drawn, small, at the field's right edge.
    const readout = page.getByTestId("fps-readout");
    await expect(readout).toBeVisible();
    await expect(readout).toContainText(/\d+ fps/, { timeout: 5_000 });
    await expect(readout).toContainText(/full|balanced|performance/);
    const fps = Number(await readout.getAttribute("data-fps"));
    expect(fps).toBeGreaterThan(0);
    const box = (await readout.boundingBox())!;
    const vw = page.viewportSize()!.width;
    expect(box.x + box.width).toBeLessThanOrEqual(vw);
    expect(box.width, "small").toBeLessThan(90);
    // Nothing it covers: the army row, the abilities and the news line are elsewhere.
    for (const id of ["summon-strip", "ability-ultimate", "auto-toggle"]) {
      const b = await page.getByTestId(id).boundingBox();
      if (!b) continue;
      const overlap = box.x < b.x + b.width && b.x < box.x + box.width && box.y < b.y + b.height && b.y < box.y + box.height;
      expect(overlap, `the readout sits on ${id}`).toBe(false);
    }
    // Saved: it is there after a reload.
    await page.waitForTimeout(600);
    await page.reload();
    await page.waitForFunction(() => Boolean((window as unknown as { __ASCEND__?: { world: unknown } }).__ASCEND__?.world));
    await expect(page.getByTestId("fps-readout")).toBeVisible({ timeout: 20_000 });
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("auto-bind: offered once at three waiting essences, then repeats bind quietly with one summary line", async ({ page }) => {
    const errors = collectErrors(page);
    await farmer(page);
    await essences(page, 3);
    const offer = page.getByTestId("auto-bind-offer");
    await expect(offer).toBeVisible();
    await expect(page.getByTestId("claim-essence")).toContainText(/\+[2-9]/);
    await game(page, "c => { c['rng'].next = () => 0; }");
    await offer.click();
    expect(await game<boolean>(page, "c => c.profile.settings.autoBind")).toBe(true);
    await expect(offer).toHaveCount(0);
    // The three bind on their own, with no reveal: shards, and one line that sums them up. (The
    // fight's clock runs slower than real time under a software renderer: generous waits.)
    await expect.poll(() => game<number>(page, "c => c.profile.summons.collection.find((s) => s.defId === 'gravewalker').shards"), { timeout: 40_000 }).toBe(3);
    expect(await game<string | null>(page, "c => c.uiStore.get().modal?.kind ?? null")).toBeNull();
    await expect(page.getByTestId("event-pill").filter({ hasText: "Auto-bind:" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("event-pill").filter({ hasText: "Auto-bind:" })).toContainText(/[3-9] bound/);
    // The offer never comes back, even with auto-bind off again.
    await game(page, "c => { c.updateSettings({ autoBind: false }); }");
    await essences(page, 4, 71_000);
    await page.waitForTimeout(600);
    await expect(offer).toHaveCount(0);
    expect(await game<number>(page, "c => c.profile.tutorial.tipsSeen['offer:autobind']")).toBe(1);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("auto-bind keeps a new species' scene", async ({ page }) => {
    await farmer(page);
    await game(page, "c => { c.updateSettings({ autoBind: true }); c['rng'].next = () => 0; c.world.orbs.push({ id: 72000, summonId: 'crownless_king', enemyDefId: 'crownless_king', pos: { x: 420, y: 300 }, remaining: 14, total: 14, claimed: false, isBoss: false, elite: true, attempts: 1 }); }");
    await expect(page.getByTestId("modal-summon_reveal")).toBeVisible({ timeout: 30_000 });
    expect(await game<string>(page, "c => c.uiStore.get().modal.outcome.kind")).toBe("new");
  });

  test("an unchosen weapon path: a card in Skills, a one-time dot, the Next line, and a sheet that says it is permanent", async ({ page }) => {
    const errors = collectErrors(page);
    await farmer(page);
    await game(page, "c => { const p = c.profile; p.player.level = 570; p.ascension.count = 1; p.skills.unlocked = ['p1', 'p2', 'p3']; p.player.statLevels.attack = 30; c['commit'](); }");
    await expect(page.getByTestId("tab-dot-skills")).toBeVisible();
    await page.getByTestId("tab-hero").click();
    const next = page.getByTestId("next-goal");
    if (await next.isVisible()) await expect(next).toContainText("Choose your weapon path");
    await page.getByTestId("tab-skills").click();
    await page.getByTestId("branch-power").click();
    const card = page.getByTestId("weapon-path-card");
    await expect(card).toBeVisible();
    // Opened once, the tab's dot has said its news.
    await page.getByTestId("tab-hero").click();
    await expect(page.getByTestId("tab-dot-skills")).toHaveCount(0);
    await page.getByTestId("tab-skills").click();
    await card.click();
    await expect(page.getByTestId("path-permanent")).toContainText("permanent");
    for (const id of ["stormblade", "infernal", "voidfang"]) await expect(page.getByTestId(`path-effect-${id}`)).not.toBeEmpty();
    // A tap reads a path; it takes nothing.
    await page.getByTestId("path-infernal").click();
    expect(await game<string>(page, "c => c.profile.player.weaponPath")).toBe("none");
    const confirm = page.getByTestId("path-confirm");
    await expect(confirm).toContainText("Infernal");
    const b = (await confirm.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(1400);
    await page.mouse.up();
    await expect.poll(() => game<string>(page, "c => c.profile.player.weaponPath")).toBe("infernal");
    await expect(card).toHaveCount(0);
    await expect(page.getByTestId("weapon-path-button")).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });
});
