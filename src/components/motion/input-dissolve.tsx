"use client";

export interface InputGhost {
  key: number;
  text: string;
}

/** True when the OS or the in-app preference asks for reduced motion. */
export function prefersReducedMotionNow(): boolean {
  if (typeof window === "undefined") return false;
  return (
    document.documentElement.dataset.motion === "reduced" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Visual-only copy of cleared input text that dissolves upward while the
 * native input has already cleared and shows its placeholder underneath.
 * Memoised by `ghost.key` so repeat clears restart the animation cleanly.
 */
export function DissolveGhost({
  ghost,
  onDone,
  className = "",
  multiline = false,
}: {
  ghost: InputGhost | null;
  onDone?: () => void;
  className?: string;
  multiline?: boolean;
}) {
  if (!ghost) return null;
  return (
    <span
      key={ghost.key}
      aria-hidden="true"
      onAnimationEnd={onDone}
      className={`animate-crudd-dissolve pointer-events-none absolute overflow-hidden rounded-xl text-ink ${
        multiline ? "whitespace-pre-wrap break-words" : "whitespace-pre"
      } ${className}`}
    >
      {ghost.text}
    </span>
  );
}
