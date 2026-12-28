"use client";

import { motion } from "motion/react";
import {
  useMotionTokens,
  useShouldReduceMotion,
  useTempoTransition,
} from "@animate-ui/react/utils/motion";

/**
 * Number pop-in (UI_AND_MOTION_DIRECTIVE §4.3): digits enter staggered with a
 * small scale/offset and spring-like settle, only on first visibility or a
 * meaningful value change. Layout stays stable (fixed digit widths) so the
 * number never shifts surrounding content.
 */
export function NumberPopIn({
  value,
  className = "",
  delay = 0,
  stagger = 0.045,
  duration = 0.42,
}: {
  value: string | number;
  className?: string;
  delay?: number;
  stagger?: number;
  duration?: number;
}) {
  const reduce = useShouldReduceMotion();
  const { spring } = useMotionTokens();
  const settle = useTempoTransition({ ...spring.pop, duration });
  const chars = String(value).split("");

  if (reduce) {
    return <span className={`inline-flex items-baseline tabular-nums ${className}`}>{String(value)}</span>;
  }

  return (
    <span className={`inline-flex items-baseline tabular-nums ${className}`} aria-label={String(value)}>
      {chars.map((char, index) => (
        <motion.span
          key={`${index}-${char}`}
          initial={{ opacity: 0, y: 12, scale: 0.9 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: "some" }}
          transition={{
            ...settle,
            delay: delay + index * stagger,
          }}
          aria-hidden="true"
          className="inline-block"
        >
          {char === " " ? "\u00A0" : char}
        </motion.span>
      ))}
    </span>
  );
}

/**
 * A quieter number treatment for live values (timers, progress counters):
 * a brief scale pulse when the value changes, never a full entrance.
 */
export function NumberPulse({
  value,
  className = "",
}: {
  value: string | number;
  className?: string;
}) {
  const reduce = useShouldReduceMotion();
  const { transition } = useMotionTokens();
  const swap = useTempoTransition(transition.swap);
  return (
    <motion.span
      key={String(value)}
      initial={reduce ? false : { scale: 1.08, opacity: 0.75 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={swap}
      className={`inline-block tabular-nums ${className}`}
    >
      {String(value)}
    </motion.span>
  );
}
