import type { World } from "../engine/World";
import type { Combatant } from "../entities/types";
import type { PlayerLoadout } from "../progression/loadout";
import type { SovereignId, SovereignMechanic } from "../data/sovereigns";
import { RECKONING_STAGGER_MULT, RECKONING_STAGGER_SECONDS, RECKONING_TIER_DEFS, type ReckoningTier } from "../data/monarch";
import { apexDamageMult } from "../data/apex";
import { defenseMultiplier } from "../combat/damage";
import { signatureLoadoutMult } from "../progression/signatures";
import { interruptMechanic } from "./sovereigns";

/**
 * RECKONINGS (data/monarch.ts): a bound Sovereign's rematch at the warrior's own might.
 *
 * The Sovereign fights as at its gate (its arena, both phases, its three mechanics), but its health
 * and blows are set from the warrior, not the stage:
 * - Health: the warrior's expected damage a second (his attack, speed, crits, Apex and signature
 *   skills; not his army, crowns or awakening, so those still shorten the fight) times
 *   RECKONING_HP_PER_DPS, times the tier's `targetSeconds`.
 * - Blows: a blow of power 1 lands `threat` of the warrior's health on him (after his defence).
 *
 * Answering a mechanic (RECKONING_ANSWERS) staggers it: it stands open for RECKONING_STAGGER_SECONDS,
 * taking RECKONING_STAGGER_MULT times the damage, and `boss_stagger` is sent.
 */

/** What a Reckoning is: its Sovereign, tier and the Crowns a win pays (known when it starts). */
export interface ReckoningSpec {
  sovereign: SovereignId;
  tier: ReckoningTier;
  /** Crowns a win pays: the first-clear reward or the repeat reward (0 on a loss). */
  crowns: number;
}

/** The stage a Reckoning is staged at: its Sovereign's own first gate (its region, its arena). */
export const RECKONING_STAGE: Readonly<Record<SovereignId, number>> = { mirror_knight: 66, storm_titan: 75, void_queen: 90 };

/**
 * Seconds of the warrior's estimated damage a second per second of `targetSeconds`. The estimate
 * (`reckoningDps`) counts his own blows only; his arts, the Fury and the army add the rest, so a
 * fight that answers its mechanics lasts about `targetSeconds` (measured, DESIGN.md "The Monarch
 * update").
 */
export const RECKONING_HP_PER_DPS = 2.2;

/**
 * The answers that stagger a Sovereign in a Reckoning (measured: AUTO finds some of them, a hands-on
 * player more): the mirror shattered by a dash, the split's images all struck down before they
 * fade, every rod of a planting felled before it charges, a chain that found no second ally, a tide
 * that struck no one, a well whose core caught no one, the court cut down, an eclipse that missed.
 */
export const RECKONING_ANSWERS: ReadonlySet<SovereignMechanic> = new Set<SovereignMechanic>(["mirror_guard", "mirror_split", "storm_rods", "storm_chain", "storm_tide", "void_well", "void_court", "void_eclipse"]);

/**
 * Each Sovereign's blows against its tier's `threat`: their mechanics land unevenly (the Queen's
 * eclipse and well hurt most, the Knight's blows least), so each is scaled to ask about the same of
 * the warrior at a tier (measured, DESIGN.md "The Monarch update").
 */
export const RECKONING_THREAT_SCALE: Record<SovereignId, number> = { mirror_knight: 2.0, storm_titan: 1.45, void_queen: 0.88 };

/** The warrior's own expected damage a second: attack, speed, crits, Apex and signature skills. */
export function reckoningDps(l: PlayerLoadout): number {
  const s = l.stats;
  const crit = 1 + Math.min(1, Math.max(0, s.critChance)) * (Math.max(1, s.critDamage) - 1);
  return s.attack * s.attackSpeed * crit * apexDamageMult(s, l.apex) * signatureLoadoutMult(l.signatures);
}

/** The Sovereign's health and attack for this warrior and tier. */
function reckoningSize(l: PlayerLoadout, tier: ReckoningTier, sovereign: SovereignId): { hp: number; attack: number } {
  const def = RECKONING_TIER_DEFS[tier];
  const hp = Math.max(1, Math.round(reckoningDps(l) * RECKONING_HP_PER_DPS * def.targetSeconds));
  // A blow of power 1 (before its small crit chance) lands `threat` of his health through his defence.
  const per = def.threat * RECKONING_THREAT_SCALE[sovereign] * l.stats.maxHp;
  return { hp, attack: Math.max(1, Math.round((per / defenseMultiplier(l.stats.defense)) * 10) / 10) };
}

/** Sizes the Sovereign for this warrior and tier (health and attack; it keeps its stage defence). */
export function scaleReckoningBoss(b: Combatant, l: PlayerLoadout, tier: ReckoningTier, sovereign: SovereignId): void {
  const size = reckoningSize(l, tier, sovereign);
  b.stats.maxHp = size.hp;
  b.hp = size.hp;
  b.stats.attack = size.attack;
}

/**
 * The warrior's loadout changed mid-Reckoning (gear, stats, skills): the Sovereign grows to his new
 * might, keeping its share of health, and never shrinks. Otherwise gear taken off before FIGHT and
 * put back on in the fight would face a Sovereign sized for a naked warrior.
 */
export function resizeReckoningBoss(b: Combatant, l: PlayerLoadout, tier: ReckoningTier, sovereign: SovereignId): void {
  if (b.dead) return;
  const size = reckoningSize(l, tier, sovereign);
  if (size.hp > b.stats.maxHp) {
    const frac = b.hp / b.stats.maxHp;
    b.stats.maxHp = size.hp;
    b.hp = Math.max(1, Math.round(size.hp * frac));
  }
  if (size.attack > b.stats.attack) b.stats.attack = size.attack;
}

/**
 * A mechanic was answered. In a Reckoning (and if this answer counts) the Sovereign staggers: what
 * it was doing ends, it stands open, and every blow on it lands harder until the stagger passes.
 */
export function answerMechanic(w: World, b: Combatant, mech: SovereignMechanic): void {
  if (!w.reckoning || b.dead || !b.boss?.sov || !RECKONING_ANSWERS.has(mech)) return;
  if (w.phase !== "boss") return;
  interruptMechanic(w, b);
  const bs = b.boss;
  bs.pattern = "idle";
  bs.patternTimer = Math.max(bs.patternTimer, RECKONING_STAGGER_SECONDS + 0.4);
  w.stop(b);
  w.setState(b, "stagger", RECKONING_STAGGER_SECONDS);
  w.staggerUntil = w.time + RECKONING_STAGGER_SECONDS;
  w.events.push({ type: "boss_stagger", id: b.id, defId: b.defId, mech, duration: RECKONING_STAGGER_SECONDS, pos: { ...b.pos } });
  w.events.push({ type: "shake", strength: 9 });
}

/** A blow landing on the Sovereign while it stands staggered lands this many times as hard. */
export function staggerMult(w: World): number {
  return w.reckoning && w.time < w.staggerUntil ? RECKONING_STAGGER_MULT : 1;
}
