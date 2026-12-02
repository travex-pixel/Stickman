import { TIP_SEEN_LIMIT } from "../data/monarch";
import type { Profile } from "./profile";

/**
 * Repeatable tips: a line that teaches something (an elite's affix, a boss's counter, a readiness
 * hint) is worth reading a few times, not every time. Each showing is counted in
 * `tutorial.tipsSeen` under a stable id, and a tip stops once it has shown TIP_SEEN_LIMIT times.
 * First-time teaching (the guided lessons, a new species' reveal) is not a tip and never stops.
 *
 * Ids in use:
 * - `elite:<affix>`: the elite note ("Elite: Armored Crown Arbalest. Shrugs off light hits...").
 * - `counter:<bossDefId>`: a boss's counter line at the start of its fight.
 * - `depth:<twist>`: a Rift Depth's rule, said as farming crosses into it.
 * - `ready:<id>`: a readiness tip on the boss sheet or the defeat card.
 * - `essence_lingers`, `boss_essence`, `shadow_fallen`, `perfect_dodge`, `focus`: battle lines.
 * - `offer:autobind`: the one-time offer of auto-bind (limit 1).
 * - `dot:weapon_path`: the Skills tab's dot for an unchosen weapon path (limit 1).
 */
export function tipSeenCount(p: Profile, id: string): number {
  return p.tutorial.tipsSeen?.[id] ?? 0;
}

/** Whether tip `id` may still show. */
export function tipOpen(p: Profile, id: string, limit = TIP_SEEN_LIMIT): boolean {
  return tipSeenCount(p, id) < limit;
}

/** Counts one showing of `id` and returns whether it was still open (and so is shown now). */
export function takeTip(p: Profile, id: string, limit = TIP_SEEN_LIMIT): boolean {
  if (!tipOpen(p, id, limit)) return false;
  p.tutorial.tipsSeen ??= {};
  p.tutorial.tipsSeen[id] = tipSeenCount(p, id) + 1;
  return true;
}

/** The Skills tab's dot for an unchosen weapon path: shown until Skills is first opened (limit 1). */
export const WEAPON_PATH_DOT = "dot:weapon_path";

/** Retires `id` for good (a one-time offer answered, a dot whose news was read). */
export function retireTip(p: Profile, id: string, limit = TIP_SEEN_LIMIT): void {
  p.tutorial.tipsSeen ??= {};
  p.tutorial.tipsSeen[id] = Math.max(tipSeenCount(p, id), limit);
}
