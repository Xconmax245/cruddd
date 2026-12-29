"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Image from "next/image";
import {
  AlertCircle,
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  Download,
  FileText,
  Flag,
  Gauge,
  Heart,
  Home,
  ImagePlus,
  KeySquare,
  LayoutDashboard,
  Library,
  ListChecks,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Plus,
  RotateCw,
  Search,
  Settings2,
  Share2,
  ShieldCheck,
  Sun,
  Swords,
  Trophy,
  Upload,
  UserRound,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { Effect } from "@animate-ui/react/primitives/effects/effect";
import {
  spring as motionSpring,
  transition as motionTransition,
  useMotionTokens,
  useShouldReduceMotion,
  useTempoTransition,
} from "@/lib/motion";
import { useApp } from "@/lib/app-context";
import { APP_NAME } from "@/lib/brand";
import type { Screen } from "@/lib/guest-store";
import { isIosSafari, promptInstall, useInstallState } from "@/lib/install";
import { localData, useUserSettings } from "@/lib/local-store";
import { resolveThemeWithSystem, useSystemDark } from "@/lib/settings";
import { Button, Dialog, Label, toast } from "@/components/ui/primitives";
import { playUiSound } from "@/components/providers/sensory-provider";

const DESKTOP_NAV: Array<{ id: Screen; label: string; icon: typeof Home }> = [
  { id: "home", label: "Home", icon: Home },
  { id: "setup", label: "Study", icon: Brain },
  { id: "packs", label: "My Packs", icon: ListChecks },
  { id: "library", label: "Library", icon: BookOpen },
  { id: "mistakes", label: "Mistakes", icon: AlertCircle },
  { id: "progress", label: "Progress", icon: Gauge },
  { id: "leaderboard", label: "Leaderboard", icon: Trophy },
  { id: "settings", label: "Settings", icon: Settings2 },
];

// Per BUILD_DIRECTIVE.md §11 precedence: Home, Packs, Library, Progress
const MOBILE_NAV: Array<{ id: Screen; label: string; icon: typeof Home }> = [
  { id: "home", label: "Home", icon: Home },
  { id: "packs", label: "Packs", icon: ListChecks },
  { id: "library", label: "Library", icon: BookOpen },
  { id: "progress", label: "Progress", icon: Gauge },
];

const DESKTOP_ADMIN: Array<{ id: Screen; label: string; icon: typeof Home }> = [
  { id: "admin-overview", label: "Overview", icon: LayoutDashboard },
  { id: "admin-access-codes", label: "Access codes", icon: KeySquare },
  { id: "admin-users", label: "People", icon: UserRound },
  { id: "admin-library", label: "Library", icon: Library },
  { id: "admin-feedback", label: "Feedback", icon: FileText },
  { id: "review", label: "Review queue", icon: ShieldCheck },
  { id: "reports", label: "Reports", icon: Flag },
];

const DESKTOP_MODERATION: Array<{ id: Screen; label: string; icon: typeof Home }> = [
  { id: "review", label: "Review queue", icon: ShieldCheck },
  { id: "reports", label: "Reports", icon: Flag },
];

const BRAND_LOGO_SRC = "/icons/icon-512.png";

function BrandLogo({ size = 36 }: { size?: number }) {
  return (
    <Image
      src={BRAND_LOGO_SRC}
      alt="CRUDD"
      width={size}
      height={size}
      className="h-full w-full scale-[1.6] object-contain"
      priority
    />
  );
}

type MainNavId = "home" | "setup" | "packs" | "library" | "mistakes" | "progress" | "leaderboard" | "settings";
type ShortcutId = "import" | "challenges" | "leaderboard" | "feedback" | "support";
type MobileNavId = "home" | "packs" | "library" | "progress" | "more";
type AdminNavId = "admin-overview" | "admin-users" | "admin-access-codes" | "admin-library" | "admin-feedback" | "review" | "reports";

interface NavLocation {
  /** Highlighted item in the desktop Study desk nav, if any. */
  desktop: MainNavId | null;
  /** Highlighted item in the desktop Shortcuts list, if any. */
  shortcut: ShortcutId | null;
  /** Highlighted item in the mobile bottom bar ("more" = the More sheet). */
  mobile: MobileNavId | null;
  /** Highlighted item in the desktop admin/moderation section, if any. */
  admin?: AdminNavId | null;
}

/**
 * Single source of truth for which navigation item is current on each screen,
 * so desktop, shortcuts and mobile always agree.
 */
const NAV_LOCATION: Record<Screen, NavLocation> = {
  home: { desktop: "home", shortcut: null, mobile: "home" },
  setup: { desktop: "setup", shortcut: null, mobile: "more" },
  study: { desktop: null, shortcut: null, mobile: null },
  summary: { desktop: null, shortcut: null, mobile: null },
  packs: { desktop: "packs", shortcut: null, mobile: "packs" },
  create: { desktop: "packs", shortcut: null, mobile: "packs" },
  picture: { desktop: "packs", shortcut: null, mobile: "packs" },
  library: { desktop: "library", shortcut: null, mobile: "library" },
  mistakes: { desktop: "mistakes", shortcut: null, mobile: "more" },
  "night-before": { desktop: "mistakes", shortcut: null, mobile: "more" },
  progress: { desktop: "progress", shortcut: null, mobile: "progress" },
  leaderboard: { desktop: "leaderboard", shortcut: null, mobile: "more" },
  settings: { desktop: "settings", shortcut: null, mobile: "more" },
  "change-password": { desktop: "settings", shortcut: null, mobile: "more" },
  import: { desktop: null, shortcut: "import", mobile: "packs" },
  challenges: { desktop: null, shortcut: "challenges", mobile: "more" },
  challenge: { desktop: null, shortcut: "challenges", mobile: "more" },
  feedback: { desktop: null, shortcut: "feedback", mobile: "more" },
  support: { desktop: null, shortcut: "support", mobile: "more" },
  review: { desktop: null, shortcut: null, mobile: "more", admin: "review" },
  reports: { desktop: null, shortcut: null, mobile: "more", admin: "reports" },
  "admin-overview": { desktop: null, shortcut: null, mobile: "more", admin: "admin-overview" },
  "admin-users": { desktop: null, shortcut: null, mobile: "more", admin: "admin-users" },
  "admin-library": { desktop: null, shortcut: null, mobile: "more", admin: "admin-library" },
  "admin-feedback": { desktop: null, shortcut: null, mobile: "more", admin: "admin-feedback" },
  "admin-access-codes": { desktop: null, shortcut: null, mobile: "more", admin: "admin-access-codes" },
  auth: { desktop: null, shortcut: null, mobile: null },
};

/** Study and summary keep the calmest chrome: no nav, no plus. */
function isFocusScreen(screen: Screen): boolean {
  return screen === "study" || screen === "summary";
}

/* ------------------------------------------------------------------ */
/* Gooey plus reveal (signature interaction, §4.5)                     */
/* ------------------------------------------------------------------ */

function GooeyPlus({
  actions,
}: {
  actions: Array<{ label: string; hint: string; icon: typeof Plus; onSelect: () => void }>;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const reduce = useShouldReduceMotion();
  const { spring, transition } = useMotionTokens();
  const gooey = useTempoTransition(spring.pop);
  const dismiss = useTempoTransition(transition.dismiss);
  const itemReveal = useTempoTransition(transition.reveal);
  const press = useTempoTransition(spring.press);
  const screen = useApp().screen;

  // Close on navigation (e.g. the user tapped a bottom-nav tab while the menu was open).
  useEffect(() => {
    const id = window.setTimeout(() => setOpen(false), 0);
    return () => window.clearTimeout(id);
  }, [screen]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        containerRef.current?.querySelector<HTMLButtonElement>("[data-gooey-trigger]")?.focus();
      }
    };
    // pointerdown covers mouse, touch and pen and fires before a tap turns into a click.
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown, true);
    // Focus the first action so keyboard and screen-reader users land inside the menu.
    const focusId = window.setTimeout(() => {
      menuRef.current?.querySelector<HTMLButtonElement>("[role='menuitem']")?.focus({ preventScroll: true });
    }, 30);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.clearTimeout(focusId);
    };
  }, [open]);

  const select = (action: (typeof actions)[number]) => {
    setOpen(false);
    action.onSelect();
  };

  return (
    // Fixed wrapper is exactly the button's size so the button never shifts;
    // the menu is anchored above it with absolute positioning.
    <div
      ref={containerRef}
      className="shell-pop fixed bottom-[calc(5.75rem+var(--safe-bottom))] right-4 z-40 lg:bottom-8 lg:right-8"
    >
      <AnimatePresence>
        {open ? (
          <motion.div
            ref={menuRef}
            id="gooey-plus-menu"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.82, borderRadius: 48 }}
            animate={{ opacity: 1, y: 0, scale: 1, borderRadius: 26 }}
            exit={
              reduce
                ? { opacity: 0 }
                : { opacity: 0, y: 14, scale: 0.86, borderRadius: 48, transition: dismiss }
            }
            transition={gooey}
            role="menu"
            aria-label="Add content"
            className="absolute bottom-[calc(100%+1rem)] right-0 z-10 origin-bottom-right max-h-[min(26rem,calc(100dvh-11rem))] w-[min(19rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-[26px] border border-border-soft bg-cloud p-2 shadow-[0_28px_64px_-20px_rgba(25,23,31,0.4)]"
          >
            {actions.map((action, index) => {
              const Icon = action.icon;
              return (
                <motion.button
                  key={action.label}
                  type="button"
                  role="menuitem"
                  initial={reduce ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...itemReveal, delay: 0.05 + index * 0.045 }}
                  onClick={() => select(action)}
                  className="group flex min-h-[52px] w-full touch-manipulation items-center gap-3 rounded-[18px] px-3 py-2.5 text-left transition-colors hover:bg-lilac-mist focus-visible:bg-lilac-mist focus-visible:outline-none active:bg-lilac-mist"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[12px_14px_12px_14px] bg-lilac-mist text-lavender-deep transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105">
                    <Icon className="h-4 w-4" aria-hidden="true" strokeWidth={1.8} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm text-ink">{action.label}</span>
                    <span className="block truncate text-xs text-ink/50">{action.hint}</span>
                  </span>
                </motion.button>
              );
            })}
          </motion.div>
        ) : null}
      </AnimatePresence>

      <motion.button
        type="button"
        data-gooey-trigger
        whileTap={reduce ? undefined : { scale: 0.9, transition: press }}
        animate={{
          rotate: open ? 135 : 0,
          borderRadius: open ? "46% 54% 52% 48% / 52% 46% 54% 48%" : "30% 34% 30% 36% / 32% 30% 36% 30%",
        }}
        transition={gooey}
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls="gooey-plus-menu"
        aria-label={open ? "Close add menu" : "Add content"}
        className={`relative z-20 grid h-14 w-14 touch-manipulation place-items-center text-cloud shadow-[0_14px_28px_-10px_rgba(25,23,31,0.5)] transition-colors duration-300 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-lavender/60 ${
          open ? "bg-lavender-deep" : "bg-ink hover:bg-ink/90"
        }`}
      >
        {!open ? (
          <motion.span
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ ...spring.checkPop, delay: 0.35 }}
            className="absolute right-1.5 top-1.5 h-3 w-3 rounded-full bg-lime ring-2 ring-ink"
            aria-hidden="true"
          />
        ) : null}
        <Plus className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
      </motion.button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* User menu                                                           */
/* ------------------------------------------------------------------ */

function UserMenu() {
  const { auth, navigate, signOut } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useShouldReduceMotion();
  const { transition } = useMotionTokens();
  const menu = useTempoTransition(transition.menu);
  const dismiss = useTempoTransition(transition.dismiss);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!auth) {
    return (
      <button
        type="button"
        onClick={() => navigate("auth")}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border-soft bg-cloud px-3.5 text-xs text-ink/80 transition hover:border-lavender-deep hover:text-ink"
      >
        <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Sign in</span>
      </button>
    );
  }

  const initials = auth.profile.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  const isAdmin = auth.profile.role === "admin";
  const isStaff = auth.profile.role === "reviewer" || isAdmin;

  const items: Array<{ label: string; icon: typeof Home; action: () => void }> = [
    { label: "My packs", icon: ListChecks, action: () => navigate("packs") },
    { label: "Challenges", icon: Swords, action: () => navigate("challenges") },
    { label: "Leaderboard", icon: Trophy, action: () => navigate("leaderboard") },
    { label: "Settings", icon: Settings2, action: () => navigate("settings") },
    ...(isStaff && !isAdmin ? [{ label: "Review queue", icon: ShieldCheck, action: () => navigate("review") }] : []),
    ...(isStaff && !isAdmin ? [{ label: "Reports", icon: Flag, action: () => navigate("reports") }] : []),
    ...(isAdmin ? [{ label: "Admin console", icon: LayoutDashboard, action: () => navigate("admin-overview") }] : []),
  ];

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border-soft bg-cloud py-1 pl-1 pr-3 transition hover:border-lavender-deep"
      >
        <span className="grid h-8 w-8 place-items-center rounded-full bg-ink text-[11px] text-lime">
          {initials || <UserRound className="h-4 w-4" aria-hidden="true" />}
        </span>
        <span className="hidden max-w-28 truncate text-xs text-ink/80 sm:inline">{auth.profile.name}</span>
        <ChevronDown className={`h-3.5 w-3.5 text-ink/45 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            initial={{ opacity: 0, transform: reduce ? "none" : "translateY(-6px) scale(0.9)" }}
            animate={{ opacity: 1, transform: reduce ? "none" : "translateY(0px) scale(1)" }}
            exit={{
              opacity: 0,
              transform: reduce ? "none" : "translateY(-4px) scale(0.95)",
              transition: dismiss,
            }}
            transition={menu}
            style={{ transformOrigin: "top right" }}
            role="menu"
            className="absolute right-0 top-[calc(100%+8px)] z-40 w-60 rounded-2xl border border-border-soft bg-cloud p-1.5 shadow-[0_24px_56px_-24px_rgba(25,23,31,0.4)]"
          >
            <div className="px-3 py-2.5">
              <p className="truncate text-sm text-ink">{auth.profile.name}</p>
              <p className="truncate text-xs text-ink/50">{auth.user.email}</p>
              <span className="mt-2 inline-flex rounded-full bg-lilac-mist px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-ink/70">
                {auth.profile.role}
              </span>
            </div>
            <div className="my-1 h-px bg-border-soft" />
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    item.action();
                  }}
                  className="flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm text-ink/80 transition hover:bg-lilac-mist hover:text-ink"
                >
                  <Icon className="h-4 w-4 text-ink/50" aria-hidden="true" strokeWidth={1.8} />
                  {item.label}
                </button>
              );
            })}
            <div className="my-1 h-px bg-border-soft" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void signOut();
              }}
              className="flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm text-ink/70 transition hover:bg-error/8 hover:text-error"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" strokeWidth={1.8} />
              Sign out
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Mobile "more" sheet                                                 */
/* ------------------------------------------------------------------ */

function MobileMoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { navigate, auth } = useApp();
  const reduce = useShouldReduceMotion();
  const { transition } = useMotionTokens();
  const overlay = useTempoTransition(transition.overlay);
  const sheet = useTempoTransition(transition.sheet);
  const dismiss = useTempoTransition(transition.dismiss);
  const itemReveal = useTempoTransition(transition.reveal);
  const isAdmin = auth?.profile.role === "admin";
  const isStaff = auth?.profile.role === "reviewer" || isAdmin;
  const items: Array<{ label: string; hint: string; icon: typeof Home; screen: Screen }> = [
    { label: "Study", hint: "Pick a pack and start", icon: Brain, screen: "setup" },
    { label: "Mistakes", hint: "Your personal mistake deck", icon: AlertCircle, screen: "mistakes" },
    { label: "Leaderboard", hint: "XP, levels and class ranking", icon: Trophy, screen: "leaderboard" },
    { label: "Challenges", hint: "Duel a classmate with a link", icon: Swords, screen: "challenges" },
    { label: "Feedback", hint: "Tell us what to fix", icon: FileText, screen: "feedback" },
    ...(isStaff && !isAdmin
      ? [{ label: "Review queue", hint: "Approve or reject submissions", icon: ShieldCheck, screen: "review" as Screen }]
      : []),
    ...(isStaff && !isAdmin
      ? [{ label: "Reports", hint: "Resolve card reports", icon: Flag, screen: "reports" as Screen }]
      : []),
    ...(isAdmin
      ? [
          {
            label: "Admin console",
            hint: "People, codes, library and moderation",
            icon: LayoutDashboard,
            screen: "admin-overview" as Screen,
          },
        ]
      : []),
  ];

  const shareApp = async () => {
    const url = typeof window !== "undefined" ? window.location.origin : "";
    const text = `Study smarter with ${APP_NAME} — active recall flashcards for our department.`;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({ title: APP_NAME, text, url });
        onClose();
        return;
      }
      await navigator.clipboard.writeText(`${text} ${url}`);
      toast({ title: "Link copied", description: "Share it with a classmate.", tone: "success" });
      onClose();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      toast({ title: "Couldn't share", description: url, tone: "info" });
    }
  };

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="fixed inset-0 z-[55] lg:hidden"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={overlay}
        >
          <div className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]" onClick={onClose} aria-hidden="true" />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="More destinations"
            initial={{ opacity: reduce ? 0 : 1, transform: reduce ? "none" : "translateY(100%)" }}
            animate={{ opacity: 1, transform: reduce ? "none" : "translateY(0%)" }}
            exit={{
              opacity: reduce ? 0 : 1,
              transform: reduce ? "none" : "translateY(100%)",
              transition: dismiss,
            }}
            transition={sheet}
            className="absolute inset-x-0 bottom-0 max-h-[84dvh] overflow-y-auto overscroll-contain rounded-t-[28px] border-t border-border-soft bg-cloud px-5 pb-[calc(1.5rem+var(--safe-bottom))] pt-3"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-ink/15" aria-hidden="true" />
            <div className="mb-3 flex items-center justify-between">
              <Label>More</Label>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close menu"
                className="grid h-10 w-10 place-items-center rounded-full text-ink/55 hover:bg-surface-muted"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {items.map((item, index) => {
                const Icon = item.icon;
                return (
                  <motion.button
                    key={item.label}
                    type="button"
                    initial={reduce ? false : { opacity: 0, y: 14, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ ...itemReveal, delay: 0.05 + index * 0.035 }}
                    onClick={() => {
                      onClose();
                      navigate(item.screen);
                    }}
                    className="group flex min-h-[76px] flex-col items-start justify-between rounded-2xl border border-border-soft bg-cloud p-3.5 text-left transition hover:border-lavender-deep"
                  >
                    <Icon
                      className="h-5 w-5 text-lavender-deep transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110"
                      aria-hidden="true"
                      strokeWidth={1.8}
                    />
                    <span>
                      <span className="block text-sm text-ink">{item.label}</span>
                      <span className="block text-[11px] leading-4 text-ink/50">{item.hint}</span>
                    </span>
                  </motion.button>
                );
              })}
            </div>

            <div className="mt-5">
              <Label>More</Label>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {[
                  { label: "Settings", icon: Settings2, action: () => navigate("settings") },
                  { label: "Share", icon: Share2, action: () => void shareApp() },
                  { label: "Support", icon: Heart, action: () => navigate("support") },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        if (item.label !== "Share") onClose();
                        item.action();
                      }}
                      className="flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-border-soft bg-cloud px-2 text-xs text-ink/75 transition hover:border-lavender-deep hover:bg-lilac-mist/40 hover:text-ink"
                    >
                      <Icon className="h-4 w-4 text-lavender-deep" aria-hidden="true" strokeWidth={1.8} />
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/* ------------------------------------------------------------------ */
/* Reload button                                                       */
/* ------------------------------------------------------------------ */

function ReloadButton() {
  const { activeRun } = useApp();
  const [confirm, setConfirm] = useState(false);
  const reduce = useShouldReduceMotion();
  const { transition } = useMotionTokens();
  const spin = useTempoTransition(transition.spin);

  // A study run in progress lives in memory until it is finished, so a hard
  // reload would drop the remaining cards: ask first in that one case.
  const onReload = () => {
    if (activeRun) {
      setConfirm(true);
      return;
    }
    window.location.reload();
  };

  return (
    <>
      <motion.button
        type="button"
        onClick={onReload}
        aria-label="Reload page"
        title="Reload page"
        whileTap={reduce ? undefined : { rotate: -90, scale: 0.94 }}
        transition={spin}
        className="grid h-11 w-11 place-items-center rounded-full border border-border-soft bg-cloud text-ink/70 transition hover:border-lavender-deep hover:text-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-lavender/40"
      >
        <RotateCw className="h-4 w-4" aria-hidden="true" />
      </motion.button>
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Reload the page?"
        description="You are in the middle of a study run. Reloading closes the app and drops the cards you have not reached yet. Cards you already answered stay saved."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Keep studying
            </Button>
            <Button variant="primary" onClick={() => window.location.reload()}>
              Reload page
            </Button>
          </>
        }
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Theme toggle                                                        */
/* ------------------------------------------------------------------ */

function SoundToggle() {
  const settings = useUserSettings();
  const next = !settings.sound;
  const label = next ? "Turn sounds on" : "Turn sounds off";

  return (
    <button
      type="button"
      onClick={() => {
        playUiSound("interaction.toggle");
        localData.settings.set({ ...settings, sound: next });
      }}
      aria-label={label}
      aria-pressed={settings.sound}
      title={label}
      className={`grid h-11 w-11 place-items-center rounded-full border bg-cloud transition hover:border-lavender-deep hover:text-ink ${
        settings.sound ? "border-lavender/60 text-lavender-deep" : "border-border-soft text-ink/55"
      }`}
    >
      {settings.sound ? (
        <Volume2 className="h-4 w-4" aria-hidden="true" />
      ) : (
        <VolumeX className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}

function ThemeToggle() {
  const settings = useUserSettings();
  const systemDark = useSystemDark();
  const reduce = useShouldReduceMotion();
  const { transition } = useMotionTokens();
  const spin = useTempoTransition(transition.spin);
  const resolved = resolveThemeWithSystem(settings.theme, systemDark);
  const nextTheme = resolved === "dark" ? "light" : "dark";
  const label = nextTheme === "dark" ? "Switch to dark mode" : "Switch to light mode";

  return (
    <button
      type="button"
      onClick={() => {
        playUiSound("interaction.tap");
        localData.settings.set({ ...settings, theme: nextTheme });
      }}
      aria-label={label}
      title={label}
      className="grid h-11 w-11 place-items-center rounded-full border border-border-soft bg-cloud text-ink/70 transition hover:border-lavender-deep hover:text-ink"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={resolved}
          initial={
            reduce
              ? { opacity: 0 }
              : { opacity: 0, transform: "scale(0.5) rotate(-90deg)", filter: "blur(2px)" }
          }
          animate={{ opacity: 1, transform: "scale(1) rotate(0deg)", filter: "blur(0px)" }}
          exit={
            reduce
              ? { opacity: 0 }
              : { opacity: 0, transform: "scale(0.5) rotate(90deg)", filter: "blur(2px)" }
          }
          transition={spin}
          className="col-start-1 row-start-1 grid place-items-center"
        >
          {resolved === "dark" ? (
            <Sun className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4" aria-hidden="true" />
          )}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Install button (home screen)                                        */
/* ------------------------------------------------------------------ */

function InstallButton() {
  const { installed, canPrompt } = useInstallState();
  const [helpOpen, setHelpOpen] = useState(false);

  const onInstall = async () => {
    if (!canPrompt) {
      setHelpOpen(true);
      return;
    }
    const outcome = await promptInstall();
    if (outcome === "accepted") {
      toast({ title: "Installing CRUDD", description: "It will appear on your home screen shortly.", tone: "success" });
    } else if (outcome === "unavailable") {
      setHelpOpen(true);
    }
  };

  if (installed) {
    return (
      <span
        aria-label="CRUDD is installed"
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-3 text-xs text-success"
      >
        <Check className="h-4 w-4" aria-hidden="true" />
        <span className="hidden sm:inline">Installed</span>
      </span>
    );
  }

  const steps = isIosSafari()
    ? [
        "Tap the Share button in Safari's toolbar.",
        "Scroll down and choose “Add to Home Screen”, then tap “Add”.",
      ]
    : [
        "On Android (Chrome): open the ⋮ menu and choose “Add to Home screen” or “Install app”.",
        "On a computer: click the install icon in the address bar, or open the browser menu and choose “Install CRUDD”.",
        "On iPhone / iPad: tap Share, then “Add to Home Screen”.",
      ];

  return (
    <>
      <button
        type="button"
        onClick={() => void onInstall()}
        aria-label="Install CRUDD on your home screen"
        className="group inline-flex min-h-11 items-center gap-2 rounded-full border border-border-soft bg-cloud px-3 text-xs text-ink/75 transition hover:border-lavender-deep hover:text-ink"
      >
        <Download
          className="h-4 w-4 text-lavender-deep transition-transform duration-300 group-hover:-translate-y-0.5"
          aria-hidden="true"
        />
        <span className="hidden sm:inline">Install app</span>
      </button>
      <Dialog
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="Add CRUDD to your home screen"
        description="Install it like a real app: it opens full-screen and works offline after the first load."
        footer={<Button onClick={() => setHelpOpen(false)}>Got it</Button>}
      >
        <div className="space-y-3 text-sm text-ink/75">
          <ol className="space-y-2.5">
            {steps.map((step) => (
              <li key={step} className="flex gap-2.5 leading-5">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-lavender-deep" aria-hidden="true" />
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <p className="text-xs leading-5 text-ink/50">
            Your browser hasn&apos;t offered its own install prompt yet. It can take a little time on the page before the
            install option appears.
          </p>
        </div>
      </Dialog>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Shell                                                               */
/* ------------------------------------------------------------------ */

export function AppShell({ children }: { children: React.ReactNode }) {
  const { screen, navigate, online, auth, activeRun } = useApp();
  const [moreOpen, setMoreOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const navLocation = NAV_LOCATION[screen] ?? { desktop: null, shortcut: null, mobile: null };
  const isMobileMore = navLocation.mobile === "more";
  const isAdmin = auth?.profile.role === "admin";
  const isStaff = auth?.profile.role === "reviewer" || isAdmin;

  const onPlus = useCallback(
    (target: "create" | "import" | "picture") => () => navigate(target),
    [navigate],
  );

  const goTo = (next: Screen) => {
    if (screen === "study" && activeRun && next !== "study" && next !== "summary") {
      setConfirmLeave(true);
      return;
    }
    navigate(next);
  };

  if (screen === "night-before") {
    // The night-before sheet is a clean page meant to be screenshotted or
    // printed: no app chrome, no nav, the screen owns its own tiny toolbar.
    return <div className="min-h-dvh bg-[#EFEBF8] print:bg-white">{children}</div>;
  }

  if (isFocusScreen(screen)) {
    // Study and summary: calm, distraction-free chrome with a minimal top bar.
    return (
      <div className="flex min-h-dvh flex-col">
        <header className="flex h-16 items-center justify-between px-5 sm:px-9 lg:px-12">
          <button
            type="button"
            onClick={() => goTo("home")}
            className="group flex min-h-11 items-center gap-2.5"
            aria-label="Go to home"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-[12px_15px_12px_15px] transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105">
              <BrandLogo size={36} />
            </span>
            <span className="text-xl tracking-[-0.06em] text-ink">crudd</span>
          </button>
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 text-xs text-ink/55 sm:inline-flex">
              {online ? (
                <>
                  <Wifi className="h-3.5 w-3.5 text-success" aria-hidden="true" /> On device
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5 text-warning" aria-hidden="true" /> Offline
                </>
              )}
            </span>
            <ReloadButton />
            <UserMenu />
          </div>
        </header>
        <main className="flex-1 px-4 pb-[calc(2rem+var(--safe-bottom))] pt-2 sm:px-8 lg:px-12">
          <Effect
            key={screen}
            fade
            slide={{ direction: "up", offset: 8 }}
            transition={motionTransition.reveal}
          >
            {children}
          </Effect>
        </main>
        <ConfirmLeaveDialog
          open={confirmLeave}
          onCancel={() => setConfirmLeave(false)}
          onConfirm={() => {
            setConfirmLeave(false);
            navigate("setup");
          }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-transparent">
      <div className="mx-auto flex min-h-dvh max-w-[1440px]">
        {/* Desktop sidebar */}
        <aside className="shell-intro sticky top-0 hidden h-dvh w-[236px] shrink-0 flex-col border-r border-border-soft bg-cloud/80 backdrop-blur-sm lg:flex">
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-7 [scrollbar-color:var(--color-border-soft)_transparent] [scrollbar-width:thin]">
          <button
            type="button"
            onClick={() => goTo("home")}
            className="group flex min-h-11 items-center gap-3 self-start px-2 text-left"
            aria-label="Crudd home"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-[12px_15px_12px_15px] transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105">
              <BrandLogo size={36} />
            </span>
            <span>
              <span className="block text-xl leading-none tracking-[-0.06em] text-ink">crudd</span>
              <span className="mt-1 block text-[9px] uppercase tracking-[0.2em] text-ink/40">Imperviax Dept</span>
            </span>
          </button>

          <div className="mt-9 px-2">
            <Label>Menu</Label>
          </div>

          <nav className="intro-list mt-3 space-y-0.5" aria-label="Main navigation">
            {DESKTOP_NAV.map(({ id, label, icon: Icon }) => {
              const active = navLocation.desktop === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => goTo(id)}
                  aria-current={active ? "page" : undefined}
                  className={`group relative flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors ${
                    active ? "text-ink" : "text-ink/55 hover:bg-surface-muted hover:text-ink"
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="nav-active-pill"
                      className="absolute inset-0 rounded-xl bg-lilac-mist"
                      transition={motionSpring.selection}
                      aria-hidden="true"
                    />
                  ) : null}
                  {active ? (
                    <span
                      className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-full bg-lavender-deep"
                      aria-hidden="true"
                    />
                  ) : null}
                  <Icon
                    className="relative h-[17px] w-[17px] transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-110"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                  <span className="relative">{label}</span>
                </button>
              );
            })}
          </nav>

          <div className="order-5 mt-7 px-2">
            <Label>More</Label>
          </div>
          <div className="intro-list order-5 mt-3 space-y-0.5" role="navigation" aria-label="Shortcuts">
            {[
              { id: "import" as ShortcutId, label: "Notes to cards", icon: Upload, screen: "import" as Screen },
              { id: "leaderboard" as ShortcutId, label: "Leaderboard", icon: Trophy, screen: "leaderboard" as Screen },
              { id: "challenges" as ShortcutId, label: "Challenges", icon: Swords, screen: "challenges" as Screen },
              { id: "feedback" as ShortcutId, label: "Feedback", icon: FileText, screen: "feedback" as Screen },
              { id: "support" as ShortcutId, label: "Support the creator", icon: Heart, screen: "support" as Screen },
            ].map((item) => {
              const active = navLocation.shortcut === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => goTo(item.screen)}
                  aria-current={active ? "page" : undefined}
                  className={`group relative flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] transition-colors ${
                    active ? "text-ink" : "text-ink/50 hover:bg-surface-muted hover:text-ink"
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="nav-shortcut-active-pill"
                      className="absolute inset-0 rounded-xl bg-lilac-mist"
                      transition={motionSpring.selection}
                      aria-hidden="true"
                    />
                  ) : null}
                  {active ? (
                    <span
                      className="absolute left-0 top-1/2 h-4 w-1 -translate-y-1/2 rounded-full bg-lavender-deep"
                      aria-hidden="true"
                    />
                  ) : null}
                  <item.icon
                    className="relative h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-110"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                  <span className="relative">{item.label}</span>
                </button>
              );
            })}
          </div>

          {isAdmin ? (
            <div className="order-4">
              <div className="mt-7 flex items-center justify-between px-2">
                <Label>Admin console</Label>
                <span className="rounded-full bg-lime px-1.5 py-0.5 text-[9px] uppercase tracking-[0.1em] text-ink">Admin</span>
              </div>
              <div className="intro-list mt-3 space-y-0.5" role="navigation" aria-label="Admin console">
                {DESKTOP_ADMIN.map((item) => {
                  const active = navLocation.admin === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => goTo(item.id)}
                      aria-current={active ? "page" : undefined}
                      className={`group relative flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] transition-colors ${
                        active ? "text-ink" : "text-ink/50 hover:bg-surface-muted hover:text-ink"
                      }`}
                    >
                      {active ? (
                        <motion.span
                          layoutId="admin-active-pill"
                          className="absolute inset-0 rounded-xl bg-lilac-mist"
                          transition={motionSpring.selection}
                          aria-hidden="true"
                        />
                      ) : null}
                      {active ? (
                        <span
                          className="absolute left-0 top-1/2 h-4 w-1 -translate-y-1/2 rounded-full bg-lavender-deep"
                          aria-hidden="true"
                        />
                      ) : null}
                      <item.icon
                        className="relative h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-110"
                        strokeWidth={1.8}
                        aria-hidden="true"
                      />
                      <span className="relative">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : isStaff ? (
            <div className="order-4">
              <div className="mt-7 px-2">
                <Label>Moderation</Label>
              </div>
              <div className="intro-list mt-3 space-y-0.5" role="navigation" aria-label="Moderation">
                {DESKTOP_MODERATION.map((item) => {
                  const active = navLocation.admin === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => goTo(item.id)}
                      aria-current={active ? "page" : undefined}
                      className={`group relative flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] transition-colors ${
                        active ? "text-ink" : "text-ink/50 hover:bg-surface-muted hover:text-ink"
                      }`}
                    >
                      {active ? (
                        <motion.span
                          layoutId="admin-active-pill"
                          className="absolute inset-0 rounded-xl bg-lilac-mist"
                          transition={motionSpring.selection}
                          aria-hidden="true"
                        />
                      ) : null}
                      <item.icon
                        className="relative h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-110"
                        strokeWidth={1.8}
                        aria-hidden="true"
                      />
                      <span className="relative">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
          </div>

          <div className="shrink-0 space-y-2.5 border-t border-border-soft px-5 py-4">
            <div className="flex items-center gap-2.5 rounded-xl border border-border-soft bg-surface-muted/60 px-3 py-2.5 text-[11px] leading-4 text-ink/65">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  online ? "bg-success ring-4 ring-success/15" : "animate-crudd-pulse bg-warning ring-4 ring-warning/15"
                }`}
                aria-hidden="true"
              />
              {auth ? <span>Signed in · synced packs</span> : <span>Guest mode · saved on this device</span>}
            </div>
            {!auth ? (
              <button
                type="button"
                onClick={() => navigate("auth")}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border-soft bg-cloud px-3 text-xs text-ink/75 transition hover:border-lavender-deep hover:text-ink"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Sign in or create account
              </button>
            ) : null}
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="shell-fade flex h-[68px] items-center justify-between gap-3 px-4 sm:px-8 lg:px-12">
            <button
              type="button"
              onClick={() => goTo("home")}
              className="group flex min-h-11 items-center gap-2.5 lg:hidden"
              aria-label="Go to home"
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-[11px_14px_11px_14px] transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105">
                <BrandLogo size={32} />
              </span>
              <span className="text-xl tracking-[-0.06em] text-ink">crudd</span>
            </button>

            <span className="hidden text-[11px] uppercase tracking-[0.18em] text-ink/40 lg:block">
              Imperviax Department
            </span>

            <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
              <AnimatePresence initial={false}>
                {!online ? (
                  <motion.span
                    initial={{ opacity: 0, y: -6, scale: 0.94 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.96 }}
                    transition={motionTransition.fade}
                    className="inline-flex items-center gap-1.5 rounded-full bg-warning/15 px-3 py-1.5 text-[11px] text-warning-ink"
                  >
                    <WifiOff className="h-3.5 w-3.5" aria-hidden="true" /> Offline
                  </motion.span>
                ) : null}
              </AnimatePresence>
              <button
                type="button"
                onClick={() => navigate("packs")}
                aria-label="Search packs"
                className="grid h-11 w-11 place-items-center rounded-full border border-border-soft bg-cloud text-ink/70 transition hover:border-lavender-deep hover:text-ink lg:hidden"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>
              <ReloadButton />
              <SoundToggle />
              <ThemeToggle />
              <InstallButton />
              <UserMenu />
            </div>
          </header>

          <main
            className={`mx-auto max-w-[1120px] px-4 pt-4 sm:px-8 sm:pt-6 lg:px-12 lg:pt-8 ${
              isMobileMore
                ? "pb-[calc(10.5rem+var(--safe-bottom))]"
                : "pb-[calc(6.5rem+var(--safe-bottom))] lg:pb-16"
            }`}
          >
            <Effect
              key={screen}
              fade
              slide={{ direction: "up", offset: 8 }}
              transition={motionTransition.reveal}
            >
              {children}
            </Effect>
          </main>
        </div>
      </div>

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Mobile navigation"
        className="mobile-bottom-nav shell-rise fixed inset-x-0 bottom-0 z-20 border-t border-border-soft bg-cloud/95 backdrop-blur-sm lg:hidden"
      >
        <div className="flex h-[68px] items-center justify-around px-2">
          {MOBILE_NAV.slice(0, 2).map(({ id, label, icon: Icon }) => (
            <MobileNavItem
              key={id}
              label={label}
              icon={Icon}
              active={navLocation.mobile === id}
              onClick={() => goTo(id)}
            />
          ))}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            aria-label="More destinations"
            className={`relative flex min-h-[52px] min-w-[60px] flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] transition ${
              isMobileMore ? "text-ink" : "text-ink/50"
            }`}
          >
            {isMobileMore ? (
              <motion.span
                layoutId="mobile-nav-pill"
                className="absolute inset-x-1 inset-y-0.5 rounded-2xl bg-lilac-mist"
                transition={motionSpring.selection}
                aria-hidden="true"
              />
            ) : null}
            <span
              className={`relative z-10 grid h-7 w-11 place-items-center rounded-full transition ${
                isMobileMore ? "text-lavender-deep" : ""
              }`}
            >
              <Menu className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span className="relative z-10 whitespace-nowrap leading-none">More</span>
          </button>
          {MOBILE_NAV.slice(2).map(({ id, label, icon: Icon }) => (
            <MobileNavItem
              key={id}
              label={label}
              icon={Icon}
              active={navLocation.mobile === id}
              onClick={() => goTo(id)}
            />
          ))}
        </div>
      </nav>

      {!isFocusScreen(screen) ? (
        <GooeyPlus
          actions={[
            { label: "New pack", hint: "Type cards by hand", icon: Plus, onSelect: onPlus("create") },
            { label: "Turn notes into cards", hint: "Use ChatGPT or Gemini, then paste", icon: Upload, onSelect: onPlus("import") },
            { label: "Picture card", hint: "Add an image with answer boxes", icon: ImagePlus, onSelect: onPlus("picture") },
          ]}
        />
      ) : null}

      <MobileMoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} />

      <ConfirmLeaveDialog
        open={confirmLeave}
        onCancel={() => setConfirmLeave(false)}
        onConfirm={() => {
          setConfirmLeave(false);
          navigate("setup");
        }}
      />
    </div>
  );
}

function MobileNavItem({
  label,
  icon: Icon,
  active,
  onClick,
}: {
  label: string;
  icon: typeof Home;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`relative flex min-h-[52px] min-w-[60px] flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] transition ${
        active ? "text-ink" : "text-ink/50"
      }`}
    >
      {active ? (
        <motion.span
          layoutId="mobile-nav-pill"
          className="absolute inset-x-1 inset-y-0.5 rounded-2xl bg-lilac-mist"
          transition={motionSpring.selection}
          aria-hidden="true"
        />
      ) : null}
      <motion.span
        animate={{ scale: active ? 1.04 : 1, y: active ? -1 : 0 }}
        transition={motionSpring.selection}
        className={`relative z-10 grid h-7 w-11 place-items-center rounded-full transition-colors duration-200 ${
          active ? "text-lavender-deep" : ""
        }`}
      >
        <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
      </motion.span>
      <span className="relative z-10 whitespace-nowrap leading-none">{label}</span>
    </button>
  );
}

function ConfirmLeaveDialog({
  open,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title="Stop studying?"
      description="The cards you already answered are saved. Cards you have not reached yet will not be counted. You can start again any time."
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            Keep going
          </Button>
          <Button variant="destructive" onClick={onConfirm}>
            Stop studying
          </Button>
        </>
      }
    />
  );
}
