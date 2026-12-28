import { ease } from "@animate-ui/react/utils/motion";

export {
  blur,
  ease,
  ReducedMotionConfig,
  rotate,
  scale,
  shift,
  spring,
  stagger,
  transition,
  useMotionTokens,
  useShouldReduceMotion,
  useTempoTransition,
} from "@animate-ui/react/utils/motion";

/**
 * Legacy aliases now mapped to Animate UI motion tokens. Existing screens keep
 * working while sharing the same curves as the Animate UI primitives.
 */
export const MOTION_EASE = {
  standard: ease.out,
  spring: [0.34, 1.56, 0.64, 1] as const,
  reveal: ease.soft,
  exit: ease.away,
} as const;

export const MOTION_DURATION = {
  micro: 0.14,
  button: 0.2,
  small: 0.28,
  reveal: 0.3,
  page: 0.3,
  celebrate: 0.64,
} as const;
