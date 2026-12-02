import type { World } from "../engine/World";
import type { Combatant } from "../entities/types";
import type { Vec2 } from "../engine/math";
import { dist } from "../engine/math";
import { AWAKENINGS, AWAKENING_MAX, type AwakenablePath } from "../data/monarch";
import type { SignatureId } from "../data/signatures";
import { addStatus } from "./statuses";
import { isHidden } from "./targeting";
import { INFERNAL_BURN_FRACTION, STORMBLADE_CHAIN_CHANCE, VOIDFANG_EXECUTE_THRESHOLD } from "../progression/weaponPaths";

/**
 * PATH AWAKENING (data/monarch.ts): the chosen weapon path, awakened with Rift Cores, gains one rule
 * that pairs with one signature skill. Rank 1 switches the rule on; ranks 2 to 5 strengthen it
 * (`AWAKEN_POWER` on its damage, and a lower build-up at ranks 3 and 5).
 *
 * - Thunderhead (Stormblade): every arc the blade throws builds a charge; at full charge a sky bolt
 *   falls on the arc's target and leaps on. Paired with Shadow Storm, its blades throw arcs too.
 * - Sunfire (Infernal): the path's burns stack on a foe; at full stacks it erupts, striking and
 *   igniting those around it. Paired with King's Judgement, every foe it strikes is set at full
 *   stacks (and erupts).
 * - Event Horizon (Voidfang): a foe the path executes collapses into a small singularity that draws
 *   its neighbours in (never a boss or a fixed part) and tears at them; one it leaves under the
 *   execute threshold is executed in turn. Bosses are never executed. Paired with Void Collapse, the
 *   collapse executes what it strikes below the threshold (bosses excepted).
 *
 * Every power is in the warrior's attack (a blow of his, with his crits). Their hits charge no
 * energy (their kills do, as any kill). Each rule acting sends `path_proc` before its hits. A world
 * without an awakened path has no runtime (`World.awaken` is null) and fights exactly as before.
 */

/** Damage of the rule at rank 0..5 (rank 1 is the numbers below). */
export const AWAKEN_POWER: readonly number[] = [0, 1, 1.25, 1.5, 1.8, 2.2];

export const THUNDER = {
  /** Arcs to a sky bolt at rank 1-2, 3-4, 5. */
  charge: [5, 5, 5, 4, 4, 3] as readonly number[],
  power: 6,
  leaps: 3,
  falloff: 0.75,
  range: 150,
  radius: 40,
} as const;

export const SUNFIRE = {
  /** Burns to an eruption at rank 1-2, 3-4, 5. */
  stacks: [6, 6, 6, 5, 5, 4] as readonly number[],
  power: 4,
  radius: 80,
  /** The eruption's burn on those it strikes: this times the path's own (a share of his attack a second). */
  burn: 2,
} as const;

export const HORIZON = {
  time: 1.6,
  tick: 0.25,
  radius: 90,
  core: 46,
  pull: 140,
  /** Its tear, every tick, on every foe within `radius`. */
  power: 0.8,
  /** At most this many open at once. */
  max: 4,
} as const;

export interface AwakeningLoadout {
  path: AwakenablePath;
  rank: number;
  /** Its paired signature skill is equipped. */
  paired: boolean;
}

interface Singularity {
  pos: Vec2;
  until: number;
  next: number;
  paired: boolean;
}

export class AwakeningRuntime {
  /** Thunderhead's charge. */
  charge = 0;
  /** Sunfire's stacks per foe. */
  readonly stacks = new Map<number, number>();
  /** Event Horizon's open singularities. */
  readonly holes: Singularity[] = [];

  constructor(
    readonly world: World,
    public a: AwakeningLoadout,
  ) {}

  get pairedSig(): SignatureId {
    return AWAKENINGS[this.a.path].pairs;
  }

  private get power(): number {
    return AWAKEN_POWER[Math.max(0, Math.min(AWAKENING_MAX, this.a.rank))] ?? 1;
  }

  /** A hit of the rule: the warrior's blow, `power` of his attack (times the rank's unless `plain`), charging nothing. */
  private hit(target: Combatant, power: number, element: "lightning" | "fire" | "void", heavy: boolean, plain = false): void {
    const w = this.world;
    if (target.dead) return;
    const was = w.pathStrike;
    w.pathStrike = true;
    try {
      w.dealDamage(w.player, target, plain ? power : power * this.power, element, heavy);
    } finally {
      w.pathStrike = was;
    }
  }

  private send(pos: Vec2, radius: number, targets: Combatant[], stacks: number, paired: boolean): void {
    const d = AWAKENINGS[this.a.path];
    this.world.events.push({ type: "path_proc", path: this.a.path, rule: d.rule, sourceId: this.world.player.id, pos: { x: pos.x, y: pos.y }, radius, targetIds: targets.map((e) => e.id), stacks, paired });
  }

  private foesNear(pos: Vec2, r: number): Combatant[] {
    const out: Combatant[] = [];
    for (const e of this.world.entities.values()) if (!e.dead && e.faction === "enemy" && !isHidden(e) && dist(e.pos, pos) <= r) out.push(e);
    return out;
  }

  // ---------------------------------------------------------------- Thunderhead

  /** An arc was thrown at `to` (the path's own, or a paired blade's). */
  onArc(to: Combatant, paired = false): void {
    if (this.a.path !== "stormblade") return;
    this.charge += 1;
    const need = THUNDER.charge[this.a.rank] ?? 5;
    if (this.charge < need) return;
    const stacks = this.charge;
    this.charge = 0;
    const w = this.world;
    const lead: Combatant | null = !to.dead ? to : (this.foesNear(to.pos, THUNDER.range)[0] ?? null);
    if (!lead) return;
    const path: Combatant[] = [lead];
    for (let k = 0; k < THUNDER.leaps; k++) {
      const at = path[path.length - 1]!;
      let next: Combatant | null = null;
      for (const e of this.foesNear(at.pos, THUNDER.range)) if (!path.includes(e) && (!next || dist(e.pos, at.pos) < dist(next.pos, at.pos) || (dist(e.pos, at.pos) === dist(next.pos, at.pos) && e.id < next.id))) next = e;
      if (!next) break;
      path.push(next);
    }
    this.send(lead.pos, THUNDER.radius, path, stacks, paired);
    w.events.push({ type: "chain", from: { x: lead.pos.x, y: lead.pos.y - 150 }, to: { ...lead.pos }, color: 0x9fe8ff });
    path.forEach((e, k) => {
      if (k > 0) w.events.push({ type: "chain", from: { ...path[k - 1]!.pos }, to: { ...e.pos }, color: 0x9fe8ff });
      this.hit(e, THUNDER.power * Math.pow(THUNDER.falloff, k), "lightning", k === 0);
    });
  }

  /** Shadow Storm's blade struck `target` (paired): it may throw the path's arc, which builds the storm. */
  bladeArc(target: Combatant): void {
    const w = this.world;
    if (this.a.path !== "stormblade" || !this.a.paired) return;
    if (!w.rng.chance(STORMBLADE_CHAIN_CHANCE)) return;
    const others = this.foesNear(target.pos, 160).filter((o) => o.id !== target.id);
    let to = target;
    if (others.length > 0) {
      const o = others[0]!;
      w.events.push({ type: "chain", from: { ...target.pos }, to: { ...o.pos }, color: 0x4ee6ff });
      this.hit(o, 0.6, "lightning", false, true);
      to = o;
    }
    this.onArc(to, true);
  }

  // ---------------------------------------------------------------- Sunfire

  /** The path's burn took hold on `target` (one stack); `full` sets it at full stacks (the pairing). */
  onBurn(target: Combatant, full = false): void {
    if (this.a.path !== "infernal" || target.dead) return;
    const need = SUNFIRE.stacks[this.a.rank] ?? 6;
    const n = full ? need : (this.stacks.get(target.id) ?? 0) + 1;
    if (n < need) {
      this.stacks.set(target.id, n);
      return;
    }
    this.stacks.delete(target.id);
    const w = this.world;
    const at = { ...target.pos };
    const hit = this.foesNear(at, SUNFIRE.radius);
    this.send(at, SUNFIRE.radius, hit, n, full);
    w.events.push({ type: "hazard", pos: { ...at }, radius: SUNFIRE.radius, kind: "fire", duration: 0.4 });
    for (const e of hit) {
      this.hit(e, SUNFIRE.power, "fire", e === target);
      if (!e.dead) addStatus(e, { kind: "burn", remaining: 3, value: w.player.stats.attack * INFERNAL_BURN_FRACTION * SUNFIRE.burn * this.power, sourceId: w.player.id });
    }
  }

  // ---------------------------------------------------------------- Event Horizon

  /** A foe the path executed (or the paired collapse did): a singularity opens where it fell. */
  onExecute(at: Vec2, paired = false): void {
    if (this.a.path !== "voidfang") return;
    if (this.holes.length >= HORIZON.max) return;
    const w = this.world;
    const caught = this.foesNear(at, HORIZON.radius);
    this.holes.push({ pos: { ...at }, until: w.time + HORIZON.time, next: 0, paired });
    this.send(at, HORIZON.radius, caught, this.holes.length, paired);
  }

  /** Executes `target` for the path (never a boss), opening its singularity. */
  execute(target: Combatant, paired: boolean): void {
    const w = this.world;
    if (target.dead || target.kind === "boss") return;
    const at = { ...target.pos };
    w.events.push({ type: "hit", targetId: target.id, sourceId: w.player.id, amount: Math.round(target.hp), crit: true, pos: { ...target.pos }, element: "void", faction: "enemy", targetKind: target.kind, heavy: true });
    target.hp = 0;
    w.kill(target, w.player.id);
    this.onExecute(at, paired);
  }

  /** Paired Void Collapse struck `target`: below the threshold (not a boss), it is executed. */
  collapseStrike(target: Combatant): void {
    if (this.a.path !== "voidfang" || !this.a.paired || target.dead || target.kind === "boss") return;
    if (target.hp / target.stats.maxHp < VOIDFANG_EXECUTE_THRESHOLD) this.execute(target, true);
  }

  update(dt: number): void {
    if (this.holes.length === 0) return;
    const w = this.world;
    for (let i = this.holes.length - 1; i >= 0; i--) {
      const h = this.holes[i]!;
      if (w.time >= h.until || w.phase === "victory" || w.phase === "defeat") {
        this.holes.splice(i, 1);
        continue;
      }
      const near = this.foesNear(h.pos, HORIZON.radius);
      for (const e of near) {
        if (e.kind === "boss" || e.enemy?.sovPart?.fixture) continue;
        const dx = h.pos.x - e.pos.x;
        const dy = h.pos.y - e.pos.y;
        const len = Math.hypot(dx, dy);
        if (len <= HORIZON.core * 0.4) continue;
        const step = Math.min(len - HORIZON.core * 0.4, HORIZON.pull * dt);
        e.pos.x += (dx / len) * step;
        e.pos.y += (dy / len) * step;
      }
      h.next -= dt;
      if (h.next > 0) continue;
      h.next = HORIZON.tick;
      for (const e of near) {
        this.hit(e, HORIZON.power, "void", false);
        if (!e.dead && e.kind !== "boss" && e.hp / e.stats.maxHp < VOIDFANG_EXECUTE_THRESHOLD) this.execute(e, h.paired);
      }
    }
  }

  /** A signature skill's blow landed (SignatureRuntime.strike): its pairing, if this is the paired skill. */
  onSignatureHit(sig: SignatureId, target: Combatant): void {
    if (!this.a.paired || sig !== this.pairedSig) return;
    if (this.a.path === "stormblade") this.bladeArc(target);
    else if (this.a.path === "infernal") this.onBurn(target, true);
    else this.collapseStrike(target);
  }
}
