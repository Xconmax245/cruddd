"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Eye, EyeOff, Info, KeyRound, Mail } from "lucide-react";
import { LIMITS } from "@/backend/core/types";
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

export function AuthScreen() {
  const { navigate, goBack, params, refreshAuth } = useApp();
  const [mode, setMode] = useState<"signup" | "login">(params.authMode ?? "signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; email?: string; password?: string }>({});
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotStatus, setForgotStatus] = useState<string | null>(null);
  const [forgotPending, setForgotPending] = useState(false);

  const validate = () => {
    const next: { name?: string; email?: string; password?: string } = {};
    if (mode === "signup" && name.trim().length < 2) next.name = "Tell us your name (at least 2 characters).";
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = "Enter a valid email address.";
    if (password.length < LIMITS.passwordMin) next.password = `Password must be at least ${LIMITS.passwordMin} characters.`;
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setStatus(null);
    if (!validate()) return;
    setPending(true);
    try {
      if (mode === "signup") {
        const result = await authApi.signup(name.trim(), email.trim().toLowerCase(), password);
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
        goBack();
        return;
      }
      const result = await authApi.login(email.trim().toLowerCase(), password);
      await refreshAuth();
      setPending(false);
      if (result.must_change_password) {
        navigate("change-password");
      } else {
        goBack();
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

  const copy = {
    signup: {
      heading: "Join the desk.",
      body: "Create an account to sync packs, track progress, and share with classmates. Your guest packs stay on this device until you choose to import them.",
      cta: "Create account",
    },
    login: {
      heading: "Welcome back.",
      body: "Sign in with your email and password to pick up where you left off.",
      cta: "Sign in",
    },
  }[mode];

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
            }}
            options={[
              { value: "signup", label: "Sign up" },
              { value: "login", label: "Log in" },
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
                  onClick={() => setShowPassword((v) => !v)}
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

            {mode === "signup" ? (
              <ul className="space-y-1 text-[11px] text-ink/50">
                <li className={password.length >= LIMITS.passwordMin ? "text-success" : ""}>
                  {password.length >= LIMITS.passwordMin ? "✓" : "·"} At least {LIMITS.passwordMin} characters
                </li>
              </ul>
            ) : null}

            {error ? (
              <div className="animate-crudd-shake">
                <Notice tone="error">{error}</Notice>
              </div>
            ) : null}
            {status ? <Notice tone="info">{status}</Notice> : null}

            <Button type="submit" size="lg" loading={pending} fullWidth>
              {copy.cta}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>

          <div className="mt-5 flex items-center justify-between gap-3 text-xs">
            <button
              type="button"
              onClick={() => {
                setForgotOpen((v) => !v);
                setForgotStatus(null);
                setForgotEmail(email);
              }}
              aria-expanded={forgotOpen}
              className="min-h-10 text-ink/55 underline decoration-ink/20 underline-offset-4 transition hover:text-ink hover:decoration-ink"
            >
              Forgotten your password?
            </button>
            <span className="inline-flex items-center gap-1.5 text-ink/40">
              <Info className="h-3.5 w-3.5" aria-hidden="true" />
              Email confirmation is off in this department
            </span>
          </div>

          <AnimatePresence initial={false}>
            {forgotOpen ? (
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
