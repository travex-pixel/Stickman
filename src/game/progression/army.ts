import { SOVEREIGN_MIGHT, summonDef } from "../data/summons";
import { isSovereign } from "../data/sovereigns";
import { expectedBlow } from "../combat/damage";
import type { CombatStats } from "../entities/types";
import { activeSynergies, synergyTotals, type SynergyDef } from "../data/synergies";
import { summonStats } from "../summons/progression";
import type { Profile, SummonInstance } from "./profile";
import { fieldedSummons, sovereignEndurance } from "./loadout";
import { computeModifiers, computePlayerStats, type PlayerModifiers } from "./stats";
import { CROWN_MIGHT, isCrownable } from "../data/monarch";
import { CROWN_POWER_SHARE, crownOf } from "./monarch";

/**
 * Army strength: one number for a line-up, in the terms the Army panel uses. Each fielded shadow's
 * stats are taken as they fight (its level, bond and stars; the warrior's army bonuses from skills,
 * perks and gear; the line-up's own synergies), then scored the way a shadow's power always has
 * been (`summonPower`: attack × speed × 5, health × 0.5, defence × 6), and summed. Synergies count
 * because they change every fielded shadow's stats. A bound Sovereign is taken as it fights too: with
 * its endurance, and its kit's blows at the warrior's might (`warrior`: his stats, when known).
 *
 * A crowned shadow counts as it fights too: a Sovereign's might grows with its crown (CROWN_MIGHT), a
 * crowned Crownless King or Hollow Warden has a Sovereign's endurance and might, and each crowned shadow
 * fielded raises the whole line-up by its crowned rule's measured share of the army's damage
 * (CROWN_POWER_SHARE, as Power counts it), which also stands for the Legion Strike it switches on. So
 * Deploy best never benches a crowned shadow for a plainer one that only looks stronger on paper.
 * With nothing crowned the number is exactly what it was.
 */
export function armyStrength(profile: Profile, lineup: readonly SummonInstance[], mods: PlayerModifiers = computeModifiers(profile), warrior?: CombatStats): number {
  const syn = synergyTotals(activeSynergies(lineup.map((s) => summonDef(s.defId).role)));
  const m = { damageMult: mods.summonDamageMult + syn.attack, defenseMult: mods.summonDefenseMult + syn.defense, hpMult: mods.summonHpMult + syn.hp };
  let total = 0;
  let crowned = 1;
  for (const inst of lineup) {
    let s = summonStats(inst, m);
    let attack = s.attack;
    const crown = isCrownable(inst.defId) ? crownOf(inst) : 0;
    if (isSovereign(inst.defId)) {
      warrior ??= computePlayerStats(profile);
      s = sovereignEndurance(s, warrior);
      attack = Math.max(s.attack, SOVEREIGN_MIGHT * expectedBlow(warrior));
    } else if (crown >= 1) {
      // A crowned King or Warden is fielded with a Sovereign's endurance and strikes with its might.
      warrior ??= computePlayerStats(profile);
      s = sovereignEndurance(s, warrior);
      attack = Math.max(s.attack, SOVEREIGN_MIGHT * expectedBlow(warrior));
    }
    if (crown >= 1) {
      attack *= CROWN_MIGHT[crown] ?? 1;
      crowned *= 1 + (CROWN_POWER_SHARE[crown] ?? 0);
    }
    // A Sovereign's kit multiplies what its blows are worth (kitWorth; 1 for every other shadow).
    const kit = summonDef(inst.defId).kitWorth ?? 1;
    total += attack * s.attackSpeed * 5 * kit + s.maxHp * 0.5 + s.defense * 6;
  }
  return crowned === 1 ? total : total * crowned;
}

/** The fielded shadows, in the order the game fields them. */
export function currentLineup(profile: Profile): SummonInstance[] {
  return fieldedSummons(profile, computeModifiers(profile).deploySlots);
}

function* combos<T>(items: readonly T[], k: number, start = 0, acc: T[] = []): Generator<T[]> {
  if (acc.length === k) {
    yield [...acc];
    return;
  }
  for (let i = start; i <= items.length - (k - acc.length); i++) {
    acc.push(items[i] as T);
    yield* combos(items, k, i + 1, acc);
    acc.pop();
  }
}

export interface BestLineup {
  lineup: SummonInstance[];
  strength: number;
  /** Strength now, with the current line-up. */
  now: number;
  /** Shadows the best line-up fields that are benched now, and those it benches. */
  bring: SummonInstance[];
  bench: SummonInstance[];
}

/**
 * The strongest line-up for the slots the warrior has: every combination is tried (twelve shadows
 * in five places is 792). On a tie the current line-up wins, so a press never shuffles for nothing.
 */
export function bestLineup(profile: Profile): BestLineup {
  // The warrior's bonuses are the same for every line-up: work them out once, not 792 times.
  const mods = computeModifiers(profile);
  const warrior = profile.summons.collection.some((s) => isSovereign(s.defId) || (s.crown ?? 0) >= 1) ? computePlayerStats(profile) : undefined;
  const slots = mods.deploySlots;
  const all = profile.summons.collection;
  const cur = fieldedSummons(profile, slots);
  const now = armyStrength(profile, cur, mods, warrior);
  const k = Math.min(slots, all.length);
  let best = cur.length === k ? cur : [];
  let bestScore = cur.length === k ? now : -1;
  for (const c of combos(all, k)) {
    const v = armyStrength(profile, c, mods, warrior);
    if (v > bestScore * (1 + 1e-9) + 1e-9) {
      best = c;
      bestScore = v;
    }
  }
  const curIds = new Set(cur.map((s) => s.instanceId));
  const bestIds = new Set(best.map((s) => s.instanceId));
  return { lineup: best, strength: bestScore, now, bring: best.filter((s) => !curIds.has(s.instanceId)), bench: cur.filter((s) => !bestIds.has(s.instanceId)) };
}

export interface SwapOption {
  /** The fielded shadow that would step out. */
  out: SummonInstance;
  /** Strength after the swap, and the change. */
  strength: number;
  change: number;
  gained: SynergyDef[];
  lost: SynergyDef[];
}

/**
 * Bringing a benched shadow into a full line-up: every fielded shadow it could replace, the swap
 * that costs least (the strongest result) first.
 */
export function swapOptions(profile: Profile, incoming: SummonInstance): SwapOption[] {
  const mods = computeModifiers(profile);
  const cur = fieldedSummons(profile, mods.deploySlots);
  const now = armyStrength(profile, cur, mods);
  const had = activeSynergies(cur.map((s) => summonDef(s.defId).role));
  const out: SwapOption[] = [];
  for (const leaving of cur) {
    const next = cur.map((s) => (s === leaving ? incoming : s));
    const strength = armyStrength(profile, next, mods);
    const after = activeSynergies(next.map((s) => summonDef(s.defId).role));
    out.push({ out: leaving, strength, change: strength - now, gained: after.filter((x) => !had.some((h) => h.id === x.id)), lost: had.filter((h) => !after.some((x) => x.id === h.id)) });
  }
  return out.sort((a, b) => b.strength - a.strength);
}

/** Applies a line-up: exactly these shadows deployed, fielded in this order. */
export function applyLineup(profile: Profile, lineup: readonly SummonInstance[]): void {
  const ids = new Set(lineup.map((s) => s.instanceId));
  for (const s of profile.summons.collection) s.deployed = ids.has(s.instanceId);
  // The game fields the first deployed shadows in collection order: keep the line-up first.
  profile.summons.collection.sort((a, b) => Number(ids.has(b.instanceId)) - Number(ids.has(a.instanceId)));
}

/** One swap: `incomingId` takes `outId`'s place; nothing else changes. */
export function swapIn(profile: Profile, incomingId: string, outId: string): boolean {
  const col = profile.summons.collection;
  const a = col.find((s) => s.instanceId === incomingId);
  const b = col.find((s) => s.instanceId === outId);
  if (!a || !b || a.deployed || !b.deployed) return false;
  b.deployed = false;
  a.deployed = true;
  // The newcomer takes the leaver's place in the order, so the fielded set is exactly one different.
  const ia = col.indexOf(a);
  const ib = col.indexOf(b);
  col[ia] = b;
  col[ib] = a;
  return true;
}
