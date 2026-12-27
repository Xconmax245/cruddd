"use client";

import { useMemo, useState } from "react";
import { KeyRound, Search, ShieldCheck } from "lucide-react";
import { api, ApiClientError, type AccessCodeListItem } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { useRemote } from "@/lib/use-remote";
import {
  BackLink,
  Button,
  Dialog,
  EmptyState,
  Field,
  Label,
  Notice,
  Pill,
  ScreenSkeleton,
  Surface,
  toast,
} from "@/components/ui/primitives";

function friendly(err: unknown): string {
  return err instanceof ApiClientError ? err.message : "Something went wrong. Please try again.";
}

function fmt(iso: string): string {
  return new Date(iso).toLocaleString();
}

function statusFor(c: AccessCodeListItem): { label: string; tone: "success" | "ink" | "error" | "warning" } {
  if (c.revoked_at) return { label: "Revoked", tone: "error" };
  if (c.bound_user_id) return { label: "In use", tone: "ink" };
  if (c.expires_at && new Date(c.expires_at).getTime() <= Date.now()) return { label: "Expired", tone: "error" };
  return { label: "Unused", tone: "success" };
}

export function AdminAccessCodesScreen() {
  const { auth, navigate } = useApp();
  const isAdmin = auth?.profile.role === "admin";
  const codes = useRemote<{ codes: AccessCodeListItem[] }>(
    () => api("/api/admin/access-codes"),
    [auth?.user.id],
    Boolean(auth) && isAdmin,
  );
  const [search, setSearch] = useState("");
  const [label, setLabel] = useState("");
  const [expiry, setExpiry] = useState("none");
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [issued, setIssued] = useState<{ code: string; label: string } | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<AccessCodeListItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (codes.data?.codes ?? []).filter(
      (c) =>
        !q ||
        c.label.toLowerCase().includes(q) ||
        (c.bound_name ?? "").toLowerCase().includes(q) ||
        (c.bound_email ?? "").toLowerCase().includes(q),
    );
  }, [codes.data, search]);

  if (!auth) {
    return (
      <div className="mx-auto max-w-2xl">
        <EmptyState
          icon={<ShieldCheck className="h-6 w-6" aria-hidden="true" />}
          title="Admins only."
          body="Sign in with an admin account."
          action="Sign in"
          onAction={() => navigate("auth", { authMode: "login" })}
        />
      </div>
    );
  }
  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-2xl">
        <EmptyState
          icon={<ShieldCheck className="h-6 w-6" aria-hidden="true" />}
          title="Admins only."
          body="Access-code management is restricted to department admins."
          action="Back to settings"
          onAction={() => navigate("settings")}
        />
      </div>
    );
  }

  const createCode = async () => {
    setError(null);
    setCreating(true);
    try {
      const result = await api<{ code: string }>("/api/admin/access-codes", {
        method: "POST",
        body: {
          label: label.trim(),
          expires_in_days: expiry === "none" ? null : Number(expiry),
        },
      });
      setIssued({ code: result.code, label: label.trim() });
      setLabel("");
      setExpiry("none");
      codes.reload();
    } catch (err) {
      setError(friendly(err));
    } finally {
      setCreating(false);
    }
  };

  const revokeCode = async (code: AccessCodeListItem) => {
    setRevokingId(code.id);
    try {
      await api("/api/admin/access-codes", { method: "PATCH", body: { id: code.id } });
      toast({ title: "Access code revoked", tone: "success" });
      setConfirmRevoke(null);
      codes.reload();
    } catch (err) {
      toast({ title: "Could not revoke the code", description: friendly(err), tone: "error" });
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <BackLink onClick={() => navigate("settings")}>Back to settings</BackLink>
      <Label>Admin</Label>
      <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Access codes</h1>
      <p className="mt-4 max-w-xl text-sm leading-6 text-ink/60">
        Issue one-account access codes for students. A student can use a code in the <strong>Code</strong> tab of the sign-in
        screen to create an account and sign back in without a password, or use it with email and password when signing up.
        Codes are stored only as hashes and shown once when created.
      </p>

      <Surface tone="muted" className="mt-6 p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
          <Label>New access code</Label>
        </div>
        <p className="mt-2 text-xs leading-5 text-ink/60">
          Add a label so you know which student the code belongs to (for example their name). You can set it to expire
          automatically or leave it open until you revoke it.
        </p>
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <Field
              label="Label (optional)"
              value={label}
              onChange={setLabel}
              placeholder="e.g. Amina Bello"
              autoComplete="off"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="code-expiry" className="mb-2 block text-xs text-ink/75">
              Expires
            </label>
            <select
              id="code-expiry"
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-border-soft bg-cloud px-3 text-sm text-ink outline-none focus:border-lavender-deep sm:w-40"
            >
              <option value="none">Never</option>
              <option value="7">7 days</option>
              <option value="30">30 days</option>
              <option value="90">90 days</option>
            </select>
          </div>
        </div>
        {error ? (
          <Notice tone="error" className="mt-3">
            {error}
          </Notice>
        ) : null}
        <div className="mt-4 flex justify-end">
          <Button loading={creating} onClick={() => void createCode()}>
            Generate code
          </Button>
        </div>
      </Surface>

      <div className="mt-8">
        <Field
          label="Search codes"
          value={search}
          onChange={setSearch}
          placeholder="Search by label, name or email"
          className="max-w-sm"
        />
      </div>

      {codes.loading ? (
        <div className="mt-6">
          <ScreenSkeleton rows={3} />
        </div>
      ) : codes.error ? (
        <Notice tone="error" className="mt-6" action={<Button size="sm" variant="secondary" onClick={codes.reload}>Try again</Button>}>
          {codes.error}
        </Notice>
      ) : (codes.data?.codes.length ?? 0) === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={<KeyRound className="h-6 w-6" aria-hidden="true" />}
            title="No codes yet."
            body="Generate an access code above and share it privately with a student."
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={<Search className="h-6 w-6" aria-hidden="true" />}
            title="No codes match."
            body="Try a different search term."
          />
        </div>
      ) : (
        <ul className="mt-6 space-y-2.5">
          {filtered.map((c) => {
            const status = statusFor(c);
            const busy = revokingId === c.id;
            return (
              <li key={c.id} className="rounded-2xl border border-border-soft bg-cloud p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm text-ink">
                      {c.label || "No label"}
                      <Pill tone={status.tone}>{status.label}</Pill>
                    </p>
                    <p className="mt-1 text-[11px] leading-5 text-ink/50">
                      {c.bound_user_id
                        ? `Account: ${c.bound_name || "Student"}${
                            c.bound_email && !c.bound_email.endsWith("@students.crudd.app") ? ` (${c.bound_email})` : ""
                          }`
                        : `Created by ${c.created_by_name || "an admin"}`}
                      {" · "}
                      {c.expires_at ? `expires ${fmt(c.expires_at)}` : "no expiry"}
                      {c.revoked_at ? ` · revoked ${fmt(c.revoked_at)}` : ""}
                      {c.last_used_at ? ` · last used ${fmt(c.last_used_at)}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={Boolean(c.revoked_at) || busy}
                      loading={busy}
                      onClick={() => setConfirmRevoke(c)}
                    >
                      {c.revoked_at ? "Revoked" : "Revoke"}
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={issued !== null}
        onClose={() => setIssued(null)}
        title="Access code generated"
        description={
          issued
            ? `Share this code privately with ${issued.label || "the student"}. It will not be shown again.`
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                if (issued) {
                  void navigator.clipboard
                    .writeText(issued.code)
                    .then(() => toast({ title: "Code copied", tone: "success" }));
                }
              }}
            >
              Copy code
            </Button>
            <Button onClick={() => setIssued(null)}>Done</Button>
          </>
        }
      >
        {issued ? (
          <div>
            <code className="block select-all rounded-xl bg-ink px-4 py-4 text-center text-2xl tracking-[0.12em] text-lime">
              {issued.code}
            </code>
            <p className="mt-3 text-[11px] leading-5 text-ink/50">
              If it leaks, revoke it here and generate a new one.
            </p>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={confirmRevoke !== null}
        onClose={() => setConfirmRevoke(null)}
        title="Revoke this access code?"
        description={
          confirmRevoke
            ? `${
                confirmRevoke.label ? `"${confirmRevoke.label}" ` : "This code "
              }will stop working immediately. ${
                confirmRevoke.bound_user_id
                  ? "The student's account stays, but the code can no longer sign them in."
                  : "The code can no longer be used to create an account."
              }`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmRevoke(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={revokingId === confirmRevoke?.id}
              onClick={() => confirmRevoke && void revokeCode(confirmRevoke)}
            >
              Revoke code
            </Button>
          </>
        }
      />
    </div>
  );
}
