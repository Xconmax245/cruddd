"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState as useStateSafe,
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Info,
  Loader2,
  X,
  XCircle,
} from "lucide-react";
import {
  MOTION_EASE,
  useMotionTokens,
  useShouldReduceMotion,
  useTempoTransition,
} from "@/lib/motion";
import { DissolveGhost, type InputGhost } from "@/components/motion/input-dissolve";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import type { SoundRole } from "@/components/ui/sensory-ui/config/sound-roles";

/* ------------------------------------------------------------------ */
/* Typography helpers                                                   */
/* ------------------------------------------------------------------ */

export function Label({
  children,
  className = "",
  as: Tag = "p",
}: {
  children: ReactNode;
  className?: string;
  as?: "p" | "span" | "div";
}) {
  const hasColor = /(?:^|\s)text-/.test(className);
  return (
    <Tag
      className={`text-[10px] font-medium uppercase tracking-[0.2em] ${hasColor ? "" : "text-ink/50"} ${className}`}
    >
      {children}
    </Tag>
  );
}

export function DisplayHeading({
  children,
  className = "",
  size = "md",
}: {
  children: ReactNode;
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  const sizes = {
    sm: "text-3xl sm:text-4xl",
    md: "text-[2.6rem] sm:text-5xl",
    lg: "text-5xl sm:text-6xl",
    xl: "text-[clamp(3.1rem,8vw,6.4rem)]",
  } as const;
  return (
    <h1 className={`font-display font-normal leading-[0.92] tracking-[-0.035em] text-ink ${sizes[size]} ${className}`}>
      {children}
    </h1>
  );
}

/* ------------------------------------------------------------------ */
/* Buttons                                                              */
/* ------------------------------------------------------------------ */

type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "destructive" | "lime";
type ButtonSize = "sm" | "md" | "lg" | "icon";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: "bg-ink text-cloud hover:bg-ink/88 shadow-[0_10px_24px_-14px_rgba(25,23,31,0.55)]",
  secondary: "border border-border-soft bg-cloud text-ink hover:border-lavender-deep hover:bg-lilac-mist/40",
  outline: "border border-ink/25 bg-transparent text-ink hover:border-ink hover:bg-ink/5",
  ghost: "text-ink/65 hover:bg-surface-muted hover:text-ink",
  destructive: "border border-error/30 bg-error/8 text-error hover:bg-error/14",
  lime: "bg-lime text-ink hover:brightness-97 shadow-[0_10px_24px_-16px_rgba(68,139,105,0.7)]",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3 text-[13px] rounded-[10px] gap-1.5",
  md: "min-h-11 px-4 text-sm rounded-xl gap-2",
  lg: "min-h-12 px-5 text-[15px] rounded-[14px] gap-2",
  icon: "h-11 w-11 rounded-full p-0 gap-0",
};

export interface ButtonProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    | "type"
    | "onClick"
    | "onDrag"
    | "onDragStart"
    | "onDragEnd"
    | "onAnimationStart"
    | "onAnimationEnd"
    | "onAnimationIteration"
    | "style"
  > {
  variant?: ButtonVariant;
  size?: ButtonSize;
  type?: "button" | "submit" | "reset";
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  loading?: boolean;
  iconLeft?: ReactNode;
  iconRight?: ReactNode;
  fullWidth?: boolean;
  ariaLabel?: string;
  /** Sensory UI role played on click. Defaults to a light tap; pass false to silence. */
  sound?: SoundRole | false;
  children?: ReactNode;
}

export function Button({
  children,
  variant = "primary",
  size = "md",
  type = "button",
  onClick,
  disabled,
  loading = false,
  className = "",
  ariaLabel,
  iconLeft,
  iconRight,
  fullWidth = false,
  sound = "interaction.tap",
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;
  const reduce = useShouldReduceMotion();
  const { spring } = useMotionTokens();
  const press = useTempoTransition(spring.press);
  const { playSound } = useSensoryUI();
  return (
    <motion.button
      type={type}
      initial={{ transform: "scale(1)" }}
      whileTap={isDisabled ? undefined : { transform: `scale(${reduce ? 1 : 0.97})` }}
      transition={press}
      disabled={isDisabled}
      onClick={(event) => {
        if (sound) void playSound(sound);
        onClick?.(event);
      }}
      aria-label={ariaLabel}
      aria-busy={loading || undefined}
      className={`inline-flex shrink-0 select-none items-center justify-center font-medium transition-colors duration-200 active:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender-deep disabled:cursor-not-allowed disabled:opacity-40 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? "w-full" : ""} ${className}`}
      {...rest}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : iconLeft ? (
        <span className="inline-flex shrink-0 items-center" aria-hidden="true">
          {iconLeft}
        </span>
      ) : null}
      {children}
      {iconRight && !loading ? (
        <span className="inline-flex shrink-0 items-center" aria-hidden="true">
          {iconRight}
        </span>
      ) : null}
    </motion.button>
  );
}

/** Small back / return link used at the top of sub-screens. */
export function BackLink({
  children,
  onClick,
  className = "",
}: {
  children: ReactNode;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group mb-6 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm text-ink/60 transition hover:text-ink ${className}`}
    >
      <ArrowRight className="h-4 w-4 rotate-180 transition-transform duration-200 group-hover:-translate-x-0.5" aria-hidden="true" />
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Surfaces                                                             */
/* ------------------------------------------------------------------ */

export function Surface({
  children,
  className = "",
  tone = "cloud",
  as: Tag = "div",
  ...rest
}: {
  children: ReactNode;
  className?: string;
  tone?: "cloud" | "muted" | "lilac" | "ink" | "lavender" | "dashed";
  as?: "div" | "section" | "article" | "li";
} & Omit<React.HTMLAttributes<HTMLElement>, "children" | "className">) {
  const tones = {
    cloud: "border border-border-soft bg-cloud",
    muted: "border border-border-soft bg-surface-muted/70",
    lilac: "border border-lavender/40 bg-lilac-mist/60",
    lavender: "bg-lavender text-ink",
    ink: "bg-ink text-cloud",
    dashed: "border border-dashed border-ink/20 bg-cloud/60",
  } as const;
  return (
    <Tag className={`rounded-[22px] ${tones[tone]} ${className}`} {...rest}>
      {children}
    </Tag>
  );
}

export function Pill({
  children,
  tone = "neutral",
  className = "",
  icon,
}: {
  children: ReactNode;
  tone?: "neutral" | "lilac" | "lime" | "success" | "error" | "warning" | "ink" | "outline";
  className?: string;
  icon?: ReactNode;
}) {
  const tones = {
    neutral: "bg-surface-muted text-ink/75",
    lilac: "bg-lilac-mist text-ink/80",
    lime: "bg-lime text-ink",
    success: "bg-success/12 text-success",
    error: "bg-error/12 text-error",
    warning: "bg-warning/15 text-warning-ink",
    ink: "bg-ink text-cloud",
    outline: "border border-border-soft bg-cloud text-ink/70",
  } as const;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] leading-none tracking-[0.02em] ${tones[tone]} ${className}`}
    >
      {icon ? <span className="inline-flex" aria-hidden="true">{icon}</span> : null}
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Fields                                                               */
/* ------------------------------------------------------------------ */

export interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "text" | "email" | "password" | "number" | "search" | "date" | "time";
  multiline?: boolean;
  rows?: number;
  error?: string | null;
  helper?: string | null;
  maxLength?: number;
  min?: number | string;
  max?: number | string;
  autoComplete?: string;
  required?: boolean;
  inputMode?: "text" | "numeric" | "decimal" | "email" | "search" | "url" | "tel";
  name?: string;
  id?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  showCount?: boolean;
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  onBlur?: (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  inputRef?: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  leadingIcon?: ReactNode;
  trailing?: ReactNode;
  className?: string;
  /** Ghost of text cleared from this field; dissolves upward over the input. */
  dissolveGhost?: InputGhost | null;
  onDissolveDone?: () => void;
}

export function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  multiline = false,
  rows,
  error,
  helper,
  maxLength,
  min,
  max,
  autoComplete,
  required,
  inputMode,
  name,
  id: idProp,
  autoFocus,
  disabled,
  readOnly,
  showCount = false,
  onKeyDown,
  onBlur,
  inputRef,
  leadingIcon,
  trailing,
  className = "",
  dissolveGhost,
  onDissolveDone,
}: FieldProps) {
  const generatedId = useId();
  const id = idProp ?? generatedId;
  const messageId = `${id}-message`;
  const hasError = Boolean(error);

  const sharedClasses = `min-h-12 w-full rounded-xl border bg-cloud px-4 py-3 text-sm text-ink outline-none transition duration-200 placeholder:text-ink/32 focus:ring-4 focus:ring-lilac-mist disabled:bg-surface-muted disabled:text-ink/50 read-only:bg-surface-muted/50 ${
    leadingIcon ? "pl-10" : ""
  } ${trailing ? "pr-10" : ""} ${
    hasError
      ? "animate-crudd-shake border-error/60 focus:border-error focus:ring-error/10"
      : "border-border-soft hover:border-ink/20 focus:border-lavender-deep"
  }`;

  return (
    <div className={`block ${className}`}>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="block text-xs text-ink/75">
          {label}
          {required ? <span className="ml-0.5 text-error" aria-hidden="true">*</span> : null}
        </label>
        {showCount && maxLength ? (
          <span className="text-[11px] tabular-nums text-ink/40">
            {value.length}/{maxLength}
          </span>
        ) : null}
      </div>
      <div className="relative">
        {leadingIcon ? (
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink/40" aria-hidden="true">
            {leadingIcon}
          </span>
        ) : null}
        {multiline ? (
          <textarea
            id={id}
            name={name}
            ref={inputRef as React.RefObject<HTMLTextAreaElement>}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            maxLength={maxLength}
            required={required}
            rows={rows}
            disabled={disabled}
            readOnly={readOnly}
            autoFocus={autoFocus}
            aria-invalid={hasError}
            aria-describedby={error || helper ? messageId : undefined}
            onKeyDown={onKeyDown}
            onBlur={onBlur}
            className={`${sharedClasses} min-h-28 resize-y leading-6`}
          />
        ) : (
          <input
            id={id}
            name={name}
            ref={inputRef as React.RefObject<HTMLInputElement>}
            type={type}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            maxLength={maxLength}
            min={min}
            max={max}
            autoComplete={autoComplete}
            required={required}
            inputMode={inputMode}
            disabled={disabled}
            readOnly={readOnly}
            autoFocus={autoFocus}
            aria-invalid={hasError}
            aria-describedby={error || helper ? messageId : undefined}
            onKeyDown={onKeyDown}
            onBlur={onBlur}
            className={sharedClasses}
          />
        )}
        <DissolveGhost
          ghost={dissolveGhost ?? null}
          onDone={onDissolveDone}
          multiline={multiline}
          className={`inset-px bg-cloud px-4 py-3 text-sm text-ink ${
            leadingIcon ? "pl-10" : ""
          } ${multiline ? "leading-6" : ""}`}
        />
        {trailing ? <span className="absolute right-2 top-1/2 -translate-y-1/2">{trailing}</span> : null}
      </div>
      {error ? (
        <motion.p
          id={messageId}
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: MOTION_EASE.standard }}
          className="mt-1.5 flex items-start gap-1.5 text-xs leading-5 text-error"
          role="alert"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </motion.p>
      ) : helper ? (
        <p id={messageId} className="mt-1.5 text-xs leading-5 text-ink/50">
          {helper}
        </p>
      ) : null}
    </div>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  helper,
  className = "",
  id: idProp,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  helper?: string;
  className?: string;
  id?: string;
}) {
  const generatedId = useId();
  const id = idProp ?? generatedId;
  return (
    <div className={`block ${className}`}>
      <label htmlFor={id} className="mb-2 block text-xs text-ink/75">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="crudd-select min-h-12 w-full appearance-none rounded-xl border border-border-soft bg-cloud px-4 py-3 text-sm text-ink outline-none transition focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {helper ? <p className="mt-1.5 text-xs leading-5 text-ink/50">{helper}</p> : null}
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className = "",
}: {
  options: Array<{ value: T; label: string; icon?: ReactNode }>;
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  const { playSound } = useSensoryUI();
  return (
    <div role="radiogroup" aria-label={label} className={`flex rounded-[14px] bg-surface-muted p-1 ${className}`}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => {
              if (!active) void playSound("navigation.tab");
              onChange(option.value);
            }}
            className={`relative flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-3 text-sm transition-colors duration-200 ${
              active ? "text-ink" : "text-ink/55 hover:text-ink"
            }`}
          >
            {active ? (
              <motion.span
                layoutId={`segmented-${label}`}
                className="absolute inset-0 rounded-[10px] bg-cloud shadow-[0_2px_8px_rgba(25,23,31,0.08)]"
                transition={{ duration: 0.26, ease: MOTION_EASE.standard }}
                aria-hidden="true"
              />
            ) : null}
            <span className="relative inline-flex items-center gap-1.5">
              {option.icon}
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  id: idProp,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  id?: string;
}) {
  const generatedId = useId();
  const id = idProp ?? generatedId;
  const { playSound } = useSensoryUI();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-sm text-ink">
          {label}
        </label>
        {description ? <p className="mt-1 text-xs leading-5 text-ink/55">{description}</p> : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => {
          void playSound("interaction.toggle");
          onChange(!checked);
        }}
        className={`relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ${
          checked ? "bg-lavender-deep" : "bg-ink/15"
        }`}
      >
        <motion.span
          layout
          transition={{ duration: 0.22, ease: MOTION_EASE.spring }}
          className={`absolute top-1 h-5 w-5 rounded-full bg-cloud shadow-sm ${checked ? "right-1" : "left-1"}`}
        />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Feedback: notices, toasts, dialogs, skeletons                        */
/* ------------------------------------------------------------------ */

export function Notice({
  tone = "info",
  children,
  className = "",
  action,
}: {
  tone?: "info" | "success" | "warning" | "error";
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  const cfg = {
    info: { cls: "border-lavender/55 bg-lilac-mist/60 text-ink", Icon: Info, iconCls: "text-lavender-deep" },
    success: { cls: "border-success/30 bg-success/8 text-ink", Icon: CheckCircle2, iconCls: "text-success" },
    warning: { cls: "border-warning/40 bg-warning/10 text-ink", Icon: AlertCircle, iconCls: "text-warning" },
    error: { cls: "border-error/30 bg-error/8 text-ink", Icon: XCircle, iconCls: "text-error" },
  } as const;
  const { cls, Icon, iconCls } = cfg[tone];
  const reduce = useShouldReduceMotion();
  const { transition } = useMotionTokens();
  const reveal = useTempoTransition(transition.reveal);
  return (
    <motion.div
      role={tone === "error" ? "alert" : "status"}
      initial={{ opacity: 0, transform: reduce ? "none" : "translateY(5px)" }}
      animate={{ opacity: 1, transform: reduce ? "none" : "translateY(0px)" }}
      transition={reveal}
      className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-5 ${cls} ${className}`}
    >
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconCls}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </motion.div>
  );
}

export type ToastTone = "default" | "success" | "error" | "info";

export interface ToastItem {
  id: number;
  title: string;
  description?: string;
  tone: ToastTone;
}

let toastSeq = 0;
const EMPTY_TOASTS: ToastItem[] = [];
let toastItems: ToastItem[] = [];
const toastListeners = new Set<() => void>();

function emitToast() {
  toastListeners.forEach((listener) => listener());
}

export function toast(input: { title: string; description?: string; tone?: ToastTone; durationMs?: number }): void {
  if (typeof window === "undefined") return;
  const item: ToastItem = {
    id: ++toastSeq,
    title: input.title,
    description: input.description,
    tone: input.tone ?? "default",
  };
  toastItems = [...toastItems.slice(-2), item];
  emitToast();
  window.setTimeout(
    () => {
      toastItems = toastItems.filter((t) => t.id !== item.id);
      emitToast();
    },
    input.durationMs ?? 3600,
  );
}

function subscribeToast(listener: () => void) {
  toastListeners.add(listener);
  return () => toastListeners.delete(listener);
}

export function Toaster() {
  const items = useSyncExternalStore(
    subscribeToast,
    () => toastItems,
    () => EMPTY_TOASTS,
  );
  const reduce = useShouldReduceMotion();
  const { spring, transition } = useMotionTokens();
  const enter = useTempoTransition(spring.toast);
  const exit = useTempoTransition(transition.dismiss);
  const { playSound } = useSensoryUI();
  const seenToasts = useRef<Set<number>>(new Set());
  useEffect(() => {
    for (const item of items) {
      if (seenToasts.current.has(item.id)) continue;
      seenToasts.current.add(item.id);
      // Toast errors get a gentle warning instead of a punishing error buzz.
      const role: SoundRole =
        item.tone === "success"
          ? "notification.success"
          : item.tone === "error"
            ? "notification.warning"
            : "notification.info";
      void playSound(role);
    }
  }, [items, playSound]);
  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(5.75rem+var(--safe-bottom))] z-50 flex flex-col items-center gap-2 px-4 lg:bottom-7 lg:items-end lg:px-7"
    >
      <AnimatePresence initial={false}>
        {items.map((item) => (
          <motion.div
            key={item.id}
            initial={{
              opacity: 0,
              transform: reduce ? "none" : "translateY(14px) scale(0.96)",
              filter: "blur(4px)",
            }}
            animate={{
              opacity: 1,
              transform: reduce ? "none" : "translateY(0px) scale(1)",
              filter: "blur(0px)",
            }}
            exit={{
              opacity: 0,
              transform: reduce ? "none" : "translateY(8px) scale(0.96)",
              filter: "blur(4px)",
              transition: exit,
            }}
            transition={enter}
            className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-ink/10 bg-ink px-4 py-3 text-cloud shadow-[0_20px_48px_-16px_rgba(25,23,31,0.55)]"
          >
            <span
              className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${
                item.tone === "success"
                  ? "bg-lime text-ink"
                  : item.tone === "error"
                    ? "bg-error text-cloud"
                    : item.tone === "info"
                      ? "bg-lavender text-ink"
                      : "bg-cloud/15 text-cloud"
              }`}
              aria-hidden="true"
            >
              {item.tone === "success" ? (
                <Check className="h-3 w-3" />
              ) : item.tone === "error" ? (
                <X className="h-3 w-3" />
              ) : (
                <Info className="h-3 w-3" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm leading-5">{item.title}</p>
              {item.description ? <p className="mt-0.5 text-xs leading-5 text-cloud/65">{item.description}</p> : null}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dialog                                                               */
/* ------------------------------------------------------------------ */

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  tone = "default",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  tone?: "default" | "danger";
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<Element | null>(null);
  const reduce = useShouldReduceMotion();
  const { spring, transition } = useMotionTokens();
  const dialogSpring = useTempoTransition(spring.dialog);
  const overlay = useTempoTransition(transition.overlay);
  const dismiss = useTempoTransition(transition.dismiss);
  const { playSound } = useSensoryUI();
  const wasOpen = useRef(false);

  useEffect(() => {
    if (wasOpen.current === open) return;
    wasOpen.current = open;
    void playSound(open ? "overlay.open" : "overlay.close");
  }, [open, playSound]);

  useEffect(() => {
    if (!open) return;
    previouslyFocused.current = document.activeElement;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key === "Tab" && panelRef.current) {
        const focusables = panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey, true);
    const t = window.setTimeout(() => {
      const target = panelRef.current?.querySelector<HTMLElement>("[data-autofocus]") ?? panelRef.current;
      target?.focus();
    }, 40);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey, true);
      window.clearTimeout(t);
      document.body.style.overflow = prevOverflow;
      (previouslyFocused.current as HTMLElement | null)?.focus?.();
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="fixed inset-0 z-[60] flex items-end justify-center p-4 sm:items-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={overlay}
        >
          <div
            className="absolute inset-0 bg-ink/45 backdrop-blur-[3px]"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="dialog-title"
            tabIndex={-1}
            initial={{
              opacity: 0,
              transform: reduce ? "none" : "perspective(500px) rotateX(-20deg) scale(0.8)",
            }}
            animate={{ opacity: 1, transform: reduce ? "none" : "perspective(500px) rotateX(0deg) scale(1)" }}
            exit={{
              opacity: 0,
              transform: reduce ? "none" : "perspective(500px) rotateX(-12deg) scale(0.88)",
              transition: dismiss,
            }}
            transition={dialogSpring}
            className="relative w-full max-w-md rounded-[26px] border border-border-soft bg-cloud p-6 shadow-[0_32px_80px_-24px_rgba(25,23,31,0.45)] outline-none sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="dialog-title" className="font-display text-3xl leading-none tracking-[-0.02em] text-ink">
                  {title}
                </h2>
                {description ? <p className="mt-3 text-sm leading-6 text-ink/60">{description}</p> : null}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close dialog"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink/50 transition hover:bg-surface-muted hover:text-ink"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            {children ? <div className="mt-5">{children}</div> : null}
            {footer ? (
              <div className={`mt-7 flex flex-wrap justify-end gap-2 ${tone === "danger" ? "" : ""}`}>{footer}</div>
            ) : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/* ------------------------------------------------------------------ */
/* Progress                                                             */
/* ------------------------------------------------------------------ */

export function ProgressBar({
  value,
  max = 100,
  tone = "lavender",
  className = "",
  label,
}: {
  value: number;
  max?: number;
  tone?: "lavender" | "lime" | "success" | "ink";
  className?: string;
  label?: string;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const reduce = useShouldReduceMotion();
  const { spring } = useMotionTokens();
  const progress = useTempoTransition(spring.progress);
  const tones = {
    lavender: "bg-lavender-deep",
    lime: "bg-lime",
    success: "bg-success",
    ink: "bg-ink",
  } as const;
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      aria-label={label}
      className={`h-1.5 w-full overflow-hidden rounded-full bg-ink/8 ${className}`}
    >
      <motion.div
        className={`h-full w-full origin-left rounded-full ${tones[tone]}`}
        initial={false}
        animate={{ transform: `scaleX(${pct / 100})` }}
        transition={reduce ? { duration: 0 } : progress}
      />
    </div>
  );
}

export function ProgressRing({
  value,
  max = 100,
  size = 56,
  stroke = 5,
  tone = "var(--color-lavender-deep)",
  children,
}: {
  value: number;
  max?: number;
  size?: number;
  stroke?: number;
  tone?: string;
  children?: ReactNode;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const reduce = useShouldReduceMotion();
  const { spring } = useMotionTokens();
  const progress = useTempoTransition(spring.progress);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          className="text-ink/15"
          strokeWidth={stroke}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          style={{ stroke: tone }}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={false}
          animate={{ strokeDashoffset: c * (1 - pct) }}
          transition={reduce ? { duration: 0 } : progress}
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center">{children}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Empty state                                                          */
/* ------------------------------------------------------------------ */

export function EmptyState({
  title,
  body,
  action,
  onAction,
  secondaryAction,
  onSecondaryAction,
  icon,
  tone = "default",
}: {
  title: string;
  body: string;
  action?: string;
  onAction?: () => void;
  secondaryAction?: string;
  onSecondaryAction?: () => void;
  icon?: ReactNode;
  tone?: "default" | "playful";
}) {
  return (
    <div
      className={`relative overflow-hidden rounded-[26px] border border-dashed px-6 py-14 text-center sm:px-10 sm:py-16 ${
        tone === "playful" ? "border-lavender/60 bg-lilac-mist/40" : "border-ink/15 bg-cloud/70"
      }`}
    >
      {tone === "playful" ? (
        <>
          <span
            className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-lavender/35"
            aria-hidden="true"
          />
          <span
            className="pointer-events-none absolute -bottom-8 -left-8 h-20 w-20 rounded-full bg-lime/50"
            aria-hidden="true"
          />
        </>
      ) : null}
      {icon ? (
        <motion.span
          initial={{ opacity: 0, scale: 0.78, rotate: -8 }}
          animate={{ opacity: 1, scale: 1, rotate: 0 }}
          transition={{ duration: 0.46, ease: MOTION_EASE.spring, delay: 0.04 }}
          className="relative mx-auto mb-5 grid h-14 w-14 place-items-center rounded-[18px_22px_18px_22px] bg-cloud text-lavender-deep shadow-[0_10px_28px_-14px_rgba(25,23,31,0.3)]"
        >
          {icon}
        </motion.span>
      ) : null}
      <motion.h2
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.38, ease: MOTION_EASE.standard, delay: 0.08 }}
        className="relative mx-auto max-w-md font-display text-4xl leading-[0.95] tracking-[-0.02em] text-ink"
      >
        {title}
      </motion.h2>
      <motion.p
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.38, ease: MOTION_EASE.standard, delay: 0.14 }}
        className="relative mx-auto mt-4 max-w-sm text-sm leading-6 text-ink/60"
      >
        {body}
      </motion.p>
      {action && onAction ? (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, ease: MOTION_EASE.standard, delay: 0.2 }}
          className="relative mt-7 flex flex-wrap items-center justify-center gap-3"
        >
          <Button onClick={onAction}>
            {action}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
          {secondaryAction && onSecondaryAction ? (
            <Button variant="ghost" onClick={onSecondaryAction}>
              {secondaryAction}
            </Button>
          ) : null}
        </motion.div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Skeletons                                                            */
/* ------------------------------------------------------------------ */

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton rounded-xl ${className}`} aria-hidden="true" />;
}

export function ScreenSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-5 py-2" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-3 w-28 rounded-full" />
      <Skeleton className="h-14 w-2/3 max-w-md rounded-2xl" />
      <Skeleton className="h-4 w-1/2 max-w-sm rounded-full" />
      <div className="grid gap-4 pt-4 sm:grid-cols-2">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-40 w-full rounded-[22px]" />
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Motion helpers                                                       */
/* ------------------------------------------------------------------ */

/** Scroll-reveal wrapper powered by AOS attributes with a safe fallback. */
export function Reveal({
  children,
  className = "",
  delay = 0,
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  as?: "div" | "section" | "li" | "article";
}) {
  return (
    <Tag data-aos="fade-up" data-aos-delay={delay ? String(delay) : undefined} className={className}>
      {children}
    </Tag>
  );
}

/** Text that swaps with a restrained vertical fade, keeping layout stable. */
export function SwapText({
  text,
  className = "",
  as: Tag = "span",
}: {
  text: string;
  className?: string;
  as?: "span" | "p" | "div";
}) {
  const reduce = useShouldReduceMotion();
  const { transition } = useMotionTokens();
  const swap = useTempoTransition(transition.swap);
  return (
    <Tag className={`relative inline-grid overflow-hidden ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={text}
          layout
          initial={
            reduce
              ? { opacity: 0 }
              : { opacity: 0, transform: "translateY(12px)", filter: "blur(2px)" }
          }
          animate={{ opacity: 1, transform: "translateY(0px)", filter: "blur(0px)" }}
          exit={
            reduce
              ? { opacity: 0 }
              : { opacity: 0, transform: "translateY(-12px)", filter: "blur(2px)" }
          }
          transition={swap}
          className="inline-block"
        >
          {text}
        </motion.span>
      </AnimatePresence>
    </Tag>
  );
}

/* ------------------------------------------------------------------ */
/* Contexts (shared by screens that need a tiny bit of app state)       */
/* ------------------------------------------------------------------ */

export const ScreenContext = createContext<{
  setScreen: (screen: import("@/lib/guest-store").Screen) => void;
  online: boolean;
} | null>(null);

export function useAppContext() {
  const ctx = useContext(ScreenContext);
  if (!ctx) throw new Error("ScreenContext missing");
  return ctx;
}

/** Small helper for screens: run an async action with pending/error state. */
export function useAsyncAction() {
  const [pending, setPending] = useStateSafe(false);
  const [error, setError] = useStateSafe<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setPending(true);
    setError(null);
    try {
      const result = await fn();
      setPending(false);
      return result;
    } catch (err) {
      setPending(false);
      setError(err instanceof Error ? err.message : "Something went wrong.");
      return undefined;
    }
  }, [setPending, setError]);
  return useMemo(() => ({ pending, error, setError, run }), [pending, error, setError, run]);
}
