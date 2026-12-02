"use client";

import { motion } from "motion/react";
import { useReducedEffects } from "@/hooks/useReducedEffects";
import { cn } from "@/lib/cn";

export { ROMAN, fmtSeconds } from "./rules";

/** A crown as a small gilt mark (filled when earned). */
function CrownMark({ on, size }: { on: boolean; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 10 10" className={on ? "text-legendary" : "text-t3"} aria-hidden="true">
      <path d="M1 8.6h8l.6-5.4-2.7 2L5 1.4 3.1 5.2.4 3.2z" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth={on ? 0 : 0.9} strokeLinejoin="round" />
    </svg>
  );
}

/**
 * A shadow's crown, 0 to `max`, as small crown pips. `fresh`: the pip just earned rises in (the
 * crowning's own beat in the menu; the battlefield's crowned form is the renderer's).
 */
export function CrownPips({ crown, max = 3, size = 11, fresh = false, className, testId }: { crown: number; max?: number; size?: number; fresh?: boolean; className?: string; testId?: string }) {
  const reduced = useReducedEffects();
  return (
    <span className={cn("inline-flex items-center gap-[3px]", className)} role="img" aria-label={`Crown ${crown} of ${max}`} data-testid={testId} data-crown={crown}>
      {Array.from({ length: max }, (_, i) => {
        const on = i < crown;
        const pop = fresh && on && i === crown - 1 && !reduced;
        return pop ? (
          <motion.span key={`${i}-on`} className="inline-flex" initial={{ scale: 0.2, opacity: 0 }} animate={{ scale: [0.2, 1.5, 1], opacity: 1 }} transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}>
            <CrownMark on size={size} />
          </motion.span>
        ) : (
          <span key={i} className="inline-flex">
            <CrownMark on={on} size={size} />
          </span>
        );
      })}
    </span>
  );
}

/** An awakening rank, 0 to `max`, as lozenge pips in the path's colour. */
export function RankPips({ rank, max, color, fresh = false, className, testId }: { rank: number; max: number; color: string; fresh?: boolean; className?: string; testId?: string }) {
  const reduced = useReducedEffects();
  return (
    <span className={cn("inline-flex items-center gap-1", className)} role="img" aria-label={`Rank ${rank} of ${max}`} data-testid={testId} data-rank={rank}>
      {Array.from({ length: max }, (_, i) => {
        const on = i < rank;
        const style = on ? { background: color, boxShadow: `0 0 6px color-mix(in srgb, ${color} 55%, transparent)` } : undefined;
        const cls = cn("h-[7px] w-[7px] rotate-45 rounded-[1.5px]", !on && "bg-transparent shadow-[inset_0_0_0_1px_var(--line-2)]");
        return fresh && on && i === rank - 1 && !reduced ? (
          <motion.span key={`${i}-on`} className={cls} style={style} initial={{ scale: 0.2, opacity: 0 }} animate={{ scale: [0.2, 1.6, 1], opacity: 1 }} transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }} />
        ) : (
          <span key={i} className={cls} style={style} />
        );
      })}
    </span>
  );
}
