/**
 * Server-side validation schemas (BUILD_DIRECTIVE §9: validate all input on
 * the server). Shared with client forms so the same rules apply everywhere.
 */

import { z } from "zod";
import { LIMITS } from "./types";
import { isIsoDate } from "./dates";
import { TIMER_CUSTOM_MAX, TIMER_CUSTOM_MIN } from "./study";
import { isValidAccessCodeFormat } from "./access-code";

const uuid = z.string().uuid();
const trimmed = (max: number, label: string) =>
  z
    .string({ required_error: `${label} is required.`, invalid_type_error: `${label} must be text.` })
    .trim()
    .max(max, `${label} must be ${max} characters or fewer.`);

export const emailSchema = z
  .string({ required_error: "Email is required." })
  .trim()
  .toLowerCase()
  .min(3, "Email is required.")
  .max(254, "Email is too long.")
  .email("Enter a valid email address.");

export const passwordSchema = z
  .string({ required_error: "Password is required." })
  .min(LIMITS.passwordMin, `Password must be at least ${LIMITS.passwordMin} characters.`)
  .max(200, "Password is too long.");

export const nameSchema = trimmed(LIMITS.nameMax, "Name").min(2, "Name must be at least 2 characters.");

export const accessCodeFieldSchema = z
  .string({ required_error: "Access code is required.", invalid_type_error: "Access code must be text." })
  .trim()
  .min(1, "Enter your access code.")
  .max(64, "Access code is too long.")
  .refine(isValidAccessCodeFormat, "Enter the access code exactly as you received it.");

export const signUpSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  /** Optional admin-issued code; email/password signup works without one. */
  access_code: accessCodeFieldSchema.optional(),
});

export const accessCodeRedeemSchema = z.object({
  code: accessCodeFieldSchema,
  name: nameSchema.optional(),
});

export const accessCodeCreateSchema = z
  .object({
    label: trimmed(80, "Label").default(""),
    expires_in_days: z
      .number()
      .int("Expiry must be a whole number of days.")
      .min(1, "Expiry must be at least 1 day.")
      .max(365, "Expiry can be at most 365 days.")
      .nullable()
      .optional(),
  })
  .strict();

export const accessCodeRevokeSchema = z.object({ id: uuid }).strict();

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string({ required_error: "Password is required." }).min(1, "Password is required.").max(200),
});

export const refreshSessionSchema = z.object({
  refresh_token: z.string({ required_error: "Refresh token is required." }).min(1, "Refresh token is required.").max(4096),
});

export const changePasswordSchema = z.object({
  current_password: z.string().min(1, "Current password is required.").max(200),
  new_password: passwordSchema,
});

export const profileUpdateSchema = z.object({ name: nameSchema }).strict();

export const isoDateSchema = z
  .string()
  .refine(isIsoDate, "Use a valid date in YYYY-MM-DD format.");

export const cardFieldsSchema = z.object({
  question: trimmed(LIMITS.cardQuestion, "Question").min(1, "Question is required."),
  answer: trimmed(LIMITS.cardAnswer, "Answer").min(1, "Answer is required."),
  alternatives: z
    .array(trimmed(LIMITS.cardAlternative, "Alternative answer").min(1, "Alternative answers cannot be empty."))
    .max(LIMITS.cardMaxAlternatives, `Use at most ${LIMITS.cardMaxAlternatives} alternative answers.`)
    .default([]),
  source: trimmed(LIMITS.cardSource, "Source").default(""),
  topic: trimmed(LIMITS.cardTopic, "Topic").default(""),
});

export const cardTypeSchema = z.enum(["text", "picture"]);

/** Plain object shape (extendable/omittable); `cardInputSchema` adds cross-field checks. */
export const cardInputObjectSchema = cardFieldsSchema.extend({
  /** Client-generated id for idempotent offline sync. */
  id: uuid.optional(),
  type: cardTypeSchema.default("text"),
  reversible: z.boolean().default(false),
  image_id: uuid.nullable().default(null),
  position: z.number().int().min(0).max(100000).optional(),
  /** ISO timestamp of the edit; newest edit wins (BUILD_DIRECTIVE §10). */
  updated_at: z.string().datetime({ offset: true }).optional(),
});

export const cardInputSchema = cardInputObjectSchema.superRefine((value, ctx) => {
  if (value.type === "picture" && !value.image_id) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["image_id"], message: "Picture cards need an uploaded image." });
  }
  if (value.type === "picture" && value.reversible) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["reversible"], message: "Picture cards cannot be reversed." });
  }
  // Never allow "|" inside fields: it would break export/import round-trips.
  for (const key of ["question", "answer", "source", "topic"] as const) {
    if (value[key].includes("|")) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: 'This field cannot contain "|".' });
    }
  }
  value.alternatives.forEach((alt, index) => {
    if (alt.includes("|")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["alternatives", index],
        message: 'Alternative answers cannot contain "|".',
      });
    }
  });
});

export const packInputSchema = z.object({
  id: uuid.optional(),
  title: trimmed(LIMITS.packTitle, "Title").min(1, "Title is required."),
  course: trimmed(LIMITS.packCourse, "Course").default(""),
  description: trimmed(LIMITS.packDescription, "Description").default(""),
  updated_at: z.string().datetime({ offset: true }).optional(),
});

export const imageInputSchema = z.object({
  id: uuid.optional(),
  path: z
    .string()
    .min(1, "Image path is required.")
    .max(300)
    .regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/i, "Invalid image storage path."),
  width: z.number().int().min(1).max(20000),
  height: z.number().int().min(1).max(20000),
  /** Optional size check; browser compresses to about 200 KB. */
  size_bytes: z
    .number()
    .int()
    .min(1)
    .max(LIMITS.imageBytes * 3, "Image is too large; compress it to about 200 KB.")
    .optional(),
  updated_at: z.string().datetime({ offset: true }).optional(),
});

/** Plain object shape (extendable/omittable); `imageMaskSchema` adds the inside-image check. */
export const imageMaskObjectSchema = z.object({
  id: uuid.optional(),
  card_id: uuid,
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().gt(0).max(1),
  h: z.number().gt(0).max(1),
  /** One answer per box (BUILD_DIRECTIVE §4). */
  answer: trimmed(LIMITS.cardAnswer, "Answer").min(1, "Every box needs an answer."),
});

export const imageMaskSchema = imageMaskObjectSchema.refine(
  (m) => m.x + m.w <= 1.000001 && m.y + m.h <= 1.000001,
  { message: "Mask boxes must stay inside the image (fractions of width/height)." },
);

export const confidenceSchema = z.enum(["sure", "guessing"]);
export const packModeSchema = z.enum(["normal", "reverse"]);
export const studyOrderSchema = z.enum(["priority", "shuffled"]);

export const timerSchema = z
  .number()
  .int()
  .refine(
    (v) => [15, 30, 60].includes(v) || (v >= TIMER_CUSTOM_MIN && v <= TIMER_CUSTOM_MAX),
    `Timer must be 15, 30, 60, or a custom value from ${TIMER_CUSTOM_MIN} to ${TIMER_CUSTOM_MAX} seconds.`,
  );

export const runSettingsSchema = z.object({
  mode: packModeSchema.default("normal"),
  order: studyOrderSchema.default("shuffled"),
  count: z.number().int().min(1).max(LIMITS.cardsPerPack),
  timer_seconds: timerSchema.nullable().default(null),
  /** Optional fixed card order chosen at setup. */
  card_refs: z.array(z.string().min(1).max(200)).max(LIMITS.cardsPerPack).optional(),
  seed: z.number().int().min(0).max(0xffffffff).optional(),
});

export const packRefSchema = z
  .string()
  .regex(/^(pack|lib):[0-9a-f-]{36}$/i, "Invalid pack reference.");

export const runInputSchema = z.object({
  id: uuid,
  pack_ref: z.union([packRefSchema, z.string().min(1).max(120)]),
  mode: packModeSchema,
  settings: runSettingsSchema,
  /** Client timestamp; used for duration. The server clamps future values. */
  started_at: z.string().datetime({ offset: true }).optional(),
  finished_at: z.string().datetime({ offset: true }).nullable().optional(),
});

export const attemptInputSchema = z.object({
  id: uuid,
  run_id: uuid,
  card_ref: z.string().min(1).max(200),
  typed: z.string().max(2000).default(""),
  /** Strict result computed on the device; the server re-grades for signed-in attempts. */
  strict_correct: z.boolean().optional(),
  overridden: z.boolean().default(false),
  confidence: confidenceSchema.nullable().default(null),
  duration_ms: z.number().int().min(0).max(24 * 60 * 60 * 1000),
  answered_at: z.string().datetime({ offset: true }),
  /** Card data used by the server to re-grade private-pack attempts. */
  card: cardFieldsSchema
    .extend({
      type: cardTypeSchema.default("text"),
      reversible: z.boolean().default(false),
    })
    .optional(),
  /** Pack reference of the card, for review_state keys and scope checks. */
  pack_ref: z.string().min(1).max(120).optional(),
});

export const syncRequestSchema = z.object({
  /** Device/batch id so a retried sync is a no-op. */
  sync_id: uuid,
  packs: z.array(packInputSchema).max(200).default([]),
  cards: z.array(z.intersection(cardInputSchema, z.object({ pack_id: uuid }))).max(2000).default([]),
  images: z.array(imageInputSchema).max(200).default([]),
  masks: z.array(imageMaskSchema).max(2000).default([]),
  deleted_card_ids: z.array(uuid).max(2000).default([]),
  deleted_pack_ids: z.array(uuid).max(200).default([]),
  runs: z.array(runInputSchema).max(500).default([]),
  attempts: z.array(attemptInputSchema).max(5000).default([]),
  review_events: z
    .array(
      z.object({
        card_ref: z.string().min(1).max(200),
        correct: z.boolean(),
        day: isoDateSchema,
      }),
    )
    .max(5000)
    .default([]),
});

/** Parsed sync payload with defaults applied (the engine's input type). */
export type SyncPayload = z.output<typeof syncRequestSchema>;
export type SyncPayloadInput = z.input<typeof syncRequestSchema>;

export const reportInputSchema = z.object({
  card_ref: z.string().min(1).max(200),
  reason: trimmed(LIMITS.reportReasonMax, "Reason").min(LIMITS.reportReasonMin, "Tell us what is wrong."),
  note: trimmed(LIMITS.reportNoteMax, "Note").default(""),
});

export const reportResolveSchema = z.object({
  id: uuid,
  status: z.enum(["resolved", "dismissed"]),
  note: trimmed(LIMITS.reportNoteMax, "Note").default(""),
});

export const submissionInputSchema = z.object({
  pack_id: uuid,
  note: trimmed(LIMITS.userNote, "Note").default(""),
});

export const submissionDecisionSchema = z.object({
  submission_id: uuid,
  decision: z.enum(["approved", "rejected"]),
  reason: trimmed(LIMITS.userNote, "Reason").default(""),
});

export const libraryStudyCopySchema = z.object({
  library_pack_id: uuid,
  title: trimmed(LIMITS.packTitle, "Title").optional(),
  new_pack_id: uuid,
});

export const libraryVisibilitySchema = z.object({
  library_pack_id: uuid,
  hidden: z.boolean(),
});

export const challengeCreateSchema = z.object({
  pack_ref: packRefSchema.optional(),
  /** For a library run: the library pack whose current approved version is frozen. */
  library_pack_id: uuid.optional(),
  /** Private/library pack id for verification. */
  pack_id: uuid.optional(),
  settings: z.object({
    mode: packModeSchema.default("normal"),
    count: z.number().int().min(1).max(LIMITS.cardsPerPack),
    timer_seconds: timerSchema.nullable().default(null),
    /** Optional fixed order of card ids frozen at creation. */
    card_ids: z.array(z.string().min(1).max(200)).max(LIMITS.cardsPerPack).optional(),
  }),
});

export const challengeAttemptSchema = z.object({
  id: uuid,
  code: z.string().regex(/^[A-Za-z0-9_-]{12,64}$/, "Invalid challenge code."),
  /** item_id -> typed answer. */
  answers: z.record(z.string().min(1).max(200), z.string().max(2000)),
  /** Per-item time in ms, for total time tie-break. */
  item_ms: z.record(z.string(), z.number().int().min(0).max(24 * 60 * 60 * 1000)).optional(),
  duration_ms: z.number().int().min(0).max(24 * 60 * 60 * 1000),
  /** The run id created for the challenger's own history. */
  run_id: uuid.optional(),
});

export const challengeRevokeSchema = z.object({ code: z.string().min(12).max(64) });

export const examInputSchema = z.object({
  id: uuid.optional(),
  name: trimmed(LIMITS.examName, "Exam name").min(1, "Exam name is required."),
  date: isoDateSchema,
  pack_refs: z.array(packRefSchema).min(1, "Choose at least one pack.").max(50),
  updated_at: z.string().datetime({ offset: true }).optional(),
});

export const ratingValueSchema = z
  .number({ required_error: "Pick a rating from 1 to 10.", invalid_type_error: "Rating must be a number." })
  .int("Rating must be a whole number.")
  .min(1, "Rating must be between 1 and 10.")
  .max(10, "Rating must be between 1 and 10.");

const optionalCommentSchema = trimmed(2000, "Comment").optional().nullable();

function validateOptionalComment(message: string | null | undefined, ctx: z.RefinementCtx): void {
  if (typeof message === "string" && message.length > 0 && message.length < LIMITS.feedbackMin) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["message"],
      message: `Message must be at least ${LIMITS.feedbackMin} characters.`,
    });
  }
}

/** Signed-in feedback: message (existing screen) or a 1-10 rating with optional comment. */
export const feedbackInputSchema = z
  .object({
    rating: ratingValueSchema.optional(),
    message: optionalCommentSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    validateOptionalComment(value.message, ctx);
    const message = value.message ?? "";
    if (value.rating === undefined && message.length < LIMITS.feedbackMin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["message"],
        message: `Message must be at least ${LIMITS.feedbackMin} characters.`,
      });
    }
  });

/** Guest rating pop-up: a rating is required, the comment is optional. */
export const feedbackRatingSchema = z
  .object({
    rating: ratingValueSchema,
    message: optionalCommentSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    validateOptionalComment(value.message, ctx);
  });

export const adminUserUpdateSchema = z
  .object({
    user_id: uuid,
    role: z.enum(["student", "reviewer", "admin"]).optional(),
    disabled: z.boolean().optional(),
  })
  .strict();

export const adminResetPasswordSchema = z.object({
  user_id: uuid,
});

export const adminImportSchema = z.object({
  kind: z.enum(["sample_pack", "content_pack"]),
  payload: z.unknown(),
});

export type SignUpInput = z.infer<typeof signUpSchema>;
export type SyncRequest = z.output<typeof syncRequestSchema>;
export type AttemptInput = z.output<typeof attemptInputSchema>;
