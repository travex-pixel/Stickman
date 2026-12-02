import type { World } from "../engine/World";
import type { Combatant } from "../entities/types";
import { clamp, dist } from "../engine/math";
import { summonDef } from "../data/summons";
import { addStatus } from "../combat/statuses";
import { factionWithin, hostilesWithin, isHidden, lowestHpFraction, mostDangerous, nearestHostile } from "../combat/targeting";
import { ARENA } from "../engine/World";
import { PART_REACH, priorityPart } from "../bosses/sovereigns";
import { isSovereignShadow, sovereignShadowTurn, tickSovereignKit } from "./sovereignShadows";
import { legendMight, secondDecree } from "./crowns";

/**
 * Summons are first-class combatants with their own AI per role and a shared command layer.
 *  follow     - stay near the warrior, engage only what comes close
 *  aggressive - hunt anything on the field
 *  guard      - hold a position between the warrior and the nearest threat
 */
export function updateSummonAi(world: World, s: Combatant, dt: number): void {
  const sum = s.summon;
  if (!sum) return;
  const def = summonDef(s.defId);
  sum.abilityCooldown = Math.max(0, sum.abilityCooldown - dt);
  // A Sovereign shadow's own clocks run whatever it is doing (striking, casting, staggered).
  const sovereign = isSovereignShadow(s.defId) && !sum.temporary;
  if (sovereign) tickSovereignKit(s, dt);
  if (s.state === "stagger" || s.state === "hit") {
    if (s.stateTime >= s.stateDuration) world.setState(s, "idle");
    return;
  }
  if (s.state === "windup" || s.state === "attack" || s.state === "recover") {
    world.progressAttack(s);
    return;
  }
  if (s.state === "cast") {
    if (s.stateTime >= s.stateDuration) world.setState(s, "idle");
    return;
  }
  if (s.state === "dodge") {
    if (s.stateTime >= s.stateDuration) world.setState(s, "idle");
    return;
  }
  if (s.state === "victory") {
    world.stop(s);
    if (s.stateTime >= s.stateDuration) world.setState(s, "idle");
    return;
  }

  const player = world.player;
  if (sum.role === "support") {
    // The banner's colours: allies near it strike harder (refreshed twice a second).
    sum.pulse = (sum.pulse ?? 0) - dt;
    if (sum.pulse <= 0) {
      sum.pulse = 0.5;
      for (const o of world.entities.values()) {
        if (o.dead || o.faction !== s.faction || dist(o.pos, s.pos) > SUPPORT_RADIUS) continue;
        addStatus(o, { kind: "rally", remaining: 0.8, value: 0.12, sourceId: s.id });
      }
    }
  }
  const engageRadius = sum.command === "aggressive" ? Infinity : sum.command === "guard" ? 150 : 200;
  const anchor = sum.command === "guard" || sum.role === "sentinel" ? guardAnchor(world, s) : player.pos;

  let target: Combatant | null = null;
  const enemiesNearAnchor = hostilesWithin({ pos: anchor, faction: "ally" }, world.entities.values(), engageRadius);
  if (enemiesNearAnchor.length > 0) {
    switch (sum.role) {
      case "reaper":
        target = lowestHpFraction(s, enemiesNearAnchor, Infinity) ?? nearestHostile(s, enemiesNearAnchor);
        break;
      case "ranger":
        target = mostDangerous(s, enemiesNearAnchor) ?? nearestHostile(s, enemiesNearAnchor);
        break;
      default:
        target = nearestHostile(s, enemiesNearAnchor);
    }
  }
  // A Sovereign's charging rod or kneeling courtier is cut down first: anywhere on the field under
  // the Aggressive command, close by otherwise, never by a guard holding its post.
  if (world.boss?.boss?.sov && sum.command !== "guard" && sum.role !== "sentinel") {
    const part = priorityPart(world, s.pos, sum.command === "aggressive" ? Infinity : PART_REACH);
    if (part) target = part;
  }
  // The player's focus overrides role targeting, except for a guard holding its post.
  const focus = world.focusTarget();
  if (focus && sum.command !== "guard" && sum.role !== "sentinel") target = focus;
  s.targetId = target ? target.id : -1;

  // Active abilities. A Sovereign shadow wields its own kit: two actives, its ultimate.
  if (sovereign) {
    if (target && sovereignShadowTurn(world, s, target)) return;
  } else if (target && sum.abilityCooldown <= 0 && tryActive(world, s, target, enemiesNearAnchor)) {
    sum.abilityCooldown = def.active.cooldown;
    return;
  }

  if (!target) {
    const home = sum.command === "guard" ? anchor : { x: player.pos.x - 46 - (s.id % 3) * 22, y: clamp(player.pos.y + ((s.id % 2) * 2 - 1) * 26, ARENA.minY, ARENA.maxY) };
    if (dist(s.pos, home) > 14) world.moveToward(s, home, dt, 1);
    else {
      world.stop(s);
      s.facing = player.facing;
    }
    return;
  }

  const d = dist(s.pos, target.pos);
  if (sum.role === "support") {
    // Stay at the warrior's shoulder, where the banner covers them; fight only what comes close.
    const post = { x: clamp(player.pos.x - player.facing * 34, ARENA.minX, ARENA.maxX), y: clamp(player.pos.y + 18, ARENA.minY, ARENA.maxY) };
    if (d > s.stats.range + target.radius && dist(s.pos, post) > 20) {
      world.moveToward(s, post, dt, 1);
      return;
    }
  }
  const isRanged = sum.role === "ranger" || sum.role === "arcanist" || sum.role === "caller";
  if (isRanged) {
    const preferred = s.stats.range * 0.75;
    if (d < preferred * 0.45) {
      world.moveAway(s, target.pos, dt, 0.8);
      return;
    }
    if (d > s.stats.range) {
      world.moveToward(s, target.pos, dt, 1);
      return;
    }
    world.stop(s);
    s.facing = target.pos.x >= s.pos.x ? 1 : -1;
    if (s.attackCooldown <= 0) {
      world.beginAttack(s, target, 0.25, 0.1, 0.2);
      world.setAttackHit(s, () => {
        const t = world.entities.get(s.pendingTargetId) ?? target;
        if (sum.role === "ranger") {
          const p = world.spawnProjectile(s, { x: t.pos.x, y: t.pos.y }, 640, "arrow", 1);
          p.pierce = s.defId === "veilshot" ? 0 : 1;
        } else if (sum.role === "caller") {
          world.spawnProjectile(s, { x: t.pos.x, y: t.pos.y }, 420, "shard", 0.9);
        } else {
          world.spawnProjectile(s, { x: t.pos.x, y: t.pos.y }, 330, "ember", 1, 1);
        }
      });
    }
    return;
  }

  // Melee roles
  if (d > s.stats.range + target.radius * 0.5) {
    world.moveToward(s, target.pos, dt, 1);
    return;
  }
  world.stop(s);
  s.facing = target.pos.x >= s.pos.x ? 1 : -1;
  if (s.attackCooldown <= 0) {
    const fast = sum.role === "reaper";
    world.beginAttack(s, target, fast ? 0.1 : 0.3, 0.1, fast ? 0.12 : 0.3);
  }
}

function guardAnchor(world: World, s: Combatant): { x: number; y: number } {
  const player = world.player;
  const threat = nearestHostile(player, world.entities.values());
  if (!threat) return { x: player.pos.x + player.facing * 40, y: player.pos.y };
  const dx = threat.pos.x - player.pos.x;
  const dy = threat.pos.y - player.pos.y;
  const len = Math.hypot(dx, dy) || 1;
  const off = Math.min(70, len * 0.5);
  return { x: player.pos.x + (dx / len) * off + (s.id % 2) * 10, y: clamp(player.pos.y + (dy / len) * off, ARENA.minY, ARENA.maxY) };
}

function tryActive(world: World, s: Combatant, target: Combatant, nearby: Combatant[]): boolean {
  const sum = s.summon!;
  switch (s.defId) {
    case "husk_blade":
    case "gravewalker": {
      const threshold = s.defId === "gravewalker" ? 0.4 : 0.3;
      // Bosses are fair game once they are worn down to half (a finisher, not a free execute).
      const victim = nearby.find((e) => e.hp / e.stats.maxHp < threshold && e.kind !== "boss") ?? (target.hp / target.stats.maxHp < (target.kind === "boss" ? 0.5 : threshold) ? target : null);
      if (!victim) return false;
      const from = { ...s.pos };
      s.pos.x = victim.pos.x - (victim.pos.x >= s.pos.x ? 1 : -1) * (victim.radius + 10);
      s.pos.y = victim.pos.y;
      s.prevPos = { ...s.pos };
      s.facing = victim.pos.x >= s.pos.x ? 1 : -1;
      world.events.push({ type: "dodge", id: s.id, from, to: { ...s.pos } });
      world.events.push({ type: "summon_ability", id: s.id, defId: s.defId, ability: s.defId === "gravewalker" ? "Death Mark" : "Culling Step", pos: { ...s.pos } });
      const power = s.defId === "gravewalker" ? 3.5 : 2.5;
      const res = world.dealDamage(s, victim, power, "physical", true);
      if (s.defId === "gravewalker" && res && victim.dead) sum.abilityCooldown = 0.01;
      world.setState(s, "attack", 0.25);
      return true;
    }
    case "ember_herald": {
      // Pyre Rain: three columns of fire on the thickest knots of enemies.
      const foes = world.enemies().filter((e) => !isHidden(e));
      if (foes.length < 2 && target.kind !== "boss") return false;
      const spots = foes
        .map((e) => ({ e, n: factionWithin(e.pos, "enemy", world.entities.values(), 70).length }))
        .sort((a, b) => b.n - a.n)
        .slice(0, 3)
        .map((x) => ({ ...x.e.pos }));
      for (const at of spots) {
        world.addTelegraph(at, 60, 0.5, "circle", 1, 0, 0xd9823f, false);
        world.schedule(0.5, () => {
          if (s.dead) return;
          for (const e of factionWithin(at, "enemy", world.entities.values(), 60)) world.dealDamage(s, e, 1.6, "fire", true);
          world.addHazard(at, 52, 4, s.stats.attack * 0.6, "ally", s.id, "fire");
        });
      }
      world.events.push({ type: "summon_ability", id: s.id, defId: s.defId, ability: "Pyre Rain", pos: { ...s.pos } });
      world.setState(s, "cast", 0.6);
      return true;
    }
    case "banner_bearer": {
      // Rallying Cry: when the army is hurting or a boss is on the field.
      const allies = Array.from(world.entities.values()).filter((o) => !o.dead && o.faction === s.faction && (o.kind === "player" || o.kind === "summon"));
      const hurting = allies.some((o) => o.hp / o.stats.maxHp < 0.7);
      if (!hurting && !world.boss) return false;
      for (const o of allies) {
        const heal = Math.round(o.stats.maxHp * 0.12);
        o.hp = Math.min(o.stats.maxHp, o.hp + heal);
        world.events.push({ type: "heal", targetId: o.id, amount: heal, pos: { ...o.pos } });
        addStatus(o, { kind: "haste", remaining: 4, value: 0.25, sourceId: s.id });
      }
      world.events.push({ type: "summon_ability", id: s.id, defId: s.defId, ability: "Rallying Cry", pos: { ...s.pos } });
      world.setState(s, "cast", 0.5);
      return true;
    }
    case "crownless_king": {
      // Royal Decree: a lane through the thickest enemies, struck after a breath.
      const foes = world.enemies().filter((e) => !isHidden(e));
      if (foes.length === 0) return false;
      let bestY = target.pos.y;
      let bestN = 0;
      for (const f of foes) {
        const n = foes.filter((o) => Math.abs(o.pos.y - f.pos.y) < 22).length;
        if (n > bestN) {
          bestN = n;
          bestY = f.pos.y;
        }
      }
      if (bestN < 2 && !world.boss) return false;
      const y = bestY;
      world.addTelegraph({ x: ARENA.minX, y }, 22, 0.6, "line", 1, ARENA.maxX - ARENA.minX, 0xe9c97a, false);
      world.schedule(0.6, () => {
        if (s.dead) return;
        // Crowned, the King strikes with a Sovereign's might, and a second lane falls (The King Returns).
        const might = legendMight(world, s);
        for (const e of world.entities.values()) if (!e.dead && e.faction === "enemy" && Math.abs(e.pos.y - y) < 22) world.dealDamage(s, e, 2.6, "void", true, might);
        world.events.push({ type: "shake", strength: 6 });
        if ((s.summon?.crown ?? 0) >= 1) secondDecree(world, s, y);
      });
      world.events.push({ type: "summon_ability", id: s.id, defId: s.defId, ability: "Royal Decree", pos: { ...s.pos } });
      world.setState(s, "cast", 0.6);
      return true;
    }
    case "tidestalker": {
      // Dive the backline: the ranged or casting enemy furthest from the warrior.
      let victim: Combatant | null = null;
      let far = -1;
      for (const e of world.entities.values()) {
        if (e.dead || e.faction === s.faction || isHidden(e) || e.kind === "boss") continue;
        const back = e.enemy && (e.enemy.archetype === "ranger" || e.enemy.archetype === "arcanist" || e.enemy.archetype === "summoner");
        if (!back) continue;
        const dd = Math.abs(e.pos.x - world.player.pos.x);
        if (dd > far) {
          far = dd;
          victim = e;
        }
      }
      // No backline left: it ambushes a boss from behind instead.
      if (!victim) {
        const boss = world.boss;
        if (!boss || isHidden(boss)) return false;
        victim = boss;
      }
      const from = { ...s.pos };
      const behind = victim.pos.x >= world.player.pos.x ? 1 : -1;
      s.pos.x = clamp(victim.pos.x + behind * (victim.radius + 14), ARENA.minX, ARENA.maxX);
      s.pos.y = victim.pos.y;
      s.prevPos = { ...s.pos };
      s.facing = victim.pos.x >= s.pos.x ? 1 : -1;
      world.events.push({ type: "dodge", id: s.id, from, to: { ...s.pos } });
      world.events.push({ type: "hazard", pos: { ...s.pos }, radius: 34, kind: "tide", duration: 0.4 });
      world.events.push({ type: "summon_ability", id: s.id, defId: s.defId, ability: "Riptide Ambush", pos: { ...s.pos } });
      world.dealDamage(s, victim, 2.2, "physical", true);
      addStatus(victim, { kind: "slow", remaining: 2.5, value: 0.4, sourceId: s.id });
      world.setState(s, "attack", 0.25);
      return true;
    }
    case "ashborn_bulwark": {
      const close = hostilesWithin(s, world.entities.values(), 130);
      const bossClose = close.some((e) => e.kind === "boss");
      if (close.length < 2 && !bossClose && !(world.player.hp / world.player.stats.maxHp < 0.4 && close.length >= 1)) return false;
      // A boss shrugs a taunt off sooner.
      for (const e of close) addStatus(e, { kind: "taunt", remaining: e.kind === "boss" ? 2 : 4, value: 1, sourceId: s.id });
      addStatus(s, { kind: "shield", remaining: 6, value: Math.round(s.stats.maxHp * 0.3), sourceId: s.id });
      world.events.push({ type: "summon_ability", id: s.id, defId: s.defId, ability: "Ember Taunt", pos: { ...s.pos } });
      world.events.push({ type: "shield", id: s.id, pos: { ...s.pos } });
      world.setState(s, "cast", 0.5);
      return true;
    }
    case "veilshot": {
      const victim = mostDangerous(s, world.entities.values());
      if (!victim) return false;
      addStatus(victim, { kind: "mark", remaining: 8, value: 0.2, sourceId: s.id });
      world.events.push({ type: "summon_ability", id: s.id, defId: s.defId, ability: "Piercing Mark", pos: { ...victim.pos } });
      world.events.push({ type: "chain", from: { ...s.pos }, to: { ...victim.pos }, color: 0xb48cff });
      world.setState(s, "cast", 0.35);
      return true;
    }
    case "ember_acolyte": {
      const cluster = factionWithin(target.pos, "enemy", world.entities.values(), 70);
      if (cluster.length < 2 && target.kind !== "boss") return false;
      world.addTelegraph(target.pos, 60, 0.5, "circle", 1, 0, 0xff9b3d, false);
      world.addHazard({ ...target.pos }, 60, 5, s.stats.attack * 0.8, "ally", s.id, "fire");
      world.events.push({ type: "summon_ability", id: s.id, defId: s.defId, ability: "Cinder Bloom", pos: { ...target.pos } });
      world.setState(s, "cast", 0.6);
      return true;
    }
    case "bastion": {
      const p = world.player;
      const threatened = hostilesWithin(p, world.entities.values(), 140).length;
      if (threatened < 1 && p.hp / p.stats.maxHp > 0.6) return false;
      addStatus(p, { kind: "shield", remaining: 6, value: Math.round(p.stats.maxHp * 0.18), sourceId: s.id });
      for (const e of hostilesWithin(s, world.entities.values(), 120)) addStatus(e, { kind: "slow", remaining: 2.5, value: 0.35, sourceId: s.id });
      world.events.push({ type: "summon_ability", id: s.id, defId: s.defId, ability: "Aegis", pos: { ...s.pos } });
      world.events.push({ type: "shield", id: p.id, pos: { ...p.pos } });
      world.setState(s, "cast", 0.45);
      return true;
    }
    case "rift_caller": {
      const lifetime = 9;
      for (const dy of [-26, 26]) {
        const pos = { x: Math.max(ARENA.minX, Math.min(ARENA.maxX, s.pos.x + s.facing * 30)), y: clamp(s.pos.y + dy, ARENA.minY, ARENA.maxY) };
        world.spawnShade(s, pos, lifetime);
      }
      world.events.push({ type: "summon_ability", id: s.id, defId: s.defId, ability: "Muster", pos: { ...s.pos } });
      world.setState(s, "cast", 0.6);
      return true;
    }
    case "hollow_warden": {
      const close = hostilesWithin(s, world.entities.values(), 140);
      if (close.length < 2 && target.kind !== "boss") return false;
      // Crowned, the Warden's verdict falls with a Sovereign's might.
      const might = legendMight(world, s);
      for (const e of close) {
        world.dealDamage(s, e, 3, "void", true, might);
        world.applyKnockback(e, s.pos, 300);
      }
      world.events.push({ type: "summon_ability", id: s.id, defId: s.defId, ability: "Rift Verdict", pos: { ...s.pos } });
      world.events.push({ type: "shake", strength: 10 });
      world.setState(s, "attack", 0.5);
      return true;
    }
    default:
      return false;
  }
}

const SUPPORT_RADIUS = 160;
