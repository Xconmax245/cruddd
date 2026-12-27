/**
 * Shared backend domain types. Pure TypeScript, no runtime dependencies, 
 * so the same modules run in the browser (IndexedDB guests and offline queue),
 * in Next.js route handlers, and in Vitest.
 */

export type Role = "student" | "reviewer" | "admin";

export const ROLE_RANK: Record<Role, number> = {
  student: 1,
  reviewer: 2,
  admin: 3,
};

export type CardType = "text" | "picture";

export type Confidence = "sure" | "guessing";

export type PackMode = "normal" | "reverse";

export type StudyOrder = "priority" | "shuffled";

/** Pack limits from BUILD_DIRECTIVE §4. */
export const LIMITS = {
  packTitle: 120,
  packCourse: 120,
  packDescription: 500,
  cardQuestion: 500,
  cardAnswer: 120,
  cardAlternative: 120,
  cardMaxAlternatives: 10,
  cardSource: 200,
  cardTopic: 80,
  cardsPerPack: 500,
  packName: 80,
  examName: 80,
  reportReasonMin: 3,
  reportNoteMax: 500,
  feedbackMin: 5,
  reportReasonMax: 120,
  userNote: 500,
  temporaryPasswordMin: 8,
  passwordMin: 8,
  nameMax: 80,
  /** The `alternatives` field of a pasted line ("alt1; alt2"). */
  pasteAlternatives: 300,
  imageBytes: 200 * 1024,
  challengeCodeLength: 22,
} as const;

/** One card in paste/export format (BUILD_DIRECTIVE §4). */
export interface CardFields {
  question: string;
  answer: string;
  alternatives: string[];
  source: string;
  topic: string;
}

export type CardRow = CardFields & {
  id: string;
  pack_id: string;
  type: CardType;
  reversible: boolean;
  image_id: string | null;
  position: number;
  updated_at: string;
  deleted_at: string | null;
};

export type CardContent = {
  id: string;
  type: CardType;
  question: string;
  answer: string;
  alternatives: string[];
  source: string;
  topic: string;
  reversible: boolean;
  image_id: string | null;
};

/** A frozen card reference. `id` is stable for both private and library cards. */
export type CardRef = {
  id: string;
  /** `pack:<uuid>` for a private pack, `lib:<uuid>` for a library pack. */
  pack_ref: string;
  type: CardType;
  question: string;
  answer: string;
  alternatives: string[];
  source: string;
  topic: string;
  reversible: boolean;
  image_id: string | null;
  image_path: string | null;
};

export type LibrarySnapshot = {
  version: number;
  pack: {
    title: string;
    course: string;
    description: string;
  };
  cards: CardRef[];
  image_paths: Record<string, string>;
};

export type ChallengeSnapshot = {
  version: number;
  title: string;
  course: string;
  cards: CardRef[];
  image_paths: Record<string, string>;
};

export type RunSettings = {
  mode: PackMode;
  order: StudyOrder;
  count: number;
  /** null = timer off. */
  timer_seconds: number | null;
};

export type RunMode = PackMode;

export type SubmissionStatus = "pending" | "approved" | "rejected" | "withdrawn";

export type ReportStatus = "open" | "resolved" | "dismissed";

export type ReviewStage = 0 | 1 | 2 | 3;

export type PackRefString = `pack:${string}` | `lib:${string}`;
