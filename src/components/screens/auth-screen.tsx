"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, Eye, EyeOff, Info, KeyRound, KeySquare, Mail } from "lucide-react";
import { LIMITS } from "@/backend/core/types";
import { isValidAccessCodeFormat } from "@/backend/core/access-code";
import { ApiClientError, authApi } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { BackLink, Button, Field, Label, Notice, Segmented, Surface } from "@/components/ui/primitives";
import { MOTION_EASE } from "@/lib/motion";

function friendlyError(err: unknown): string {
  if (err instanceof ApiClientError) {
    if (err.isNetwork) return err.message;
    if (err.code === "SERVICE_UNAVAILABLE") {
      return "Accounts aren't connected on this server yet. Guest mode keeps working on this device until the admin adds the Supabase keys.";
    }
    return err.message;
  }
  return "Something went wrong. Please try again.";
}

type AuthMode = "signup" | "login" | "code";

interface FieldErrors {
  name?: string;
  email?: string;
  password?: string;
  accessCode?: string;
  codeName?: string;
}

const COPY: Record<AuthMode, { heading: string; body: string; cta: string }> = {
  signup: {
    heading: "Join the desk.",
    body: "Create an account with your email and password to sync packs, track progress, and share with classmates. An access code is optional.",
    cta: "Create account",
  },
  login: {
    heading: "Welcome back.",
    body: "Sign in with your email and password to pick up where you left off.",
    cta: "Sign in",
  },
  code: {
    heading: "Come in with a code.",
    body: "Enter the access code from your department admin. New codes create your account after your name; used codes sign you straight back in without a password.",
    cta: "Sign in with code",
  },
};

export function AuthScreen() {
  const { navigate, goBack, params, refreshAuth } = useApp();
  const [mode, setMode] = useState<AuthMode>(params.authMode ?? "signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [codeName, setCodeName] = useState("");
  const [needsCodeName, setNeedsCodeName] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotStatus, setForgotStatus] = useState<string | null>(null);
  const [forgotPending, setForgotPending] = useState(false);

  // Return the user to the locked feature they tried to use (BUILD_DIRECTIVE §3).
  const finishAuth = () => {
    const next = params.afterSignIn;
    if (next) {
      navigate(next.screen, { libraryId: next.libraryId, resumeIntent: next.intent });
      return;
    }
    goBack();
  };

  const validate = (): boolean => {
    const next: FieldErrors = {};
    const codeOk = Boolean(accessCode.trim()) && isValidAccessCodeFormat(accessCode.trim());
    if (mode === "signup") {
      if (name.trim().length < 2) next.name = "Tell us your name (at least 2 characters).";
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = "Enter a valid email address.";
      if (password.length < LIMITS.passwordMin) next.password = `Password must be at least ${LIMITS.passwordMin} characters.`;
      if (accessCode.trim() && !codeOk) next.accessCode = "Enter the access code exactly as you received it.";
    }
    if (mode === "login") {
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = "Enter a valid email address.";
      if (password.length === 0) next.password = "Enter your password.";
    }
    if (mode === "code") {
      if (!codeOk) next.accessCode = "Enter the access code exactly as you received it.";
      if (needsCodeName && codeName.trim().length < 2) next.codeName = "Tell us your name (at least 2 characters).";
    }
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!validate()) return;
    const keepStatus = mode === "code" && needsCodeName;
    if (!keepStatus) setStatus(null);
    setPending(true);
    try {
      if (mode === "signup") {
        const result = await authApi.signup(name.trim(), email.trim().toLowerCase(), password, accessCode.trim() || undefined);
        if (result.needsEmailConfirmation || !result.session) {
          setStatus(
            "Check your email to confirm your account, then log in. (If you didn't get a message, ask your admin to confirm the account.)",
          );
          setMode("login");
          setPending(false);
          return;
        }
        await refreshAuth();
        // Offer the one-time guest import (BUILD_DIRECTIVE §3): ask on the next screen.
        setPending(false);
        finishAuth();
        return;
      }
      if (mode === "code") {
        const result = await authApi.accessCode(accessCode.trim(), needsCodeName ? codeName.trim() : undefined);
        if (result.state === "name_required") {
          setNeedsCodeName(true);
          setStatus("First time with this code? Tell us your name to create your account.");
          setPending(false);
          return;
        }
        if (!result.session) {
          throw new Error("Could not sign in with that code.");
        }
        // authApi.accessCode stores the session locally.
        await refreshAuth();
        setPending(false);
        if (result.must_change_password) navigate("change-password");
        else finishAuth();
        return;
      }
      const result = await authApi.login(email.trim().toLowerCase(), password);
      await refreshAuth();
      setPending(false);
      if (result.must_change_password) {
        navigate("change-password");
      } else {
        finishAuth();
      }
    } catch (err) {
      setPending(false);
      setError(friendlyError(err));
    }
  };

  const handleForgot = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(forgotEmail.trim())) {
      setForgotStatus("Enter the email you signed up with.");
      return;
    }
    setForgotPending(true);
    try {
      const result = await authApi.forgotPassword(forgotEmail.trim().toLowerCase());
      setForgotStatus(result.message);
    } catch (err) {
      setForgotStatus(friendlyError(err));
    } finally {
      setForgotPending(false);
    }
  };

  const copy = COPY[mode];
  const lockedIntent = params.afterSignIn?.intent;

  return (
    <div className="mx-auto max-w-5xl">
      <BackLink onClick={() => navigate("home")}>Back to home</BackLink>

      <div className="grid gap-8 lg:grid-cols-[1fr_420px] lg:items-start">
        <div className="lg:sticky lg:top-24">
          <Label>Account</Label>
          <AnimatePresence mode="wait" initial={false}>
            <motion.h1
              key={mode}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.3, ease: MOTION_EASE.standard }}
              className="mt-4 font-display text-5xl leading-[0.92] tracking-[-0.04em] text-ink sm:text-6xl"
            >
              {copy.heading}
            </motion.h1>
          </AnimatePresence>
          <p className="mt-4 max-w-md text-sm leading-6 text-ink/60">{copy.body}</p>
          {lockedIntent ? (
            <Notice tone="info" className="mt-4 max-w-md">
              {lockedIntent === "study"
                ? "Sign in to study this library pack — we’ll take you straight back to it."
                : lockedIntent === "copy"
                  ? "Sign in to copy this pack into your own — we’ll take you straight back to it."
                  : "Sign in to report a card — we’ll take you straight back to the pack."}
            </Notice>
          ) : null}

          <ul className="mt-8 space-y-3.5 text-sm text-ink/70">
            {[
              "Sync your packs across devices and keep studying offline.",
              "Streaks, spaced review, mistakes and weak topics, worked out for you.",
              "Submit packs to the department library and challenge classmates.",
            ].map((line, index) => (
              <motion.li
                key={line}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.12 + index * 0.07, duration: 0.36, ease: MOTION_EASE.standard }}
                className="flex items-start gap-3"
              >
                <motion.span
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ delay: 0.22 + index * 0.07, duration: 0.34, ease: MOTION_EASE.spring }}
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-lavender-deep"
                  aria-hidden="true"
                />
                {line}
              </motion.li>
            ))}
          </ul>
        </div>

        <Surface className="p-6 sm:p-8">
          <Segmented
            label="Account mode"
            value={mode}
            onChange={(next) => {
              setMode(next);
              setError(null);
              setStatus(null);
              setFieldErrors({});
              setNeedsCodeName(false);
            }}
            options={[
              { value: "signup", label: "Sign up" },
              { value: "login", label: "Log in" },
              { value: "code", label: "Code" },
            ]}
          />

          <form onSubmit={handleSubmit} noValidate className="mt-6 grid gap-4">
            <AnimatePresence initial={false}>
              {mode === "signup" ? (
                <motion.div
                  key="name"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.24, ease: MOTION_EASE.standard }}
                  className="overflow-hidden"
                >
                  <Field
                    label="Full name"
                    required
                    value={name}
                    onChange={(v) => {
                      setName(v);
                      if (fieldErrors.name) setFieldErrors((f) => ({ ...f, name: undefined }));
                    }}
                    autoComplete="name"
                    placeholder="e.g. Amina Bello"
                    error={fieldErrors.name}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>

            {mode !== "code" ? (
              <>
                <Field
                  label="Email"
                  type="email"
                  inputMode="email"
                  required
                  value={email}
                  onChange={(v) => {
                    setEmail(v);
                    if (fieldErrors.email) setFieldErrors((f) => ({ ...f, email: undefined }));
                  }}
                  autoComplete="email"
                  placeholder="you@school.edu"
                  error={fieldErrors.email}
                  leadingIcon={<Mail className="h-4 w-4" />}
                />

                <Field
                  label="Password"
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(v) => {
                    setPassword(v);
                    if (fieldErrors.password) setFieldErrors((f) => ({ ...f, password: undefined }));
                  }}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  placeholder={`${LIMITS.passwordMin} characters minimum`}
                  error={fieldErrors.password}
                  leadingIcon={<KeyRound className="h-4 w-4" />}
                  trailing={
                    <button
                      type="button"
                      onClick={() => {
                        playUiSound("interaction.toggle");
                        setShowPassword((v) => !v);
                      }}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="grid h-9 w-9 place-items-center rounded-full text-ink/45 transition hover:bg-surface-muted hover:text-ink"
                    >
                      <motion.span
                        key={showPassword ? "hide" : "show"}
                        initial={{ rotate: -22, scale: 0.8, opacity: 0 }}
                        animate={{ rotate: 0, scale: 1, opacity: 1 }}
                        transition={{ duration: 0.24, ease: MOTION_EASE.spring }}
                        className="inline-flex"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                      </motion.span>
                    </button>
                  }
                />
              </>
            ) : null}

            {mode === "signup" ? (
              <ul className="space-y-1 text-[11px] text-ink/50">
                <li className={password.length >= LIMITS.passwordMin ? "text-success" : ""}>
                  {password.length >= LIMITS.passwordMin ? "✓" : "·"} At least {LIMITS.passwordMin} characters
                </li>
              </ul>
            ) : null}

            {mode === "signup" || mode === "code" ? (
              <Field
                label={mode === "code" ? "Access code" : "Access code (optional)"}
                required={mode === "code"}
                value={accessCode}
                onChange={(v) => {
                  setAccessCode(v);
                  if (fieldErrors.accessCode) setFieldErrors((f) => ({ ...f, accessCode: undefined }));
                }}
                autoComplete="off"
                placeholder="K7MQ-P9XD"
                helper={
                  mode === "signup"
                    ? "Optional. Add one if your department admin gave you a code."
                    : needsCodeName
                      ? undefined
                      : "A new code creates your account. A used code signs you back in."
                }
                leadingIcon={<KeySquare className="h-4 w-4" />}
                error={fieldErrors.accessCode}
              />
            ) : null}

            {mode === "code" && needsCodeName ? (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, ease: MOTION_EASE.standard }}
              >
                <Field
                  label="Your name"
                  required
                  value={codeName}
                  onChange={(v) => {
                    setCodeName(v);
                    if (fieldErrors.codeName) setFieldErrors((f) => ({ ...f, codeName: undefined }));
                  }}
                  autoComplete="name"
                  placeholder="e.g. Amina Bello"
                  helper="This becomes the name on your account."
                  error={fieldErrors.codeName}
                />
              </motion.div>
            ) : null}

            {error ? (
              <div className="animate-crudd-shake">
                <Notice tone="error">{error}</Notice>
              </div>
            ) : null}
            {status && !(mode === "code" && needsCodeName) ? <Notice tone="info">{status}</Notice> : null}

            <Button type="submit" size="lg" loading={pending} fullWidth>
              {mode === "code" && needsCodeName ? "Create account" : copy.cta}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>

          <div className="mt-5 flex items-center justify-between gap-3 text-xs">
            {mode !== "code" ? (
              <button
                type="button"
                onClick={() => {
                  playUiSound(forgotOpen ? "overlay.collapse" : "overlay.expand");
                  setForgotOpen((v) => !v);
                  setForgotStatus(null);
                  setForgotEmail(email);
                }}
                aria-expanded={forgotOpen}
                className="min-h-10 text-ink/55 underline decoration-ink/20 underline-offset-4 transition hover:text-ink hover:decoration-ink"
              >
                Forgotten your password?
              </button>
            ) : (
              <span className="text-ink/50">No code? Ask your department admin for one.</span>
            )}
            <span className="inline-flex items-center gap-1.5 text-ink/40">
              <Info className="h-3.5 w-3.5" aria-hidden="true" />
              Email confirmation is off in this department
            </span>
          </div>

          <AnimatePresence initial={false}>
            {mode !== "code" && forgotOpen ? (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.26, ease: MOTION_EASE.standard }}
                className="overflow-hidden"
              >
                <div className="mt-4 rounded-2xl border border-border-soft bg-surface-muted/60 p-4">
                  <p className="text-xs leading-5 text-ink/65">
                    There is no self-service reset. Enter your email and a department admin will issue you a one-time
                    temporary password. You will be asked to choose a new one the next time you log in.
                  </p>
                  <form onSubmit={handleForgot} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                    <div className="min-w-0 flex-1">
                      <Field
                        label="Account email"
                        type="email"
                        inputMode="email"
                        value={forgotEmail}
                        onChange={setForgotEmail}
                        placeholder="you@school.edu"
                      />
                    </div>
                    <Button type="submit" variant="secondary" loading={forgotPending}>
                      Get instructions
                    </Button>
                  </form>
                  {forgotStatus ? (
                    <Notice tone="info" className="mt-3">
                      {forgotStatus}
                    </Notice>
                  ) : null}
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>

          {mode === "signup" ? (
            <p className="mt-5 text-[11px] leading-5 text-ink/45">
              By creating an account you agree to keep shared material accurate and to never upload images that could
              identify a patient.
            </p>
          ) : null}
        </Surface>
      </div>
    </div>
  );
}
