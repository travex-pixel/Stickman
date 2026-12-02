"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Icon, type IconName } from "@/components/ui/Icon";
import { HoldButton } from "@/components/ui/HoldButton";
import { Ticker } from "@/components/ui/Ticker";
import { CurrencyGlyph } from "@/components/ui/Currency";
import { useController, useProfileRef } from "@/hooks/useGame";
import { replayClass, useShake } from "@/hooks/useShake";
import { useShortScreen } from "@/hooks/useShortScreen";
import type { UpgradeableStat } from "@/game/data/ids";
import { STAT_LABEL } from "@/game/data/equipment";
import { aetherFor, canAscend, romanAscension, spendableAether } from "@/game/progression/ascension";
import { bestStatBuy, computePlayerStats, isStatUnlocked, profilePower, MILESTONE_EVERY, MILESTONE_MULT, statAtCeiling, statRoad, statRoadText, statUnlockRule, statUpgradeCost, statCap } from "@/game/progression/stats";
import type { Profile } from "@/game/progression/profile";
import { canAttemptTrial, nextRankStep, rankLetter } from "@/game/progression/ranks";
import { nextGoal } from "@/game/progression/milestones";
import { buyMaxPreview } from "@/game/progression/upgrades";
import type { SovereignId } from "@/game/data/sovereigns";
import type { ReckoningTier } from "@/game/data/monarch";
import { fmt, fmtStat } from "@/lib/format";
import { cn } from "@/lib/cn";

const STATS: UpgradeableStat[] = ["attack", "maxHp", "defense", "attackSpeed", "critChance", "critDamage"];
/** Sentence case, short enough for a half-width cell on a 320px phone. */
const LABEL: Record<UpgradeableStat, string> = { attack: "Attack", maxHp: "Health", defense: "Defence", attackSpeed: "Attack speed", critChance: "Crit rate", critDamage: "Crit damage" };
const NARROW: Partial<Record<UpgradeableStat, string>> = { attackSpeed: "Speed", critDamage: "Crit dmg" };
/** From 360 to 399px the stat glyph takes the room the long names had: "Attack spe..." in review. */
const MID: Partial<Record<UpgradeableStat, string>> = { attackSpeed: "Atk speed", critDamage: "Crit dmg" };
/** A glyph per stat, before its name from 360px up: the grid reads as a game's, not a dashboard's. */
const STAT_ICON: Record<UpgradeableStat, IconName> = { attack: "sword", maxHp: "heart", defense: "shield", attackSpeed: "speed", critChance: "crit", critDamage: "critdmg" };
/** Stats whose every 25th level multiplies them: their cells carry a gold milestone line. */
const MILESTONE_STATS: UpgradeableStat[] = ["attack", "maxHp"];

/** How a stat cell buys: one level per step of a hold, or every level gold allows in one tap. Kept for the session. */
type BuyMode = "one" | "max";
let chosenBuyMode: BuyMode = "one";

/** Objective: get stronger now. Primary action: hold a stat. */
export default function HeroPanel() {
  const c = useController();
  const profile = useProfileRef();
  const short = useShortScreen();
  const [buyMode, setBuyMode] = useState<BuyMode>(chosenBuyMode);
  const toggleBuy = () => {
    chosenBuyMode = buyMode === "one" ? "max" : "one";
    setBuyMode(chosenBuyMode);
  };
  const stats = computePlayerStats(profile);
  const power = profilePower(profile);
  // Until the first purchase, a caption teaches the hold.
  const upgraded = STATS.some((s) => profile.player.statLevels[s] > 1);
  // The best buy, marked with the lozenge: the most Power per gold among what is affordable now.
  const bestBuy = bestStatBuy(profile);
  return (
    <div className={cn("flex flex-col h-full min-h-0 px-4", short ? "pt-2" : "pt-4")}>
      <div className={cn("flex items-end justify-between gap-3 shrink-0", short ? "mb-1" : "mb-3")}>
        <PowerReadout power={power} short={short} bare={short && upgraded} onOpen={() => c.openPower()} />
        <div className="flex items-center gap-2 min-w-0">
          {upgraded && <BuyModeToggle mode={buyMode} onToggle={toggleBuy} />}
          <AscendBadge />
          <RankBadge />
        </div>
      </div>
      {upgraded && <NextGoal />}
      <div className="grid grid-cols-2 grid-rows-3 flex-1 min-h-0 -mx-4 shadow-[inset_0_1px_0_var(--line)]">
        {STATS.map((s, i) => (
          <StatCell key={s} stat={s} index={i} profile={profile} value={stats[s]} max={buyMode === "max"} best={s === bestBuy} onUpgrade={() => c.upgradeStat(s).ok} onBuyMax={() => c.buyMaxStat(s).levels > 0} onDenied={() => c.audio.play("error", { volume: 0.3, minInterval: 200 })} onRoad={(road, text) => (road === "limit-ready" ? c.openAscension() : c.toast(text, "info"))} />
        ))}
      </div>
      {!upgraded && !short && (
        <p className="t-label text-t2 shrink-0 flex h-7 items-center gap-2" data-testid="hold-hint">
          <span className="lozenge" aria-hidden="true" />
          Hold a stat to upgrade it; it keeps buying while you hold.
        </p>
      )}
    </div>
  );
}

/** Derived stats after `levels` more levels of `stat`, so the cell can show what the hold (or Buy max) will buy. */
function previewNext(profile: Profile, stat: UpgradeableStat, levels = 1) {
  const clone: Profile = { ...profile, player: { ...profile.player, statLevels: { ...profile.player.statLevels, [stat]: profile.player.statLevels[stat] + levels } } };
  return computePlayerStats(clone);
}

/**
 * Buy ×1 or Buy max: in max, a tap on a stat buys every level gold allows (to its cap), and each
 * cell says beforehand how many and for how much. The hold, one level at a time, is the other mode.
 */
function BuyModeToggle({ mode, onToggle }: { mode: BuyMode; onToggle: () => void }) {
  const max = mode === "max";
  return (
    <button
      className={cn("press-pill flex h-11 shrink-0 items-center gap-1.5 t-label whitespace-nowrap", max ? "text-gold" : "text-t1")}
      onClick={onToggle}
      data-testid="buy-mode"
      data-mode={mode}
      aria-pressed={max}
      aria-label={max ? "Buying max: a tap buys every level you can afford. Tap to buy one level at a time" : "Buying one level at a time. Tap to buy max"}
    >
      {max && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" />}
      <span className="hidden min-[360px]:inline text-t2">Buy</span>
      {max ? "Max" : "×1"}
    </button>
  );
}

function fmtDelta(stat: UpgradeableStat, d: number): string {
  if (stat === "critChance") return `+${(d * 100).toFixed(1)}`;
  if (stat === "critDamage") return `+${Math.round(d * 100)}`;
  if (stat === "attackSpeed") return `+${d.toFixed(2)}`;
  return `+${d >= 100 ? fmt(d) : d >= 10 ? Math.round(d) : Number(d.toFixed(1))}`;
}

interface CellProps {
  stat: UpgradeableStat;
  index: number;
  profile: Profile;
  value: number;
  /** Buy max: a tap buys every level gold allows; the cell shows how many and the cost first. */
  max: boolean;
  /** The cheapest affordable upgrade: marked so the eye has somewhere to start. */
  best: boolean;
  onUpgrade: () => boolean;
  onBuyMax: () => boolean;
  onDenied: () => void;
  /** A tap on a stat at its end: what raises it ("limit-ready" opens Ascension) or why it stops. */
  onRoad: (road: string, explain: string) => void;
}

/**
 * One stat, and the whole cell is the hold target. Label and level, the value with what one more
 * level adds, the cost as a gold-tint pill. A 1px gold line along the foot shows the way to the
 * next milestone; reaching it tints the cell once.
 */
function StatCell({ stat, index, profile, value, max, best, onUpgrade, onBuyMax, onDenied, onRoad }: CellProps) {
  const level = profile.player.statLevels[stat];
  const cap = statCap(profile, stat);
  const cost = statUpgradeCost(stat, level);
  // At its level cap, or its value already at the ceiling (3.2 attacks a second, 85% crit): either
  // way another level adds nothing, so none is offered.
  const ceiling = statAtCeiling(profile, stat);
  const capped = level >= cap || ceiling;
  const affordable = profile.player.gold >= cost;
  const unlocked = isStatUnlocked(profile, stat);
  // In Buy max: exactly what a tap would buy (the hold's own purchase, repeated on a copy).
  const plan = max && unlocked && affordable ? buyMaxPreview(profile, stat) : null;
  const next = previewNext(profile, stat, plan && plan.levels > 0 ? plan.levels : 1)[stat];
  const rule = statUnlockRule(stat);
  const [pill, shake] = useShake<HTMLSpanElement>();
  const tint = useRef<HTMLSpanElement>(null);
  const valueRef = useRef<HTMLSpanElement>(null);
  const milestone = MILESTONE_STATS.includes(stat);
  const lastLevel = useRef(level);
  useEffect(() => {
    if (milestone && level > lastLevel.current && Math.floor(level / MILESTONE_EVERY) > Math.floor(lastLevel.current / MILESTONE_EVERY)) {
      replayClass(tint.current, "milestone-tint");
      replayClass(valueRef.current, "milestone-pop");
    }
    lastLevel.current = level;
  }, [level, milestone]);
  const edges = cn("relative min-w-0 min-h-0 shadow-[inset_0_-1px_0_var(--line)]", index % 2 === 0 && "after:absolute after:right-0 after:top-0 after:bottom-0 after:w-px after:bg-[var(--line)] after:content-['']");
  const label = (
    <>
      {/* The full names need about 440px once a cost runs to four figures ("Attack sp…" at 412). */}
      <span className="hidden min-[440px]:inline">{LABEL[stat]}</span>
      <span className="hidden min-[360px]:inline min-[440px]:hidden">{MID[stat] ?? LABEL[stat]}</span>
      <span className="min-[360px]:hidden">{NARROW[stat] ?? LABEL[stat]}</span>
    </>
  );
  if (!unlocked && rule) {
    return (
      <div className={cn(edges, "flex items-center justify-between gap-2 px-3 min-[360px]:px-4")} data-testid={`stat-card-${stat}`}>
        <span className="flex flex-col min-w-0">
          <span className="t-label text-t2 flex items-center gap-1.5 min-w-0">
            <Icon name={STAT_ICON[stat]} size={13} className="shrink-0 hidden min-[360px]:block" />
            <span className="truncate">{label}</span>
          </span>
          <span className="t-caption text-t3 truncate">
            {STAT_LABEL[rule.requires]} Lv {rule.level}
          </span>
        </span>
        <Icon name="lock" size={16} className="shrink-0 text-t3" />
      </div>
    );
  }
  const toNext = (level % MILESTONE_EVERY) / MILESTONE_EVERY;
  // The road: "Lv 118 of 120" near the cap; at its end, what raises it and where.
  const road = statRoad(profile, stat);
  const roadText = statRoadText(road, LABEL[stat]);
  if (capped) {
    const ready = road.kind === "limit" && road.ready;
    return (
      <div className={edges} data-testid={`stat-card-${stat}`}>
        <button className="press-fill absolute inset-0 flex items-center justify-between gap-1.5 px-3 min-[400px]:px-4 text-left" onClick={() => onRoad(ready ? "limit-ready" : road.kind, roadText?.explain ?? `${LABEL[stat]} is at its cap.`)} data-guide={`upgrade-${stat}`} data-testid={`upgrade-${stat}`} aria-label={roadText?.explain ?? `${STAT_LABEL[stat]} is at its cap`}>
          <span className="relative flex flex-col min-w-0">
            <span className="t-label text-t2 flex items-center gap-1.5 min-w-0">
              <Icon name={STAT_ICON[stat]} size={13} className="shrink-0 hidden min-[360px]:block" />
              <span className="truncate">{label}</span>
            </span>
            <span data-testid={`stat-value-${stat}`}>
              <Ticker value={value} format={(v) => fmtStat(stat, v)} className="t-num-serif text-t1" />
            </span>
          </span>
          <span className="relative shrink-0 flex flex-col items-end gap-px min-w-0">
            <span className="flex items-center h-8 px-2.5 t-num-m text-t3">Max</span>
            <span className={cn("t-caption tnum pr-2 truncate max-w-[96px]", ready ? "text-gold" : "text-t3")} data-testid={`stat-level-${stat}`}>
              {roadText?.caption ?? `Lv ${level}`}
            </span>
          </span>
        </button>
      </div>
    );
  }
  const deny = () => {
    shake();
    onDenied();
  };
  if (max) {
    const levels = plan?.levels ?? 0;
    return (
      <div className={edges} data-testid={`stat-card-${stat}`}>
        <button
          type="button"
          className="press-fill absolute inset-0 flex items-center justify-between gap-1.5 px-3 min-[400px]:px-4 text-left select-none"
          onClick={() => (levels > 0 ? onBuyMax() : deny())}
          data-guide={`upgrade-${stat}`}
          data-testid={`upgrade-${stat}`}
          data-max-levels={levels}
          data-max-cost={plan?.cost ?? 0}
          aria-label={levels > 0 ? `Buy max: ${STAT_LABEL[stat]} +${levels} level${levels === 1 ? "" : "s"} for ${fmt(plan!.cost)} gold` : `${STAT_LABEL[stat]}: the next level costs ${fmt(cost)} gold`}
        >
          <span ref={tint} className="pointer-events-none absolute inset-0 bg-[var(--tint-gold)] opacity-0" aria-hidden="true" />
          <span className="relative flex flex-col min-w-0">
            <span className="t-label text-t2 flex items-center gap-1.5 min-w-0">
              <Icon name={STAT_ICON[stat]} size={13} className="shrink-0 hidden min-[360px]:block" />
              <span className="truncate">{label}</span>
            </span>
            <span className="flex items-baseline gap-1.5 min-w-0">
              <span ref={valueRef} className="inline-block origin-left">
                <span data-testid={`stat-value-${stat}`}>
                  <Ticker value={value} format={(v) => fmtStat(stat, v)} className="t-num-serif text-t1" />
                </span>
              </span>
              {levels > 0 && <span className="t-label font-semibold text-jade tnum truncate hidden min-[360px]:inline-block">{fmtDelta(stat, next - value)}</span>}
            </span>
          </span>
          <span className="relative shrink-0 flex flex-col items-end gap-px">
            <span ref={pill} className={cn("relative flex items-center gap-[5px] rounded-full h-8 px-2.5 min-[360px]:px-3 t-num-m", levels > 0 ? "bg-bg-3 text-gold shadow-[inset_0_0_0_1px_rgba(218,184,108,0.45),0_1px_0_rgba(0,0,0,0.5)]" : "bg-bg-2 text-t3")} data-testid={`buy-max-${stat}`}>
              <CurrencyGlyph kind="gold" size={6} className={levels > 0 ? undefined : "!bg-t3"} />
              {fmt(levels > 0 ? plan!.cost : cost)}
            </span>
            <span className={cn("t-caption tnum pr-2", levels > 0 ? "text-gold" : "text-t3")} data-testid={`stat-level-${stat}`}>
              {levels > 0 ? `+${levels} · Lv ${level + levels}` : `Lv ${level}`}
            </span>
          </span>
        </button>
      </div>
    );
  }
  return (
    <div className={edges} data-testid={`stat-card-${stat}`}>
      <HoldButton
        onRepeat={onUpgrade}
        disabled={capped || !affordable}
        onDenied={capped ? undefined : deny}
        className="absolute inset-0 flex items-center justify-between gap-1.5 px-3 min-[400px]:px-4 text-left"
        guide={`upgrade-${stat}`}
        testId={`upgrade-${stat}`}
        label={ceiling ? `${STAT_LABEL[stat]} is at its ceiling: more levels would add nothing` : capped ? `${STAT_LABEL[stat]} is at its cap` : `Upgrade ${STAT_LABEL[stat]} for ${cost} gold`}
      >
        <span ref={tint} className="pointer-events-none absolute inset-0 bg-[var(--tint-gold)] opacity-0" aria-hidden="true" />
        <span className="relative flex flex-col min-w-0">
          <span className="t-label text-t2 flex items-center gap-1.5 min-w-0">
            <Icon name={STAT_ICON[stat]} size={13} className="shrink-0 hidden min-[360px]:block" />
            <span className="truncate">{label}</span>
            {best && <span className="lozenge shrink-0" aria-label="Best buy" data-testid="best-buy" />}
          </span>
          <span className="flex items-baseline gap-1.5 min-w-0">
            <span ref={valueRef} className="inline-block origin-left">
              <span data-testid={`stat-value-${stat}`}>
                <Ticker value={value} format={(v) => fmtStat(stat, v)} className="t-num-serif text-t1" />
              </span>
            </span>
            {!capped && (
              <motion.span key={level} className="t-label font-semibold text-jade tnum truncate hidden min-[360px]:inline-block" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}>
                {fmtDelta(stat, next - value)}
              </motion.span>
            )}
          </span>
        </span>
        <span className="relative shrink-0 flex flex-col items-end gap-px">
          {/* A raised button when it can be bought (filled, with a thin gold ring); flat when it cannot. */}
          <span ref={pill} className={cn("relative flex items-center gap-[5px] rounded-full h-8 px-2.5 min-[360px]:px-3 t-num-m", capped ? "text-t3" : affordable ? "bg-bg-3 text-gold shadow-[inset_0_0_0_1px_rgba(218,184,108,0.45),0_1px_0_rgba(0,0,0,0.5)]" : "bg-bg-2 text-t3")}>
            {capped ? (
              "Max"
            ) : (
              <>
                <Icon name="chevron" size={12} strokeWidth={2.2} className="-rotate-90 -ml-0.5" />
                <CurrencyGlyph kind="gold" size={6} className={affordable ? undefined : "!bg-t3"} />
                {fmt(cost)}
              </>
            )}
          </span>
          {/* The level sits with the price of the next one, so the label never truncates. */}
          <span className={cn("t-caption tnum pr-2", best ? "text-gold" : road.kind === "near" ? "text-t2" : "text-t3")} data-testid={`stat-level-${stat}`}>
            {best && <span className="hidden min-[360px]:inline">Best · </span>}
            {roadText?.caption ?? `Lv ${level}`}
          </span>
        </span>
        {milestone && !capped && (
          <span className="pointer-events-none absolute left-0 bottom-0 h-px w-full origin-left bg-gold" style={{ transform: `scaleX(${toNext})`, transition: "transform 200ms var(--ease)" }} title={`Every ${MILESTONE_EVERY} levels multiply ${STAT_LABEL[stat]} ×${MILESTONE_MULT}`} aria-hidden="true" />
        )}
      </HoldButton>
    </div>
  );
}

/** One quiet pill: the rank, and the trial when it is ready (a gold dot says so). */
function RankBadge() {
  const c = useController();
  const profile = useProfileRef();
  const step = nextRankStep(profile);
  const ready = canAttemptTrial(profile);
  return (
    <button
      className="press-pill flex h-11 items-center min-w-0 t-label text-t1 whitespace-nowrap"
      onClick={() => (ready ? c.startMode("trial") : c.setPanel("rift"))}
      data-testid="rank-badge"
      aria-label={`Ascendant rank ${rankLetter(profile.player.rank)}${ready ? ", trial ready" : ""}`}
    >
      {ready && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" />}
      <span className="truncate">
        Rank {rankLetter(profile.player.rank)}
        <span className={ready ? "text-t1" : "text-t2"}>{step ? (ready ? " · Trial ready" : <span className="hidden min-[360px]:inline"> · Lv {step.level}</span>) : <span className="hidden min-[360px]:inline"> · Top rank</span>}</span>
      </span>
    </button>
  );
}

/** Ascension: shown once it is available (or has been used), with what an ascension would grant. */
function AscendBadge() {
  const c = useController();
  const profile = useProfileRef();
  const can = canAscend(profile);
  const a = profile.ascension;
  if (!can && a.count === 0) return null;
  const gain = aetherFor(profile.progress.bestStage);
  const spend = spendableAether(profile) > 0;
  return (
    <button
      className="press-pill flex h-11 items-center shrink-0 t-label text-t1 whitespace-nowrap"
      onClick={() => c.openAscension()}
      data-testid="ascend-badge"
      aria-label={can ? `Ascend for ${fmt(gain)} Aether` : `Ascension ${romanAscension(a.count)}, ${fmt(a.aether)} Aether`}
    >
      {(can || spend) && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" />}
      <CurrencyGlyph kind="aether" />
      <span className="tnum">{can ? `+${fmt(gain)}` : fmt(a.aether)}</span>
    </button>
  );
}

/** Power: the headline number. Every purchase visibly lands: it counts up and a "+x%" rises beside it. */
function PowerReadout({ power, short, bare = false, onOpen }: { power: number; short: boolean; bare?: boolean; onOpen: () => void }) {
  const prev = useRef(power);
  const [gain, setGain] = useState<{ id: number; pct: number } | null>(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = power;
    if (before > 0 && power > before * 1.0005) {
      const id = Date.now();
      // Deferred a tick: the readout re-renders from the store, not from this effect.
      const t = setTimeout(() => setGain({ id, pct: (power / before - 1) * 100 }), 0);
      const clear = setTimeout(() => setGain((g) => (g?.id === id ? null : g)), 1400);
      return () => {
        clearTimeout(t);
        clearTimeout(clear);
      };
    }
    return undefined;
  }, [power]);
  return (
    <button className={cn("press -ml-2 -my-1 flex min-w-0 min-h-11 rounded-[12px] px-2 py-1 text-left", short ? "items-baseline gap-2" : "flex-col")} onClick={onOpen} data-testid="power-button" aria-label={`Power ${fmt(power)}: see where it comes from`}>
      {/* On a short phone beside Buy ×1 / Max the word gives way (under 360px) to the number alone. */}
      <span className={cn("t-label text-t2 flex items-center gap-1", bare && "max-[359px]:hidden")}>
        Power
        <Icon name="chevron" size={12} className="text-t3" />
      </span>
      <span className={cn("relative flex items-start gap-1.5", !short && "mt-1")}>
        <span data-testid="combat-power">
          <Ticker value={power} className={short ? "t-num-serif text-t1" : "t-num-serif-xl text-t1"} />
        </span>
        <AnimatePresence>
          {gain && (
            <motion.span key={gain.id} className="t-label font-semibold text-jade tnum whitespace-nowrap" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }} data-testid="power-gain">
              +{gain.pct < 0.1 ? gain.pct.toFixed(2) : gain.pct < 10 ? gain.pct.toFixed(1) : Math.round(gain.pct)}%
            </motion.span>
          )}
        </AnimatePresence>
      </span>
    </button>
  );
}

/**
 * The next goal, in one line under the header, on phones tall enough to spare it. Tapping goes
 * where it is advanced: the boss sheet, the Skills panel for a technique, the Rift otherwise.
 */
function NextGoal() {
  const c = useController();
  const profile = useProfileRef();
  const goal = nextGoal(profile);
  const text = goal.text;
  const go = () => {
    switch (goal.go) {
      case "path":
        return c.openWeaponPath();
      case "boss":
        return c.openBossChallenge();
      case "signatures":
        return c.openSignatures();
      case "trial":
        return canAttemptTrial(profile) ? c.startMode("trial") : c.setPanel("rift");
      case "reckoning": {
        // The goal's own Reckoning: its card, where FIGHT is (nothing here starts it).
        const [sov, tier] = (goal.ref ?? "").split(":");
        return sov && tier ? c.openReckoning(sov as SovereignId, Number(tier) as ReckoningTier) : c.openReckonings();
      }
      case "crown":
        if (goal.ref) {
          c.setPanel("summons");
          c.selectSummon(goal.ref);
          return c.openCrown(goal.ref);
        }
        return c.setPanel("summons");
      case "awaken":
        c.setPanel("skills");
        return c.openAwakening();
      default:
        return c.setPanel(goal.go);
    }
  };
  return (
    <button className="press-fill -mx-4 -mt-2 mb-1 hidden h-11 shrink-0 items-center gap-2 px-4 text-left [@media(min-height:800px)]:flex" onClick={go} data-testid="next-goal" data-goal={goal.id} aria-label={`Next goal: ${text}`}>
      <span className="t-label text-t2 shrink-0">Next</span>
      {goal.go === "path" && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" />}
      <span className={cn("t-label min-w-0 flex-1 truncate", goal.go === "path" ? "text-gold" : "text-t1")}>{text}</span>
      <Icon name="chevron" size={16} className="shrink-0 text-t2" />
    </button>
  );
}
