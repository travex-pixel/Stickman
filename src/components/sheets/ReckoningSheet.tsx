"use client";

import { Button } from "@/components/ui/Button";
import { Sheet, SheetHeader } from "@/components/ui/Sheet";
import { CurrencyGlyph } from "@/components/ui/Currency";
import { Icon } from "@/components/ui/Icon";
import { SummonPortrait } from "@/components/ui/Portrait";
import { useController, useProfileRef } from "@/hooks/useGame";
import { ENEMIES } from "@/game/data/enemies";
import { SOVEREIGNS, type SovereignId } from "@/game/data/sovereigns";
import { REGIONS } from "@/game/data/regions";
import { RECKONING_DAILY_KEYS } from "@/game/data/monarch";
import { reckoningViews, type ReckoningTierView, type ReckoningView } from "@/game/progression/monarch";
import type { Profile } from "@/game/progression/profile";
import { cn } from "@/lib/cn";
import { ROMAN, fmtSeconds, tierCellLine, whereToBind } from "@/components/monarch/rules";

/**
 * The Reckonings: the three Sovereigns, bound or not, each with its three tiers (cleared, best time,
 * the Crowns it pays now, and open or why not). A tier opens its card; only the card's FIGHT starts it.
 */
export function ReckoningSheet({ open }: { open: boolean }) {
  const c = useController();
  const profile = useProfileRef();
  const views = reckoningViews(profile);
  const keys = profile.modes.keys.reckoning;
  return (
    <Sheet open={open} onDismiss={() => c.closeModal()} testId="modal-reckoning_pick" labelledBy="reckoning-title">
      <div data-testid="reckoning-pick">
        <div className="flex items-start justify-between gap-3">
          <SheetHeader id="reckoning-title" eyebrow="Rematch" tone="crimson" title="Reckonings" subtitle="A bound Sovereign at your own might. Answer its mechanics to stagger it. Pays Crowns." />
          <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
            <span className="inline-flex items-center gap-1.5 t-num-m text-t1" aria-label={`${profile.player.crowns} Crowns`} data-testid="reckoning-crowns">
              <CurrencyGlyph kind="crown" />
              {profile.player.crowns}
            </span>
            <span className="t-label text-t2 tnum whitespace-nowrap" data-testid="reckoning-keys" aria-label={`${keys} of ${RECKONING_DAILY_KEYS} keys left today`}>
              <span className={keys > 0 ? "text-gold" : "text-t2"}>{keys}</span> of {RECKONING_DAILY_KEYS} keys
            </span>
          </div>
        </div>
        <p className="t-caption text-t3 mt-2">A first clear spends no key. A repeat spends one only when you win.</p>
        <div className="-mx-5 mt-3 shadow-[inset_0_1px_0_var(--line)]">
          {views.map((v) => (
            <SovereignBlock key={v.sovereign} view={v} profile={profile} />
          ))}
        </div>
        <Button variant="plain" block className="mt-2" onClick={() => c.closeModal()} data-testid="reckoning-close">
          Close
        </Button>
      </div>
    </Sheet>
  );
}

function SovereignBlock({ view, profile }: { view: ReckoningView; profile: Profile }) {
  const sov = view.sovereign;
  const name = ENEMIES[sov]?.name ?? "Sovereign";
  const region = REGIONS.find((r) => r.id === SOVEREIGNS[sov].region)?.name ?? "";
  const cleared = view.tiers.filter((t) => t.cleared).length;
  return (
    <div className="px-5 py-3 shadow-[inset_0_-1px_0_var(--line)]" data-testid={`reckoning-${sov}`} data-bound={view.bound || undefined}>
      <div className="flex items-center gap-3">
        <span className={cn("h-10 w-10 shrink-0 overflow-hidden rounded-full bg-bg-2", !view.bound && "opacity-50 grayscale")}>
          <SummonPortrait defId={sov} size={40} enemy round />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cn("t-body truncate", view.bound ? "text-t1" : "text-t2")}>{name}</span>
          <span className={cn("t-label", view.bound ? "text-t2 truncate" : "text-t3")} data-testid={`reckoning-${sov}-status`}>
            {view.bound ? `${region} · ${cleared} of 3 cleared` : whereToBind(profile, sov)}
          </span>
        </span>
        {!view.bound && <Icon name="lock" size={16} className="shrink-0 text-t3" />}
      </div>
      <div className="mt-2.5 grid grid-cols-3 gap-1.5">
        {view.tiers.map((t) => (
          <TierCell key={t.tier} sov={sov} bound={view.bound} t={t} />
        ))}
      </div>
    </div>
  );
}

/** One tier: its numeral and a tick when cleared, the Crowns it pays now, and its best or why it is shut. */
function TierCell({ sov, bound, t }: { sov: SovereignId; bound: boolean; t: ReckoningTierView }) {
  const c = useController();
  const open = t.open.ok;
  const reason = t.open.ok ? "" : t.open.reason;
  const first = !t.cleared;
  return (
    <button
      className={cn("press relative flex min-h-[68px] min-w-0 flex-col items-start justify-center gap-0.5 rounded-[12px] px-2.5 py-2 text-left", open ? "bg-bg-2" : "bg-bg-1 shadow-[inset_0_0_0_1px_var(--line)]", open && first && "shadow-[inset_0_0_0_1px_rgba(218,184,108,0.45)]")}
      onClick={() => c.openReckoning(sov, t.tier)}
      disabled={!bound}
      data-testid={`reckoning-${sov}-${t.tier}`}
      data-open={open || undefined}
      data-cleared={t.cleared || undefined}
      aria-label={`${t.name}: ${t.cleared ? `cleared, best ${fmtSeconds(t.best)}` : "not cleared"}, pays ${t.crowns} Crowns${first ? " on a first clear" : ""}, ${open ? "open" : reason}`}
    >
      <span className="flex w-full items-center justify-between gap-1">
        <span className={cn("font-serif text-[17px] leading-[20px]", open ? "text-t1" : "text-t2")}>{ROMAN[t.tier]}</span>
        {t.cleared ? <Icon name="check" size={13} className="text-jade" /> : !open && <Icon name="lock" size={12} className="text-t3" />}
      </span>
      <span className={cn("inline-flex items-center gap-1 t-label tnum", open ? "text-t1" : "text-t2")}>
        <CurrencyGlyph kind="crown" size={6} className={open ? undefined : "!text-t3"} />
        {t.crowns}
        <span className={cn("t-caption", first && open ? "text-gold" : "text-t3")}>{first ? "first" : "repeat"}</span>
      </span>
      <span className={cn("t-caption tnum truncate max-w-full", open ? "text-t2" : "text-t3")}>{tierCellLine(t)}</span>
    </button>
  );
}
