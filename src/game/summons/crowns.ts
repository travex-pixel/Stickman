import type { World } from "../engine/World";
import type { Combatant } from "../entities/types";
import type { MechanicStep } from "../data/sovereigns";
import type { Vec2 } from "../engine/math";
import { ARENA } from "../engine/World";
import { CROWN_ABILITIES, LEGION_STRIKE_MIN_CROWNED, type CrownAbilityId } from "../data/monarch";
import { addStatus } from "../combat/statuses";
import { isHidden } from "../combat/targeting";
import { isSovereign } from "../data/sovereigns";
import { SOVEREIGN_MIGHT } from "../data/summons";
import { warriorBlow } from "../bosses/sovereigns";

/**
 * THE MONARCH ARMY (data/monarch.ts): crowned legendary shadows and the Legion Strike.
 *
 * A crown (1 to 3, `SummonInstance.crown`, carried to the field as `summon.crown`) gives a legendary
 * shadow its crowned rule (CROWN_ABILITIES) and, at crowns 2 and 3, strengthens both the rule
 * (`CROWN_RULE`) and the shadow's might (`CROWN_MIGHT`). A crowned Crownless King or Hollow Warden
 * also strikes with a Sovereign's might (its kit reckoned in the warrior's expected blow) and endures
 * as a Sovereign does (loadout.ts): uncrowned, a late warrior out-hits them by millions to one.
 *
 * Every number below is in the warrior's expected blows (1 = one of his blows) unless it says
 * otherwise, and each crowned ability sends `crown_cast` (warn, strike, end) as a Sovereign's
 * mechanic does. Nothing here exists in a world without a crowned shadow on the field
 * (`World.crowns` is null), so such a world fights exactly as before.
 */

/** The shadow's might at crown 0..3 (a multiple of its Sovereign might; 1 below crown 2). */
export const CROWN_MIGHT: readonly number[] = [1, 1, 1.25, 1.5];
/** The crowned rule's strength at crown 0..3 (1 at crown 1; its numbers below are crown 1's). */
export const CROWN_RULE: readonly number[] = [0, 1, 1.4, 1.8];

export const CROWN = {
  /** Hall of Blades: for `time` seconds each blow the warrior lands is struck again at `share` of it. */
  hall: { time: 5, warn: 0.35, share: 0.5, radius: 46 },
  /** Eye of the Storm: for `time` s, every `every` s, a bolt of `power` blows on each of the `bolts` strongest foes. */
  storm: { time: 6, warn: 0.5, every: 0.5, bolts: 2, power: 2.5, radius: 260 },
  /** Black Coronation: foes held `hold` s (never a boss); all take `bonus` more from the army for `time` s. */
  coronation: { warn: 0.6, hold: 2, time: 6, bonus: 0.25 },
  /** The King Returns: a second Royal Decree lane of `power` blows; Court `court` a shadow (was 0.03). */
  king: { power: 4, court: 0.05, half: 22, gap: 44 },
  /** Warden's Vigil: once a fight a felling blow is taken; the warrior keeps `keep` of his health. */
  vigil: { keep: 0.3 },
} as const;

/**
 * The Legion Strike: as the Fury's final cut lands, every deployed shadow cuts its target once,
 * `power` blows each (`crowned` a crowned one, times its crown's might).
 */
export const LEGION = { power: 1.2, crowned: 3, radius: 60 } as const;

/** A world's crowned rules in play (created only with a crowned shadow on the field). */
export class CrownRuntime {
  /** Hall of Blades: its mirror images stand until then (world time), for this Knight. */
  hallUntil = -1;
  hallOwner = -1;
  hallBlows = 0;
  /** Black Coronation: the field kneels until then; its damage bonus. */
  coronationUntil = -1;
  coronationBonus = 0;
  /** Warden's Vigil: spent this fight. */
  vigilSpent = false;

  constructor(readonly world: World) {}

  /** The army's blows on foes while the field kneels. */
  allyMult(): number {
    return this.world.time < this.coronationUntil ? 1 + this.coronationBonus : 1;
  }
}

export function crownOfEntity(s: Combatant | undefined): number {
  return s?.summon && !s.summon.temporary ? (s.summon.crown ?? 0) : 0;
}

/** Whether a loadout fields a crowned shadow (the World makes its CrownRuntime then). */
export function fieldsCrowned(summons: readonly { crown?: number }[]): boolean {
  return summons.filter((s) => (s.crown ?? 0) >= 1).length >= LEGION_STRIKE_MIN_CROWNED;
}

/**
 * A crowned Crownless King's or Hollow Warden's might: its kit reckoned in the warrior's expected
 * blow (as a Sovereign's), times its crown's might. 1 uncrowned.
 */
export function legendMight(w: World, s: Combatant): number {
  const c = crownOfEntity(s);
  if (c < 1) return 1;
  return Math.max(1, (SOVEREIGN_MIGHT * warriorBlow(w)) / Math.max(1, s.stats.attack)) * (CROWN_MIGHT[c] ?? 1);
}

export function sendCrown(w: World, s: Combatant, ability: CrownAbilityId, step: MechanicStep, o: { index?: number; pos?: Vec2; radius?: number; duration?: number; targets?: number[] } = {}): void {
  const pos = o.pos ?? s.pos;
  w.events.push({ type: "crown_cast", id: s.id, defId: s.defId, ability, step, index: o.index ?? 0, pos: { x: pos.x, y: pos.y }, radius: o.radius ?? 0, duration: o.duration ?? 0, targetIds: o.targets ?? [] });
}

function foes(w: World): Combatant[] {
  const out: Combatant[] = [];
  for (const e of w.entities.values()) {
    if (e.dead || e.faction !== "enemy" || isHidden(e)) continue;
    if (e.pos.x < ARENA.minX - 20 || e.pos.x > ARENA.maxX + 20) continue;
    out.push(e);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The Sovereigns' fourth abilities (cast by their AI on CROWN_ABILITIES' cooldowns)
// ---------------------------------------------------------------------------------------------

/** A crowned Sovereign's fourth ability, when ready and worth casting. Returns whether it cast. */
export function castCrownAbility(w: World, s: Combatant, might: number): boolean {
  const c = crownOfEntity(s);
  const rt = w.crowns;
  if (c < 1 || !rt || !isSovereign(s.defId)) return false;
  const list = foes(w);
  if (list.length === 0) return false;
  switch (s.defId) {
    case "mirror_knight":
      // Worth it while the warrior is at grips with something.
      if (!w.boss && list.length < 2) return false;
      hallOfBlades(w, rt, s);
      return true;
    case "storm_titan":
      if (!w.boss && list.length < 2) return false;
      eyeOfTheStorm(w, s, c, might);
      return true;
    case "void_queen":
      if (!w.boss && list.length < 3) return false;
      blackCoronation(w, rt, s, c);
      return true;
    default:
      return false;
  }
}

/** The crowned ability's cooldown (its card's). */
export function crownCooldown(defId: string): number {
  if (defId === "mirror_knight") return CROWN_ABILITIES.hall_of_blades.cooldown;
  if (defId === "storm_titan") return CROWN_ABILITIES.eye_of_the_storm.cooldown;
  if (defId === "void_queen") return CROWN_ABILITIES.black_coronation.cooldown;
  return 0;
}

function hallOfBlades(w: World, rt: CrownRuntime, s: Combatant): void {
  const K = CROWN.hall;
  const p = w.player;
  sendCrown(w, s, "hall_of_blades", "warn", { pos: p.pos, radius: K.radius, duration: K.warn, targets: [p.id] });
  w.events.push({ type: "summon_ability", id: s.id, defId: s.defId, ability: CROWN_ABILITIES.hall_of_blades.name, pos: { ...p.pos } });
  w.setState(s, "cast", 0.4);
  w.schedule(K.warn, () => {
    if (s.dead) return;
    rt.hallUntil = w.time + K.time;
    rt.hallOwner = s.id;
    rt.hallBlows = 0;
    w.schedule(K.time, () => {
      if (rt.hallOwner !== s.id) return;
      sendCrown(w, s, "hall_of_blades", "end", { pos: w.player.pos, radius: K.radius });
    });
  });
}

/** Hall of Blades: the share of each blow its mirror image strikes again (0 when none stand). */
export function hallShare(w: World): { owner: Combatant; share: number } | null {
  const rt = w.crowns;
  if (!rt || w.time >= rt.hallUntil) return null;
  const owner = w.entities.get(rt.hallOwner);
  if (!owner || owner.dead) return null;
  return { owner, share: CROWN.hall.share * (CROWN_RULE[crownOfEntity(owner)] ?? 1) };
}

/** A blow the warrior landed is struck again by a mirror image (World.basicBlow calls this). */
export function hallStrike(w: World, target: Combatant, amount: number): void {
  const h = hallShare(w);
  const rt = w.crowns;
  if (!h || !rt || target.dead || amount < 1) return;
  rt.hallBlows += 1;
  sendCrown(w, h.owner, "hall_of_blades", "strike", { index: rt.hallBlows, pos: w.player.pos, radius: CROWN.hall.radius, targets: [target.id] });
  w.applyRawDamage(target, Math.max(1, Math.round(amount * h.share)), "void", h.owner.id, false);
}

function eyeOfTheStorm(w: World, s: Combatant, c: number, might: number): void {
  const K = CROWN.storm;
  const rule = CROWN_RULE[c] ?? 1;
  const center = { x: (ARENA.minX + ARENA.maxX) / 2, y: (ARENA.minY + ARENA.maxY) / 2 };
  sendCrown(w, s, "eye_of_the_storm", "warn", { pos: center, radius: K.radius, duration: K.warn });
  w.events.push({ type: "summon_ability", id: s.id, defId: s.defId, ability: CROWN_ABILITIES.eye_of_the_storm.name, pos: { ...s.pos } });
  w.setState(s, "cast", 0.5);
  const n = Math.round(K.time / K.every);
  for (let i = 1; i <= n; i++) {
    w.schedule(K.warn + (i - 1) * K.every, () => {
      if (s.dead) return;
      // The strongest standing: the boss first, then the most health.
      const list = foes(w).sort((a, b) => (b.kind === "boss" ? 1 : 0) - (a.kind === "boss" ? 1 : 0) || b.hp - a.hp || a.id - b.id).slice(0, K.bolts);
      if (list.length === 0) return;
      sendCrown(w, s, "eye_of_the_storm", "strike", { index: i, pos: list[0]!.pos, radius: K.radius, targets: list.map((e) => e.id) });
      for (const e of list) w.dealDamage(s, e, K.power * rule, "lightning", false, might);
      if (i === n) sendCrown(w, s, "eye_of_the_storm", "end", { pos: center, radius: K.radius });
    });
  }
}

function blackCoronation(w: World, rt: CrownRuntime, s: Combatant, c: number): void {
  const K = CROWN.coronation;
  sendCrown(w, s, "black_coronation", "warn", { pos: s.pos, radius: ARENA.maxX - ARENA.minX, duration: K.warn });
  w.events.push({ type: "summon_ability", id: s.id, defId: s.defId, ability: CROWN_ABILITIES.black_coronation.name, pos: { ...s.pos } });
  w.setState(s, "cast", K.warn + 0.1);
  w.schedule(K.warn, () => {
    if (s.dead) return;
    const list = foes(w);
    const held = list.filter((e) => e.kind !== "boss");
    for (const e of held) addStatus(e, { kind: "stun", remaining: K.hold, value: 1, sourceId: s.id });
    rt.coronationUntil = w.time + K.time;
    rt.coronationBonus = K.bonus * (CROWN_RULE[c] ?? 1);
    sendCrown(w, s, "black_coronation", "strike", { pos: s.pos, radius: ARENA.maxX - ARENA.minX, duration: K.time, targets: list.map((e) => e.id) });
    w.schedule(K.time, () => sendCrown(w, s, "black_coronation", "end", { pos: s.pos, radius: 0 }));
  });
}

// ---------------------------------------------------------------------------------------------
// The older legendaries' standing rules
// ---------------------------------------------------------------------------------------------

/** The King's Court a shadow while he stands: 0.03, or crowned CROWN.king.court (grown by crown). */
export function courtPer(king: Combatant | undefined): number {
  const c = crownOfEntity(king);
  return c >= 1 ? CROWN.king.court * (CROWN_RULE[c] ?? 1) : 0.03;
}

/**
 * The King Returns: crowned, his Royal Decree strikes a second lane (the most crowded one clear of
 * the first, or the boss's). Called from his Decree as it falls. Sends one `crown_cast` strike.
 */
export function secondDecree(w: World, s: Combatant, firstY: number): void {
  const c = crownOfEntity(s);
  if (c < 1) return;
  const K = CROWN.king;
  const list = foes(w).filter((e) => Math.abs(e.pos.y - firstY) >= K.gap);
  if (list.length === 0) return;
  let y = list[0]!.pos.y;
  let best = -1;
  for (const f of list) {
    const n = list.filter((o) => Math.abs(o.pos.y - f.pos.y) < K.half).reduce((m, o) => m + (o.kind === "boss" ? 3 : 1), 0);
    if (n > best) {
      best = n;
      y = f.pos.y;
    }
  }
  const hit = foes(w).filter((e) => Math.abs(e.pos.y - y) < K.half);
  sendCrown(w, s, "kings_return", "strike", { pos: { x: (ARENA.minX + ARENA.maxX) / 2, y }, radius: K.half, targets: hit.map((e) => e.id) });
  const might = legendMight(w, s);
  for (const e of hit) w.dealDamage(s, e, K.power * (CROWN_RULE[c] ?? 1), "void", true, might);
}

/**
 * Warden's Vigil: a blow that would fell the warrior, with a crowned Warden standing and its oath
 * unspent this fight, is taken by the oath: he keeps `keep` of his health. Returns the health he
 * is left with, or null when the oath does not answer.
 */
export function wardensVigil(w: World, amount: number): number | null {
  const rt = w.crowns;
  const p = w.player;
  if (!rt || rt.vigilSpent || p.dead || p.hp - amount > 0) return null;
  let warden: Combatant | undefined;
  for (const s of w.summonEntities()) if (s.defId === "hollow_warden" && crownOfEntity(s) >= 1) warden = s;
  if (!warden) return null;
  rt.vigilSpent = true;
  const c = crownOfEntity(warden);
  const keep = Math.min(0.9, CROWN.vigil.keep * (CROWN_RULE[c] ?? 1));
  sendCrown(w, warden, "wardens_vigil", "strike", { pos: p.pos, radius: p.radius + 20, targets: [p.id] });
  return Math.max(1, Math.round(p.stats.maxHp * keep));
}

// ---------------------------------------------------------------------------------------------
// The Legion Strike
// ---------------------------------------------------------------------------------------------

/**
 * The Fury's final cut has landed on `target`: with a crowned shadow on the field, every deployed
 * shadow cuts it together. Sends `legion_strike` once, then the hits.
 */
export function legionStrike(w: World, target: Combatant | null): void {
  if (!w.crowns || !target || target.dead) return;
  const army = w.summonEntities().filter((s) => !s.summon?.temporary && s.state !== "emerge");
  const crowned = army.filter((s) => crownOfEntity(s) >= 1);
  if (crowned.length < LEGION_STRIKE_MIN_CROWNED) return;
  w.events.push({ type: "legion_strike", ids: army.map((s) => s.id), crowned: crowned.map((s) => s.id), targetId: target.id, pos: { ...target.pos } });
  const blow = warriorBlow(w);
  for (const s of army) {
    if (target.dead) break;
    const c = crownOfEntity(s);
    const power = c >= 1 ? LEGION.crowned * (CROWN_MIGHT[c] ?? 1) : LEGION.power;
    w.dealDamage(s, target, power, "soul", true, Math.max(1, (SOVEREIGN_MIGHT * blow) / Math.max(1, s.stats.attack)));
  }
}
