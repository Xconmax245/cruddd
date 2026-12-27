"use client";

import { useState } from "react";
import { ArrowRight, KeyRound, ShieldCheck } from "lucide-react";
import { LIMITS } from "@/backend/core/types";
import { ApiClientError, authApi } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { Button, Field, Label, Notice, Surface } from "@/components/ui/primitives";

export function ChangePasswordScreen() {
  const { auth, refreshAuth, navigate, signOut } = useApp();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ current?: string; next?: string; confirm?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const forced = auth?.profile.must_change_password === true;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    if (!current) nextErrors.current = "Enter your current (or temporary) password.";
    if (next.length < LIMITS.passwordMin) nextErrors.next = `New password must be at least ${LIMITS.passwordMin} characters.`;
    if (next === current) nextErrors.next = "Choose a password that is different from your current one.";
    if (confirm !== next) nextErrors.confirm = "The two new passwords don't match.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setPending(true);
    setError(null);
    try {
      await authApi.changePassword(current, next);
      await refreshAuth();
      setPending(false);
      navigate("home");
    } catch (err) {
      setPending(false);
      setError(
        err instanceof ApiClientError
          ? err.isNetwork
            ? err.message
            : err.message
          : "Could not change your password. Please try again.",
      );
    }
  };

  if (!auth) {
    return (
      <div className="mx-auto max-w-md">
        <Label>Account</Label>
        <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink">Sign in first.</h1>
        <p className="mt-4 text-sm leading-6 text-ink/60">
          Changing a password needs a signed-in account. Log in, and we will bring you straight back here if the password needs
          updating.
        </p>
        <div className="mt-6">
          <Button onClick={() => navigate("auth", { authMode: "login" })}>
            Go to sign in
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg">
      <Label>Account security</Label>
      <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">
        {forced ? "Pick a new password." : "Change your password."}
      </h1>
      <p className="mt-4 text-sm leading-6 text-ink/60">
        {forced
          ? "You were issued a one-time temporary password. Choose your own password now to unlock the rest of the app."
          : "Enter your current password, then choose a new one. You stay signed in on this device."}
      </p>

      {forced ? (
        <Notice tone="info" className="mt-6">
          <span className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-lavender-deep" aria-hidden="true" />
            Until you change it, only this screen and signing out are available on your account.
          </span>
        </Notice>
      ) : null}

      <Surface className="mt-6 p-6 sm:p-8">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <Field
            label={forced ? "Temporary password" : "Current password"}
            type="password"
            required
            value={current}
            onChange={(v) => {
              setCurrent(v);
              if (errors.current) setErrors((e) => ({ ...e, current: undefined }));
            }}
            autoComplete="current-password"
            error={errors.current}
            leadingIcon={<KeyRound className="h-4 w-4" />}
          />
          <Field
            label="New password"
            type="password"
            required
            value={next}
            onChange={(v) => {
              setNext(v);
              if (errors.next) setErrors((e) => ({ ...e, next: undefined }));
            }}
            autoComplete="new-password"
            placeholder={`At least ${LIMITS.passwordMin} characters`}
            error={errors.next}
            helper={!errors.next && next.length > 0 && next.length < LIMITS.passwordMin ? `${LIMITS.passwordMin - next.length} more to go.` : undefined}
          />
          <Field
            label="Confirm new password"
            type="password"
            required
            value={confirm}
            onChange={(v) => {
              setConfirm(v);
              if (errors.confirm) setErrors((e) => ({ ...e, confirm: undefined }));
            }}
            autoComplete="new-password"
            error={errors.confirm}
          />
          {error ? (
            <div className="animate-crudd-shake">
              <Notice tone="error">{error}</Notice>
            </div>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            {!forced ? (
              <Button variant="ghost" type="button" onClick={() => navigate("settings")}>
                Cancel
              </Button>
            ) : (
              <Button variant="ghost" type="button" onClick={() => void signOut()}>
                Sign out
              </Button>
            )}
            <Button type="submit" loading={pending}>
              Save new password
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </form>
      </Surface>
    </div>
  );
}
