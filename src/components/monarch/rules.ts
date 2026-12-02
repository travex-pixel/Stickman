/**
 * The Monarch menus' own small rules: what each button says and whether it is enabled, read from the
 * game's rules (progression/monarch.ts) and never decided here. Kept apart from the sheets so tests
 * can hold every label and every enabled state against the rule it reads.
 */
import type { ReckoningResult } from "@/game/GameController";
import { ENEMIES } from "@/game/data/enemies";
import type { SovereignId } from "@/game/data/sovereigns";
import { AWAKENING_UNLOCK_STAGE, RECKONING_DAILY_KEYS, RECKONING_STAGGER_MULT, RECKONING_STAGGER_SECONDS, RECKONING_TIER_DEFS, isCrownable, type ReckoningTier } from "@/game/data/monarch";
import { RECKONING_STAGE } from "@/game/bosses/reckoning";
import { AWAKEN_POWER_SHARE, CROWN_POWER_SHARE, awakeningCost, awakeningDef, awakeningRank, canAwaken, canStartReckoning, crownOf, type ReckoningTierView } from "@/game/progression/monarch";
import type { PowerSource } from "@/game/progression/stats";
import type { Profile } from "@/game/progression/profile";
import { bestEverStage } from "@/game/progression/signatures";

export const ROMAN = ["", "I", "II", "III", "IV", "V"] as const;

/** A fight's time in the cards' words: "74.7 s". */
export function fmtSeconds(s: number): string {
  return `${s.toFixed(1)} s`;
}

// ---------------------------------------------------------------------------------------------------
// Reckonings

/** The stagger rule, in one plain line. */
export function staggerLine(): string {
  return `Answer a mechanic and it staggers: ×${RECKONING_STAGGER_MULT} damage for ${RECKONING_STAGGER_SECONDS} s.`;
}

/** Whether a win spends a key, in the card's words (the controller spends one on a repeat's win only). */
export function keyLine(firstClear: boolean, keys: number): string {
  if (firstClear) return "A first clear spends no key. Lose, and try again for free.";
  if (keys <= 0) return "No keys left today: a repeat needs one. Keys refill tomorrow.";
  return `A win spends 1 of your ${keys} key${keys === 1 ? "" : "s"} left (${RECKONING_DAILY_KEYS} a day). A loss spends none.`;
}

/** Where an unbound Sovereign is found, in the list's words. */
export function whereToBind(p: Profile, sov: SovereignId): string {
  const name = (ENEMIES[sov]?.name ?? "the Sovereign").replace(/^The /, "");
  if ((p.progress.killsByEnemy[sov] ?? 0) > 0) return "Beaten, never bound: hunt it from the Rift and bind its essence";
  return `Beat stage ${RECKONING_STAGE[sov]} and bind the ${name}`;
}

/** A refusal in a tier cell's few words (the card and the label carry the whole reason). */
export function shortReason(reason: string): string {
  if (/^Clear /.test(reason)) return reason.replace("Reckoning ", "");
  if (/^Keys/.test(reason)) return "No keys";
  if (/^Bind/.test(reason)) return "Bind it first";
  return reason;
}

/**
 * A tier cell's last line: its best once cleared, else "Open" or why it is shut. A cleared tier shut
 * only for want of a key keeps its best (the cell is drawn shut, and the list's head counts the keys).
 */
export function tierCellLine(t: ReckoningTierView): string {
  if (t.best > 0 && (t.open.ok || /^Keys/.test(t.open.reason))) return `Best ${fmtSeconds(t.best)}`;
  return t.open.ok ? "Open" : shortReason(t.open.reason);
}

/** The card's FIGHT: enabled only when the rule allows it and the warrior is farming and on his feet. */
export function fightButton(p: Profile, sov: SovereignId, tier: ReckoningTier, hud: { farming: boolean; alive: boolean }): { enabled: boolean; label: string } {
  const can = canStartReckoning(p, sov, tier);
  if (!can.ok) return { enabled: false, label: can.reason };
  if (!hud.farming) return { enabled: false, label: "Finish this fight first" };
  if (!hud.alive) return { enabled: false, label: "Regrouping…" };
  return { enabled: true, label: "Fight" };
}

/**
 * The result card's way on: the next tier when this win opened one, else the same tier again (free
 * until cleared, then a key). Its label, and whether the rule allows it now.
 */
export function againButton(p: Profile, rk: ReckoningResult): { tier: ReckoningTier; enabled: boolean; label: string; short?: string } {
  const tier: ReckoningTier = rk.won && rk.unlocked ? rk.unlocked : rk.tier;
  const can = canStartReckoning(p, rk.sovereign, tier);
  if (!can.ok) return { tier, enabled: false, label: can.reason };
  // `short`: the words for a phone under 360px wide.
  if (tier !== rk.tier) return { tier, enabled: true, label: `Next: ${RECKONING_TIER_DEFS[tier].name}`, short: `Next: tier ${ROMAN[tier]}` };
  const first = tier > p.modes.reckoning[rk.sovereign].cleared;
  const keys = p.modes.keys.reckoning;
  return { tier, enabled: true, label: `Again${first ? " · free" : ` · ${keys} key${keys === 1 ? "" : "s"}`}` };
}

// ---------------------------------------------------------------------------------------------------
// Awakening

/** The awakening card's line: what opens it, the next rank's cost, or that it is done. */
export function awakeningLine(p: Profile): string {
  const def = awakeningDef(p);
  if (!def) return "";
  if (bestEverStage(p) < AWAKENING_UNLOCK_STAGE) return `Opens at stage ${AWAKENING_UNLOCK_STAGE}: Rift Cores awaken it`;
  const cost = awakeningCost(p);
  if (cost === null) return `Fully awakened · ${def.ruleName}`;
  return `Rank ${ROMAN[awakeningRank(p) + 1]} next · ${cost} Rift Cores${canAwaken(p).ok ? " · ready" : ` · you have ${p.player.riftCores}`}`;
}

// ---------------------------------------------------------------------------------------------------
// Power

/**
 * The Power sheet's rows: every source, with the Monarch update's one source ("monarch") shown as what
 * it is made of: crowned shadows (Army) and the path's awakening (Skills).
 */
export type PowerRowKey = Exclude<PowerSource, "monarch"> | "crowned" | "awakening";

/** The fielded crowned shadows' part and the awakening's part of the monarch multiplier (as monarchDamageMult builds it). */
export function monarchParts(p: Profile): { crowned: number; awakening: number } {
  let crowned = 1;
  for (const s of p.summons.collection) if (s.deployed && isCrownable(s.defId)) crowned *= 1 + (CROWN_POWER_SHARE[crownOf(s)] ?? 0);
  return { crowned, awakening: 1 + (AWAKEN_POWER_SHARE[awakeningRank(p)] ?? 0) };
}

/**
 * The breakdown's rows with "monarch" split in two. The two multiply, so its share is divided in
 * proportion to each one's logarithm (each one's part of the product); both are 0 when it is.
 */
export function powerRows(p: Profile, rows: readonly { source: PowerSource; power: number; share: number }[]): { source: PowerRowKey; power: number; share: number }[] {
  const out: { source: PowerRowKey; power: number; share: number }[] = [];
  for (const r of rows) {
    if (r.source !== "monarch") {
      out.push({ source: r.source, power: r.power, share: r.share });
      continue;
    }
    const m = monarchParts(p);
    const lc = Math.log(m.crowned);
    const la = Math.log(m.awakening);
    const k = lc + la > 0 ? lc / (lc + la) : 0;
    const rest = lc + la > 0 ? 1 - k : 0;
    out.push({ source: "crowned", power: r.power * k, share: r.share * k });
    out.push({ source: "awakening", power: r.power * rest, share: r.share * rest });
  }
  return out;
}
