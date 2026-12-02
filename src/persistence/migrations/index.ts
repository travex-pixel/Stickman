/**
 * Save migrations run in order from the stored version up to PROFILE_VERSION.
 * Each migration receives the raw object and returns a raw object; sanitizeProfile runs afterwards.
 */
export type Migration = { from: number; to: number; migrate: (raw: Record<string, unknown>) => Record<string, unknown> };

export const MIGRATIONS: Migration[] = [
  {
    from: 1,
    to: 2,
    migrate: (raw) => {
      // v1 stored quests as a flat `questIndex` and had no autoCast flag.
      const progress = (raw.progress as Record<string, unknown> | undefined) ?? {};
      const player = (raw.player as Record<string, unknown> | undefined) ?? {};
      const questIndex = typeof progress.questIndex === "number" ? progress.questIndex : 0;
      return {
        ...raw,
        version: 2,
        player: { ...player, autoCast: player.autoCast ?? false },
        progress: { ...progress, quest: progress.quest ?? { index: questIndex, counter: 0, complete: false } },
      };
    },
  },
  {
    from: 2,
    to: 3,
    migrate: (raw) => {
      const progress = (raw.progress as Record<string, unknown> | undefined) ?? {};
      return { ...raw, version: 3, progress: { ...progress, redeemedCodes: progress.redeemedCodes ?? [] } };
    },
  },
  {
    from: 3,
    to: 4,
    migrate: (raw) => {
      // Sigils become pity on the Warden so nobody loses progress toward it.
      const summons = (raw.summons as Record<string, unknown> | undefined) ?? {};
      const player = (raw.player as Record<string, unknown> | undefined) ?? {};
      const sigils = typeof summons.wardenSigils === "number" ? summons.wardenSigils : 0;
      return {
        ...raw,
        version: 4,
        player: { ...player, rank: player.rank ?? 0 },
        summons: { ...summons, pity: summons.pity ?? (sigils > 0 ? { hollow_warden: sigils * 2 } : {}), totalAttempts: summons.totalAttempts ?? summons.totalClaimed ?? 0 },
      };
    },
  },
  {
    from: 4,
    to: 5,
    migrate: (raw) => ({ ...raw, version: 5, modes: raw.modes ?? { keyDay: "", keys: { vault: 3, rift: 3 }, endlessBest: 0, vaultBest: 0 } }),
  },
  {
    from: 5,
    to: 6,
    migrate: (raw) => {
      // Stars arrive. Shards already banked stay banked, so veterans can star up immediately.
      const summons = (raw.summons as Record<string, unknown> | undefined) ?? {};
      const collection = Array.isArray(summons.collection) ? summons.collection.map((c) => ({ stars: 0, ...(c as object) })) : [];
      return { ...raw, version: 6, summons: { ...summons, collection } };
    },
  },
  {
    from: 6,
    to: 7,
    migrate: (raw) => {
      const player = (raw.player as Record<string, unknown> | undefined) ?? {};
      return { ...raw, version: 7, player: { ...player, abilityRanks: player.abilityRanks ?? {} } };
    },
  },
  {
    from: 7,
    to: 8,
    migrate: (raw) => {
      const player = (raw.player as Record<string, unknown> | undefined) ?? {};
      return { ...raw, version: 8, player: { ...player, techniques: player.techniques ?? [], artForms: player.artForms ?? {} } };
    },
  },
  {
    // The boss gate: campaign farming loops a boss stage until the player challenges its boss.
    from: 8,
    to: 9,
    migrate: (raw) => {
      const progress = (raw.progress as Record<string, unknown> | undefined) ?? {};
      return {
        ...raw,
        version: 9,
        progress: { ...progress, bossGate: 0, autoPush: true, bossWins: progress.bossKills ?? 0, bossLosses: 0 },
        objectives: { day: "", week: "", daily: [], weekly: [], dailyBonusDay: "" },
      };
    },
  },
  {
    // Ascension: restart the climb for permanent Aether.
    from: 9,
    to: 10,
    migrate: (raw) => {
      const progress = (raw.progress as Record<string, unknown> | undefined) ?? {};
      return { ...raw, version: 10, ascension: { count: 0, aether: 0, bestEver: typeof progress.bestStage === "number" ? progress.bestStage : 0 } };
    },
  },
  {
    // The Ascension tree: spendable Aether and node levels.
    from: 10,
    to: 11,
    migrate: (raw) => {
      const a = (raw.ascension as Record<string, unknown> | undefined) ?? {};
      return { ...raw, version: 11, ascension: { count: 0, aether: 0, bestEver: 0, ...a, spent: a.spent ?? 0, nodes: a.nodes ?? {} } };
    },
  },
  {
    // The weekly Rift Tyrant: a weekly record and a daily key.
    from: 11,
    to: 12,
    migrate: (raw) => {
      const modes = (raw.modes as Record<string, unknown> | undefined) ?? {};
      const keys = (modes.keys as Record<string, unknown> | undefined) ?? {};
      return { ...raw, version: 12, tyrant: { week: "", best: 0, claimed: 0, allTimeBest: 0 }, modes: { ...modes, keys: { ...keys, tyrant: 2 } } };
    },
  },
  {
    // Items may carry `kept`, the strength the forge folded into them, which the bag lends. Items
    // forged before it have none: nothing to add, and nothing they had is lost.
    from: 12,
    to: 13,
    migrate: (raw) => ({ ...raw, version: 13 }),
  },
  {
    // Apex: ranks bought with skill points in the late game. Saves before it have none.
    from: 13,
    to: 14,
    migrate: (raw) => {
      const player = (raw.player as Record<string, unknown> | undefined) ?? {};
      return { ...raw, version: 14, player: { ...player, apex: { double: 0, triple: 0, prism: 0, crown: 0 } } };
    },
  },
  {
    // Signature skills: none found yet (the sanitiser fills the empty state), and visual quality
    // starts at full spectacle (the sanitiser's default).
    from: 14,
    to: 15,
    migrate: (raw) => ({ ...raw, version: 15 }),
  },
  {
    // The Monarch update: Crowns, crowns on legendary shadows, Path Awakening, Reckonings and their
    // daily keys, seen tips, and three settings (damage numbers, auto-bind, frame rate). Saves before
    // it have none of them: the sanitiser fills each with its default.
    from: 15,
    to: 16,
    migrate: (raw) => ({ ...raw, version: 16 }),
  },
];

export function runMigrations(raw: Record<string, unknown>, targetVersion: number): { raw: Record<string, unknown>; migrated: boolean } {
  let current = raw;
  let version = typeof raw.version === "number" ? raw.version : 1;
  let migrated = false;
  while (version < targetVersion) {
    const m = MIGRATIONS.find((x) => x.from === version);
    if (!m) break;
    current = m.migrate(current);
    version = m.to;
    migrated = true;
  }
  return { raw: { ...current, version }, migrated };
}
