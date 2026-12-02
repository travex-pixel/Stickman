import { describe, expect, it } from "vitest";
import { FIXED_DT, type World } from "@/game/engine/World";
import { createDefaultProfile, type Profile } from "@/game/progression/profile";
import { TIP_SEEN_LIMIT } from "@/game/data/monarch";
import { retireTip, takeTip, tipOpen, tipSeenCount } from "@/game/progression/tips";
import { openReadinessTips, readinessTips } from "@/game/progression/readiness";

describe("repeatable tips", () => {
  it("count each showing and stop at the limit", () => {
    const p = createDefaultProfile();
    for (let i = 0; i < TIP_SEEN_LIMIT; i++) expect(takeTip(p, "elite:armored")).toBe(true);
    expect(tipSeenCount(p, "elite:armored")).toBe(TIP_SEEN_LIMIT);
    expect(takeTip(p, "elite:armored")).toBe(false);
    expect(tipSeenCount(p, "elite:armored"), "a refused showing is not counted").toBe(TIP_SEEN_LIMIT);
    expect(tipOpen(p, "elite:brutal")).toBe(true);
    // A one-time offer: limit 1.
    expect(takeTip(p, "offer:autobind", 1)).toBe(true);
    expect(takeTip(p, "offer:autobind", 1)).toBe(false);
    retireTip(p, "dot:weapon_path", 1);
    expect(tipOpen(p, "dot:weapon_path", 1)).toBe(false);
  });

  it("readiness tips carry stable ids, and a card shows only those still open", () => {
    const p = createDefaultProfile();
    p.progress.bestStage = 30;
    p.player.gold = 1e9;
    p.player.level = 60;
    const all = readinessTips(p, 30, new Date(), true);
    expect(all.length).toBeGreaterThan(0);
    for (const t of all) expect(t.id).toMatch(/^ready:/);
    const first = all[0]!.id;
    for (let i = 0; i < TIP_SEEN_LIMIT; i++) takeTip(p, first);
    expect(openReadinessTips(p, 30).some((t) => t.id === first)).toBe(false);
    // The four-tip view still reads the first four of what remains.
    expect(openReadinessTips(p, 30).length).toBe(Math.min(4, all.length - 1));
  });
});

type Ctl = {
  profile: Profile;
  world: World;
  startRun(stage: number, mode?: string): void;
  simulate(dt: number): void;
  openBossChallenge(): void;
  closeModal(): void;
  uiStore: { get(): { toasts: { text: string }[]; modal: { kind: string; tips?: string[] } | null } };
  pill: { current: { text: string } | null; waiting: number };
};

async function controller(): Promise<Ctl> {
  const { GameController } = await import("@/game/GameController");
  const c = new GameController() as unknown as Ctl;
  c.profile.tutorial.finished = true;
  c.profile.summons.firstSummonSeen = true;
  return c;
}

describe("the controller's repeatable lines", () => {
  it("say an elite's note once a session and at most TIP_SEEN_LIMIT times in all", async () => {
    const said: string[] = [];
    let shared: Record<string, number> = {};
    for (let session = 0; session < TIP_SEEN_LIMIT + 2; session++) {
      const c = await controller();
      if (session > 0) c.profile.tutorial.tipsSeen = { ...shared };
      const toast = (c as unknown as { toast(t: string): void }).toast.bind(c);
      (c as unknown as { toast(t: string): void }).toast = (t: string) => {
        said.push(t);
        toast(t);
      };
      const process = (c as unknown as { processEvents(e: unknown[]): void }).processEvents.bind(c);
      c.startRun(5, "campaign");
      for (let k = 0; k < 2; k++) process([{ type: "elite_spawn", id: 1, defId: "husk", affix: "armored", pos: { x: 0, y: 0 } }]);
      shared = { ...c.profile.tutorial.tipsSeen };
    }
    expect(said.filter((t) => t.startsWith("Elite:")).length).toBe(TIP_SEEN_LIMIT);
    expect(shared["elite:armored"]).toBe(TIP_SEEN_LIMIT);
  });

  it("count the boss sheet's tips as it opens", async () => {
    const c = await controller();
    const p = c.profile;
    p.progress.bestStage = 8;
    p.progress.currentStage = 9;
    p.progress.bossGate = 9;
    p.player.gold = 1e7;
    c.startRun(9, "campaign");
    for (let i = 0; i < 10; i++) c.simulate(FIXED_DT);
    const opened: string[][] = [];
    for (let k = 0; k < TIP_SEEN_LIMIT + 1; k++) {
      c.openBossChallenge();
      const m = c.uiStore.get().modal;
      expect(m?.kind).toBe("boss_ready");
      opened.push(m?.tips ?? []);
      c.closeModal();
    }
    expect(opened[0]!.length).toBeGreaterThan(0);
    // The same advice is not given a fourth time.
    for (const id of opened[0]!) expect(opened[TIP_SEEN_LIMIT]).not.toContain(id);
  });
});
