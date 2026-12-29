"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useState } from "react";
import {
  Bell,
  Check,
  Download,
  FileText,
  Heart,
  KeyRound,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  Rocket,
  Settings2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  UserRound,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ApiClientError, authApi } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { localData, useUserSettings } from "@/lib/local-store";
import { prefersReducedMotion, resolveThemeWithSystem, useSystemDark } from "@/lib/settings";
import { Button, Dialog, Label, Notice, Segmented, Surface, Toggle, toast } from "@/components/ui/primitives";
import { promptInstall, useInstallState } from "@/lib/install";

export function SettingsScreen() {
  const { auth, navigate, signOut, refreshAuth, online } = useApp();
  const settings = useUserSettings();
  const [name, setName] = useState(auth?.profile.name ?? "");
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const { installed, canPrompt } = useInstallState();
  const systemDark = useSystemDark();
  const resolvedTheme = resolveThemeWithSystem(settings.theme, systemDark);
  const [clearOpen, setClearOpen] = useState(false);

  const saveName = async () => {
    if (!auth) return;
    if (name.trim().length < 2) {
      setNameError("Name must be at least 2 characters.");
      return;
    }
    setNameSaving(true);
    setNameError(null);
    try {
      await authApi.updateName(name.trim());
      await refreshAuth();
      setNameSaving(false);
      toast({ title: "Name updated", tone: "success" });
    } catch (err) {
      setNameSaving(false);
      setNameError(err instanceof ApiClientError ? err.message : "Could not update your name.");
    }
  };

  const handleInstall = async () => {
    if (!canPrompt) return;
    const outcome = await promptInstall();
    if (outcome === "accepted") {
      toast({ title: "Installing CRUDD", description: "It will appear on your home screen shortly.", tone: "success" });
    }
  };

  const handleClear = () => {
    localData.packs.set([]);
    localData.attempts.set([]);
    localData.runs.set([]);
    localData.review.set({});
    localData.exams.set([]);
    setClearOpen(false);
    toast({ title: "Local data cleared", description: "Packs, history and review state on this device are gone.", tone: "default" });
  };

  return (
    <div className="mx-auto max-w-3xl">
      <Label>The controls behind your study desk</Label>
      <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Settings</h1>
      <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
        Only the things that actually change how the app works. Nothing decorative in here.
      </p>

      {/* ---------------------------- Account ---------------------------- */}
      <section data-aos="fade-up" className="mt-10">
        <div className="flex items-center gap-2">
          <UserRound className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
          <Label>Account</Label>
        </div>
        <Surface className="mt-4 p-5 sm:p-6">
          {auth ? (
            <div className="grid gap-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm text-ink">{auth.profile.name}</p>
                  <p className="text-xs text-ink/50">{auth.user.email}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-lilac-mist px-3 py-1 text-[11px] uppercase tracking-[0.12em] text-ink/70">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  {auth.profile.role}
                </span>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label htmlFor="settings-name" className="mb-2 block text-xs text-ink/75">
                    Display name
                  </label>
                  <input
                    id="settings-name"
                    type="text"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (nameError) setNameError(null);
                    }}
                    maxLength={80}
                    autoComplete="name"
                    aria-invalid={Boolean(nameError)}
                    className={`min-h-12 w-full rounded-xl border bg-cloud px-4 text-sm text-ink outline-none transition focus:ring-4 focus:ring-lilac-mist ${
                      nameError ? "border-error/60" : "border-border-soft focus:border-lavender-deep"
                    }`}
                  />
                  {nameError ? (
                    <p role="alert" className="mt-1.5 text-xs text-error">
                      {nameError}
                    </p>
                  ) : null}
                </div>
                <Button variant="secondary" onClick={() => void saveName()} loading={nameSaving} disabled={name.trim() === auth.profile.name || name.trim().length < 2}>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Save name
                </Button>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-border-soft pt-4">
                <Button variant="secondary" onClick={() => navigate("change-password")} iconLeft={<KeyRound className="h-4 w-4" />}>
                  Change password
                </Button>
                <Button variant="ghost" onClick={() => void signOut()} iconLeft={<LogOut className="h-4 w-4" />}>
                  Sign out
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="max-w-md">
                <p className="text-sm text-ink">You&apos;re in guest mode.</p>
                <p className="mt-1 text-xs leading-5 text-ink/55">
                  Packs, history and review state live on this device only. Sign in to sync them and unlock progress, the
                  library and challenges.
                </p>
              </div>
              <Button onClick={() => navigate("auth", { authMode: "login" })} iconLeft={<LogIn className="h-4 w-4" />}>
                Sign in or create account
              </Button>
            </div>
          )}
        </Surface>
      </section>

      {/* --------------------------- Sound & motion --------------------------- */}
      <section data-aos="fade-up" className="mt-10">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
          <Label>Study feel</Label>
        </div>
        <Surface className="mt-4 grid gap-6 p-5 sm:p-6">
          <Toggle
            checked={settings.sound}
            onChange={(next) => localData.settings.set({ ...settings, sound: next })}
            label="Interface sounds"
            description="Subtle taps, navigation cues, answer feedback and a completion note across the app. Switch off any time — here or from the header."
          />
          {settings.sound ? (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                sound="notification.success"
                iconLeft={<Volume2 className="h-3.5 w-3.5" />}
              >
                Test success
              </Button>
              <Button
                size="sm"
                variant="secondary"
                sound="notification.warning"
                iconLeft={<VolumeX className="h-3.5 w-3.5" />}
              >
                Test warning
              </Button>
              <Button size="sm" variant="secondary" sound="hero.complete">
                Test completion
              </Button>
            </div>
          ) : null}

          <div className="border-t border-border-soft pt-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm text-ink">Motion</p>
                <p className="mt-1 text-xs leading-5 text-ink/55">
                  Animations are always tasteful; choose how much movement your device shows. The system setting is honoured first.
                </p>
              </div>
              <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-ink/35" aria-hidden="true" />
            </div>
            <Segmented
              className="mt-4"
              label="Motion preference"
              value={settings.motion}
              onChange={(next) => localData.settings.set({ ...settings, motion: next })}
              options={[
                { value: "system", label: "Follow device" },
                { value: "full", label: "Full motion" },
                { value: "reduced", label: "Reduced" },
              ]}
            />
            <p className="mt-2 text-[11px] text-ink/45">
              Right now motion is {prefersReducedMotion(settings.motion) ? "reduced, transforms are replaced with simple fades" : "active"}.
            </p>
          </div>

          <div className="border-t border-border-soft pt-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm text-ink">Appearance</p>
                <p className="mt-1 text-xs leading-5 text-ink/55">
                  Switch between the bright study desk and a dark room. Follow device tracks your system theme.
                </p>
              </div>
              {resolvedTheme === "dark" ? (
                <Moon className="mt-0.5 h-4 w-4 shrink-0 text-ink/35" aria-hidden="true" />
              ) : (
                <Sun className="mt-0.5 h-4 w-4 shrink-0 text-ink/35" aria-hidden="true" />
              )}
            </div>
            <Segmented
              className="mt-4"
              label="Theme preference"
              value={settings.theme}
              onChange={(next) => localData.settings.set({ ...settings, theme: next })}
              options={[
                { value: "system", label: "Follow device" },
                { value: "light", label: "Light" },
                { value: "dark", label: "Dark" },
              ]}
            />
            <p className="mt-2 text-[11px] text-ink/45">Right now the app is {resolvedTheme === "dark" ? "dark" : "light"}.</p>
          </div>
        </Surface>
      </section>

      {/* ------------------------------- Install ------------------------------- */}
      <section data-aos="fade-up" className="mt-10">
        <div className="flex items-center gap-2">
          <Smartphone className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
          <Label>Install</Label>
        </div>
        <Surface className="mt-4 flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
          <div className="max-w-md">
            <p className="text-sm text-ink">Keep CRUDD on your home screen.</p>
            <p className="mt-1 text-xs leading-5 text-ink/55">
              {installed
                ? "You're already running the installed app. Nice."
                : canPrompt
                  ? "Install it like a real app: it opens full-screen and works offline after the first load."
                  : "If your browser hasn't offered an install button yet, open the browser menu and choose “Add to Home screen” or “Install app”."}
            </p>
          </div>
          {canPrompt && !installed ? (
            <Button onClick={() => void handleInstall()} iconLeft={<Download className="h-4 w-4" />}>
              Install app
            </Button>
          ) : installed ? (
            <span className="inline-flex animate-crudd-pop-in items-center gap-1.5 rounded-full bg-success/12 px-3 py-1.5 text-xs text-success">
              <Rocket className="h-3.5 w-3.5" aria-hidden="true" /> Installed
            </span>
          ) : null}
        </Surface>
      </section>

      {/* ------------------------------- More ------------------------------- */}
      <section data-aos="fade-up" className="mt-10">
        <div className="flex items-center gap-2">
          <Settings2 className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
          <Label>More</Label>
        </div>
        <div className="intro-list mt-4 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              playUiSound("interaction.tap");
              navigate("support");
            }}
            className="group flex min-h-[76px] items-center justify-between gap-3 rounded-[22px] border border-border-soft bg-cloud px-5 py-4 text-left transition-all duration-300 hover:-translate-y-0.5 hover:border-lavender-deep hover:shadow-[0_18px_36px_-24px_rgba(25,23,31,0.4)]"
          >
            <span>
              <span className="flex items-center gap-2 text-sm text-ink">
                <Heart
                  className="h-4 w-4 text-lavender-deep transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110"
                  aria-hidden="true"
                />
                Support the creator
              </span>
              <span className="mt-1 block text-xs text-ink/55">Follow Ademola on X. Optional, nothing gets locked.</span>
            </span>
            <Bell className="h-4 w-4 text-ink/25 transition-transform duration-300 group-hover:translate-x-0.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              playUiSound("interaction.tap");
              navigate("feedback");
            }}
            className="group flex min-h-[76px] items-center justify-between gap-3 rounded-[22px] border border-border-soft bg-cloud px-5 py-4 text-left transition-all duration-300 hover:-translate-y-0.5 hover:border-lavender-deep hover:shadow-[0_18px_36px_-24px_rgba(25,23,31,0.4)]"
          >
            <span>
              <span className="flex items-center gap-2 text-sm text-ink">
                <FileText
                  className="h-4 w-4 text-lavender-deep transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110"
                  aria-hidden="true"
                />
                Send feedback
              </span>
              <span className="mt-1 block text-xs text-ink/55">Tell us what to fix or what you love.</span>
            </span>
            <Bell className="h-4 w-4 text-ink/25 transition-transform duration-300 group-hover:translate-x-0.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              playUiSound("interaction.tap");
              setClearOpen(true);
            }}
            className="group flex min-h-[76px] items-center justify-between gap-3 rounded-[22px] border border-border-soft bg-cloud px-5 py-4 text-left transition-all duration-300 hover:-translate-y-0.5 hover:border-error/50 hover:shadow-[0_18px_36px_-24px_rgba(25,23,31,0.4)]"
          >
            <span>
              <span className="flex items-center gap-2 text-sm text-ink">
                <Trash2
                  className="h-4 w-4 text-error/70 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110"
                  aria-hidden="true"
                />
                Clear data on this device
              </span>
              <span className="mt-1 block text-xs text-ink/55">Removes local packs, history, review state and exams.</span>
            </span>
          </button>
        </div>
      </section>

      <section data-aos="fade-up" className="mt-10 rounded-[22px] border border-border-soft bg-surface-muted/50 px-5 py-4 text-[11px] leading-5 text-ink/50">
        <p className="uppercase tracking-[0.16em] text-ink/40">About</p>
        <p className="mt-2">
          CRUDD is an active-recall flashcard app for Imperviax Department students. Data status:{" "}
          {online ? "online" : "offline"}. {auth ? "Signed in: packs, runs and review state sync to the department server." : "Guest mode: everything stays in this browser."}
        </p>
        <p className="mt-1">Fonts: Manosque &amp; Chillax, self-hosted. No external requests.</p>
      </section>

      <Dialog
        open={clearOpen}
        onClose={() => setClearOpen(false)}
        title="Clear everything on this device?"
        description="This permanently removes the packs, study history, review state and exam plans stored in this browser. If you're signed in, data already synced to your account is not deleted, it comes back when you next load your packs."
        footer={
          <>
            <Button variant="ghost" onClick={() => setClearOpen(false)}>
              Keep my data
            </Button>
            <Button variant="destructive" onClick={handleClear}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Clear local data
            </Button>
          </>
        }
      >
        <Notice tone="warning">Export any guest packs you want to keep first (Packs → export).</Notice>
      </Dialog>
    </div>
  );
}

export { KeyRound, Settings2 };
