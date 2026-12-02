"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { useReducedEffects } from "@/hooks/useReducedEffects";
import { Button } from "@/components/ui/Button";
import { HoldConfirm } from "@/components/ui/HoldConfirm";
import { Sheet } from "@/components/ui/Sheet";
import { CurrencyGlyph } from "@/components/ui/Currency";
import { SummonPortrait } from "@/components/ui/Portrait";
import { useController, useProfileRef } from "@/hooks/useGame";
import type { Modal } from "@/game/GameController";
import { summonDef } from "@/game/data/summons";
import { CROWN_MAX, type CrownableId } from "@/game/data/monarch";
import { crownViews, crownRuleText, crownStepText, legionStrikeReady, legionStrikeText } from "@/game/progression/monarch";
import type { Profile } from "@/game/progression/profile";
import { cn } from "@/lib/cn";
import { CrownPips, ROMAN } from "@/components/monarch/parts";

/** The Legion Strike: what it is, and whether it is in play now (a crowned shadow fielded). */
export function LegionStrikeNote({ profile, className }: { profile: Profile; className?: string }) {
  const ready = legionStrikeReady(profile);
  const fielded = profile.summons.collection.filter((s) => s.deployed && (s.crown ?? 0) >= 1).length;
  return (
    <div className={cn("rounded-[14px] bg-bg-2 px-3 py-2.5", ready && "bg-[var(--tint-gold)] shadow-[inset_0_0_0_1px_rgba(218,184,108,0.42)]", className)} data-testid="legion-strike" data-ready={ready || undefined}>
      <p className="t-label flex items-center gap-2">
        <span className={cn("lozenge shrink-0", !ready && "!bg-t3")} aria-hidden="true" />
        <span className={ready ? "text-gold" : "text-t1"}>Legion Strike</span>
        <span className={cn("ml-auto shrink-0", ready ? "text-gold" : "text-t3")} data-testid="legion-strike-state">
          {ready ? `In play · ${fielded} crowned fielded` : "Not in play"}
        </span>
      </p>
      <p className="t-caption text-t2 mt-1">
        {legionStrikeText()}
        {!ready && " It needs a crowned shadow fielded."}
      </p>
    </div>
  );
}

/**
 * A legendary shadow's crown: its crown in pips, its crowned rule now and what the next crown adds,
 * the cost in Crowns, and a hold to crown (Crowns are slow to earn: a tap never spends them).
 */
export function CrownSheet({ modal, open }: { modal: Extract<Modal, { kind: "crown" }>; open: boolean }) {
  const c = useController();
  const profile = useProfileRef();
  const reduced = useReducedEffects();
  const view = crownViews(profile).find((v) => v.instanceId === modal.instanceId);
  // The pip just earned rises in; the gilt band flashes once.
  const last = useRef(view?.crown ?? 0);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (!view) return;
    if (view.crown > last.current) {
      setFresh(true);
      const t = setTimeout(() => setFresh(false), 900);
      last.current = view.crown;
      return () => clearTimeout(t);
    }
    last.current = view.crown;
  }, [view]);
  if (!view) return null;
  const def = summonDef(view.defId);
  const id = view.defId as CrownableId;
  const max = view.crown >= CROWN_MAX;
  const have = profile.player.crowns;
  return (
    <Sheet
      open={open}
      onDismiss={() => c.closeModal()}
      testId="modal-crown"
      labelledBy="crown-title"
      footer={
        <div className="flex items-center gap-3">
          <Button variant="plain" className="shrink-0 px-4" onClick={() => c.closeModal()} data-testid="crown-close">
            Close
          </Button>
          {max ? (
            <span className="flex h-[52px] flex-1 items-center justify-center t-label text-gold">Fully crowned</span>
          ) : view.can.ok ? (
            <HoldConfirm className="flex-1" ms={1000} onConfirm={() => c.crownShadow(view.instanceId)} testId="crown-confirm" label={`Hold to crown ${def.name} for ${view.cost} Crowns`}>
              Hold to crown · <CurrencyGlyph kind="crown" className="!text-gold-ink" /> {view.cost}
            </HoldConfirm>
          ) : (
            <Button variant="quiet" className="flex-1" disabled data-testid="crown-confirm">
              {view.can.reason}
            </Button>
          )}
        </div>
      }
    >
      <div data-testid="crown-card" data-crown={view.crown}>
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <span className="t-eyebrow text-legendary">Legendary · {view.crown ? `Crown ${ROMAN[view.crown]}` : "Uncrowned"}</span>
            <h2 id="crown-title" className="t-display text-t1 mt-1.5 truncate">
              {def.name}
            </h2>
          </div>
          <motion.span key={view.crown} className="relative shrink-0 rounded-full" initial={fresh && !reduced ? { scale: 1.18, boxShadow: "0 0 0 3px rgba(227,189,106,0.9), 0 0 28px rgba(227,189,106,0.8)" } : false} animate={{ scale: 1, boxShadow: "0 0 0 0px rgba(227,189,106,0), 0 0 0px rgba(227,189,106,0)" }} transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}>
            <SummonPortrait defId={view.defId} size={56} round />
          </motion.span>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <CrownPips crown={view.crown} size={16} fresh={fresh} testId="crown-pips" />
          <span className="inline-flex items-center gap-1.5 t-num-m text-t1" aria-label={`You have ${have} Crowns`} data-testid="crown-have">
            <CurrencyGlyph kind="crown" />
            {have}
          </span>
        </div>

        <div className="mt-4" data-testid="crown-ability">
          <p className="t-label text-gold">{view.ability.name}</p>
          <p className="t-body text-t2 mt-0.5">{view.ability.description}</p>
        </div>
        <div className="-mx-5 mt-3 shadow-[inset_0_1px_0_var(--line)]">
          <div className="px-5 py-2.5 shadow-[inset_0_-1px_0_var(--line)]" data-testid="crown-now">
            <span className="t-caption text-t3">Now</span>
            <p className={cn("t-label", view.crown ? "text-t1" : "text-t2")}>{view.crown ? `${capital(crownRuleText(id, view.crown))}.` : "Uncrowned: the rule waits for the first crown."}</p>
          </div>
          {!max && (
            <div className="px-5 py-2.5 shadow-[inset_0_-1px_0_var(--line)]" data-testid="crown-next">
              <span className="t-caption text-t3 flex items-center gap-1">
                Crown {ROMAN[view.crown + 1]} · <CurrencyGlyph kind="crown" size={5} /> {view.cost}
              </span>
              {/* The first crown is the rule above, at these numbers; later crowns say what grows. */}
              <p className="t-label text-t1">{view.crown === 0 ? `${capital(crownRuleText(id, 1))}${id === "crownless_king" || id === "hollow_warden" ? "; he strikes with a Sovereign's might" : ""}.` : crownStepText(view.defId, view.crown + 1)}</p>
            </div>
          )}
        </div>
        <LegionStrikeNote profile={profile} className="mt-4" />
        {!view.can.ok && !max && <p className="t-caption text-t3 mt-2">Crowns come from Reckonings, in the Rift.</p>}
      </div>
    </Sheet>
  );
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
