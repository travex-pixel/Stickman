"use client";

import { motion } from "motion/react";
import { Button } from "@/components/ui/Button";
import { MomentGroup, MomentItem } from "@/components/ui/Moment";
import { Sheet } from "@/components/ui/Sheet";
import { useController, useProfileRef } from "@/hooks/useGame";
import { useReducedEffects } from "@/hooks/useReducedEffects";
import type { Modal, ReckoningResult } from "@/game/GameController";
import { Icon } from "@/components/ui/Icon";
import { ROMAN, againButton } from "@/components/monarch/rules";
import { MODES, isKeyedMode } from "@/game/data/modes";
import { TYRANT_TIERS } from "@/game/progression/tyrant";
import { cn } from "@/lib/cn";
import { LootRow } from "./parts";

const LINE_TONE = { gold: "text-gold", jade: "text-jade", violet: "text-epic" } as const;
const EASE_OUT = [0.16, 1, 0.3, 1] as const;

/** A mode's result: the outcome, the Tyrant tier track when there is one, the facts, the loot. */
export function ModeResultSheet({ modal, open }: { modal: Extract<Modal, { kind: "mode_result" }>; open: boolean }) {
  const c = useController();
  const again = c.modeAvailability(modal.mode);
  const rk = modal.reckoning;
  return (
    <Sheet open={open} testId="modal-mode_result" labelledBy="mode-result-title" dismissible={false}>
      <MomentGroup className="flex flex-col">
        <div data-testid="mode-result">
          <MomentItem>
            <span className={cn("t-eyebrow", modal.success ? "text-gold" : "text-threat")}>{modal.subtitle}</span>
            <h2 id="mode-result-title" className="t-display text-t1 mt-1.5">
              {modal.title}
            </h2>
            <p className="t-label text-t2 mt-1">
              {modal.subtitle !== MODES[modal.mode].name && MODES[modal.mode].name}
              {modal.record && <span className="text-gold">{modal.subtitle !== MODES[modal.mode].name ? " · " : ""}New best</span>}
            </p>
          </MomentItem>
          {modal.tyrant && (
            <MomentItem>
              <TierTrack claimed={modal.tyrant.claimed} fresh={modal.tyrant.newTiers} />
            </MomentItem>
          )}
          <MomentItem className="mt-5 grid grid-cols-3 gap-3">
            {modal.lines.map((l) => (
              <div key={l.label} className="flex flex-col min-w-0">
                <span className="t-label text-t2 truncate">{l.label}</span>
                <span className={cn("t-num-l truncate", l.tone ? LINE_TONE[l.tone] : "text-t1")}>{l.value}</span>
              </div>
            ))}
          </MomentItem>
          {rk && (
            <MomentItem>
              <p className="t-label text-t2 mt-4" data-testid="reckoning-result-key">
                {!rk.won ? "Nothing was spent. Fight it again whenever you are ready." : rk.keySpent ? `A key was spent: ${c.profile.modes.keys.reckoning} left today.` : "A first clear: no key spent."}
                {rk.won && rk.unlocked ? ` ${ROMAN[rk.unlocked] ? `Reckoning ${ROMAN[rk.unlocked]}` : "The next tier"} is open.` : ""}
              </p>
            </MomentItem>
          )}
          {modal.items && modal.items.length > 0 && (
            <div className="mt-4 shadow-[inset_0_1px_0_var(--line)]">
              {modal.items.slice(0, 3).map((it, k) => (
                <LootRow key={it.uid} item={it} className={k >= 2 ? "short-hide" : undefined} />
              ))}
            </div>
          )}
        </div>
      </MomentGroup>
      {rk ? (
        <ReckoningActions rk={rk} />
      ) : (
        <div className="mt-5 flex items-center gap-3">
          <Button variant="plain" className="shrink-0 px-4" onClick={() => c.returnToCampaign()} data-testid="mode-return">
            Campaign
          </Button>
          <Button variant="primary" className="flex-1" disabled={!again.ok} onClick={() => c.startMode(modal.mode)} data-testid="mode-again">
            {again.ok ? `Again${isKeyedMode(modal.mode) ? ` · ${c.profile.modes.keys[modal.mode]} left` : ""}` : again.reason}
          </Button>
        </div>
      )}
    </Sheet>
  );
}

/**
 * A Reckoning's way on: the next tier when this win opened one, else the same tier again (free until
 * it is cleared, then a key); back to the campaign, or to the list. Each is a tap; none is automatic.
 */
function ReckoningActions({ rk }: { rk: ReckoningResult }) {
  const c = useController();
  const profile = useProfileRef();
  const { tier, enabled, label, short } = againButton(profile, rk);
  const back = () => {
    c.returnToCampaign();
    // A card held back during the fight (a perk, a technique) comes up as the result card goes:
    // the list must not take its place, or that card is lost. The Rift's row opens the list too.
    if (!c.uiStore.get().modal) c.openReckonings();
  };
  return (
    <div className="mt-5 flex items-center gap-2">
      <Button variant="plain" className="shrink-0 px-3" onClick={() => c.returnToCampaign()} data-testid="mode-return">
        Campaign
      </Button>
      {/* Under 360px the list gives its place to the label (the Rift's row opens it too). */}
      <Button variant="quiet" className="shrink-0 !px-0 w-[52px] max-[359px]:hidden" onClick={back} data-testid="reckoning-list" aria-label="Back to the Reckonings">
        <Icon name="menu" size={18} />
      </Button>
      <Button variant="primary" className="flex-1 min-w-0" disabled={!enabled} onClick={() => c.startReckoning(rk.sovereign, tier)} data-testid="mode-again" data-tier={tier}>
        <span className="truncate">
          {short ? (
            <>
              <span className="max-[359px]:hidden">{label}</span>
              <span className="min-[360px]:hidden">{short}</span>
            </>
          ) : (
            label
          )}
        </span>
      </Button>
    </div>
  );
}

/** The seven Tyrant tiers as a track: won tiers in gold; tiers won this fight fill in, in turn. */
export function TierTrack({ claimed, fresh = [], testId = "tyrant-track", caption }: { claimed: number; fresh?: number[]; testId?: string; caption?: (i: number) => string }) {
  const reduced = useReducedEffects();
  return (
    <div className="mt-5 grid grid-cols-7 gap-1" data-testid={testId}>
      {TYRANT_TIERS.map((t, i) => {
        const done = i < claimed;
        const order = fresh.indexOf(i);
        return (
          <div key={t} className="flex flex-col items-center gap-1.5 min-w-0">
            <span className="relative h-[3px] w-full overflow-hidden rounded-full bg-bg-3">
              {done && (
                <motion.span
                  className="absolute inset-0 origin-left bg-gold"
                  initial={order >= 0 && !reduced ? { scaleX: 0 } : false}
                  animate={{ scaleX: 1 }}
                  transition={{ delay: 0.3 + 0.12 * Math.max(0, order), duration: 0.32, ease: EASE_OUT }}
                />
              )}
            </span>
            <span className={cn("t-num-m", done ? "text-gold" : "text-t2")}>{t < 1 ? `${t * 100}%` : t}</span>
            {caption && <span className="t-caption text-t2 truncate max-w-full">{caption(i)}</span>}
          </div>
        );
      })}
    </div>
  );
}
