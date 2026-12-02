import { EQUIP_SLOTS, type UpgradeableStat } from "../data/ids";
import type { EquipmentItem, Profile } from "./profile";
import { statAtCeiling, isStatUnlocked, statCap, statUpgradeCost } from "./stats";
import { EQUIPMENT_LEVEL_CAP, equipmentUpgradeCost } from "../economy/loot";

export type UpgradeFailure = "locked" | "capped" | "gold";

export interface UpgradeAttempt {
  ok: boolean;
  reason?: UpgradeFailure;
  cost?: number;
}

export function canUpgradeStat(profile: Profile, stat: UpgradeableStat): UpgradeAttempt {
  if (!isStatUnlocked(profile, stat)) return { ok: false, reason: "locked" };
  const level = profile.player.statLevels[stat];
  if (level >= statCap(profile, stat) || statAtCeiling(profile, stat)) return { ok: false, reason: "capped" };
  const cost = statUpgradeCost(stat, level);
  if (profile.player.gold < cost) return { ok: false, reason: "gold", cost };
  return { ok: true, cost };
}

/** Spends gold and raises the stat exactly once. Safe to call repeatedly from a hold loop. */
export function upgradeStat(profile: Profile, stat: UpgradeableStat): UpgradeAttempt {
  const check = canUpgradeStat(profile, stat);
  if (!check.ok || check.cost === undefined) return check;
  profile.player.gold -= check.cost;
  profile.player.statLevels[stat] += 1;
  return check;
}

/** What Buy max buys: how many levels, for how much gold in all. */
export interface BuyMaxResult {
  levels: number;
  cost: number;
}

/**
 * Buy max: the single purchase above, repeated while it succeeds (as many levels as gold allows, up
 * to the cap or the value ceiling). Being the same rule run again, it buys exactly what holding the
 * stat would, level for level, at the same prices.
 */
export function buyMaxStat(profile: Profile, stat: UpgradeableStat): BuyMaxResult {
  let levels = 0;
  let cost = 0;
  for (;;) {
    const r = upgradeStat(profile, stat);
    if (!r.ok || r.cost === undefined) break;
    levels += 1;
    cost += r.cost;
  }
  return { levels, cost };
}

/** What Buy max would buy now, without buying it (the same rule, run on a copy). */
export function buyMaxPreview(profile: Profile, stat: UpgradeableStat): BuyMaxResult {
  const copy: Profile = { ...profile, player: { ...profile.player, statLevels: { ...profile.player.statLevels } } };
  return buyMaxStat(copy, stat);
}

/** One level on an item: the gear panel's Upgrade. Returns the gold paid, or null when it cannot. */
export function upgradeItemOnce(profile: Profile, uid: string): number | null {
  const item = profile.equipment.inventory.find((i) => i.uid === uid);
  if (!item || item.level >= EQUIPMENT_LEVEL_CAP) return null;
  const cost = equipmentUpgradeCost(item);
  if (profile.player.gold < cost) return null;
  profile.player.gold -= cost;
  item.level += 1;
  return cost;
}

/** What Enhance all did: levels bought, the gold they cost, and how many items each slot rose by. */
export interface EnhanceAllResult {
  levels: number;
  cost: number;
  items: { uid: string; from: number; to: number }[];
}

/**
 * Enhance all: every worn item, as far as gold allows, the cheapest next level first (so gold buys
 * the most levels; ties go in slot order). Each level is `upgradeItemOnce`, the single upgrade.
 */
export function enhanceAll(profile: Profile): EnhanceAllResult {
  const worn = EQUIP_SLOTS.map((slot) => profile.equipment.equipped[slot])
    .map((uid) => (uid ? profile.equipment.inventory.find((i) => i.uid === uid) : undefined))
    .filter((i): i is EquipmentItem => !!i);
  const from = new Map(worn.map((i) => [i.uid, i.level]));
  let levels = 0;
  let cost = 0;
  for (;;) {
    let next: EquipmentItem | null = null;
    for (const i of worn) if (i.level < EQUIPMENT_LEVEL_CAP && (!next || equipmentUpgradeCost(i) < equipmentUpgradeCost(next))) next = i;
    if (!next) break;
    const paid = upgradeItemOnce(profile, next.uid);
    if (paid === null) break;
    levels += 1;
    cost += paid;
  }
  return { levels, cost, items: worn.filter((i) => i.level > (from.get(i.uid) ?? i.level)).map((i) => ({ uid: i.uid, from: from.get(i.uid)!, to: i.level })) };
}

/** What Enhance all would do now, without doing it (on a copy of the gear and the purse). */
export function enhanceAllPreview(profile: Profile): EnhanceAllResult {
  const copy: Profile = { ...profile, player: { ...profile.player }, equipment: { ...profile.equipment, inventory: profile.equipment.inventory.map((i) => ({ ...i })) } };
  return enhanceAll(copy);
}

/**
 * Hold-to-upgrade cadence: the first upgrade is immediate, the next few are deliberate
 * (about 400 ms apart, so a short hold buys a few levels, not your whole purse), then
 * repeats accelerate to a 70 ms floor for long holds. Pure so it can be unit-tested.
 */
export function holdRepeatDelay(repeatIndex: number): number {
  if (repeatIndex <= 0) return 0;
  if (repeatIndex <= 3) return 400;
  const start = 340;
  const floor = 70;
  const t = Math.min(1, (repeatIndex - 4) / 18);
  return Math.round(start + (floor - start) * (1 - Math.pow(1 - t, 2)));
}
