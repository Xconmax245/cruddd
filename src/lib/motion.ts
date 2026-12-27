export const MOTION_EASE = {
  standard: [0.22, 1, 0.36, 1] as const,
  spring: [0.34, 1.56, 0.64, 1] as const,
  reveal: [0.16, 1, 0.3, 1] as const,
  exit: [0.4, 0, 1, 1] as const,
};

export const MOTION_DURATION = {
  micro: 0.16,
  button: 0.2,
  small: 0.28,
  reveal: 0.44,
  page: 0.38,
  celebrate: 0.64,
} as const;
