"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useMemo, useState } from "react";
import { Check, Copy, KeyRound, Plus, Search, ShieldCheck } from "lucide-react";
import {
  CopyButton,
  CopyButtonIcon,
  useCopyButton,
} from "@animate-ui/react/primitives/buttons/copy";
import { api, ApiClientError, type AccessCodeListItem } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { useRemote } from "@/lib/use-remote";
import {
  Button,
  Dialog,
  EmptyState,
  Field,
  Notice,
  Pill,
  ScreenSkeleton,
  Surface,
  toast,
} from "@/components/ui/primitives";
import { AdminShell } from "@/components/screens/admin-shell";
import { formatShortDate, timeAgo } from "@/lib/format";
import { pluralize } from "@/lib/format";

function CopyCodeContent() {
  const { copied } = useCopyButton();
  return (
    <>
      <CopyButtonIcon
        icon={<Copy className="h-4 w-4" aria-hidden="true" />}
        copiedIcon={<Check className="h-4 w-4 text-success" aria-hidden="true" />}
      />
      {copied ? "Copied" : "Copy code"}
    </>
  );
}

function friendly(err: unknown): string {
  return err instanceof ApiClientError ? err.message : "Something went wrong. Please try again.";
}

function fmt(iso: string): string {
  return new Date(iso).toLocaleString();
}

type CodeStatus = "unused" | "in-use" | "revoked" | "expired";

function statusFor(c: AccessCodeListItem): CodeStatus {
  if (c.revoked_at) return "revoked";
  if (c.expires_at && new Date(c.expires_at).getTime() <= Date.now()) return "expired";
  if (c.bound_user_id) return "in-use";
  return "unused";
}

const STATUS_META: Record<CodeStatus, { label: string; tone: "success" | "ink" | "error" | "warning" }> = {
  unused: { label: "Unused", tone: "success" },
  "in-use": { label: "In use", tone: "ink" },
  revoked: { label: "Revoked", tone: "error" },
  expired: { label: "Expired", tone: "warning" },
};

export function AdminAccessCodesScreen() {
  const { auth, navigate } = useApp();
  const isAdmin = auth?.profile.role === "admin";
  const codes = useRemote<{ codes: AccessCodeListItem[] }>(
    () => api("/api/admin/access-codes"),
    [auth?.user.id],
    Boolean(auth) && isAdmin,
  );
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | CodeStatus>("all");
  const [label, setLabel] = useState("");
  const [expiry, setExpiry] = useState("none");
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [issued, setIssued] = useState<{ code: string; label: string } | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<AccessCodeListItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  const all = useMemo(() => codes.data?.codes ?? [], [codes.data]);

  const counts = useMemo(() => {
    const c: Record<CodeStatus, number> = { unused: 0, "in-use": 0, revoked: 0, expired: 0 };
    for (const code of all) c[statusFor(code)] += 1;
    return c;
  }, [all]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((c) => {
      if (statusFilter !== "all" && statusFor(c) !== statusFilter) return false;
      if (!q) return true;
      return (
        c.label.toLowerCase().includes(q) ||
        (c.bound_name ?? "").toLowerCase().includes(q) ||
        (c.bound_email ?? "").toLowerCase().includes(q)
      );
    });
  }, [all, search, statusFilter]);

  if (!auth) {
    return (
      <EmptyState
        icon={<ShieldCheck className="h-6 w-6" aria-hidden="true" />}
        title="Admins only."
        body="Sign in with an admin account to manage access codes."
        action="Sign in"
        onAction={() => navigate("auth", { authMode: "login" })}
      />
    );
  }
  if (!isAdmin) {
    return (
      <EmptyState
        icon={<ShieldCheck className="h-6 w-6" aria-hidden="true" />}
        title="Admins only."
        body="Access-code management is restricted to department admins."
        action="Back to library"
        onAction={() => navigate("library")}
      />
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
    <AdminShell
      screen="admin-access-codes"
      title="Access codes"
      description="Issue one-account codes for students. A code lets a student create an account or sign back in from the Code tab. Codes are stored only as hashes and shown once."
      actions={
        <span className="inline-flex items-center gap-1.5 rounded-full border border-cloud/20 bg-cloud/10 px-3 py-1.5 text-[11px] text-cloud/75">
          <KeyRound className="h-3.5 w-3.5 text-lime" aria-hidden="true" />
          {counts.unused} unused · {counts["in-use"]} in use
        </span>
      }
    >
      <div className="space-y-5">
        <Surface className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-lilac-mist text-lavender-deep">
                <Plus className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm text-ink">Create a new code</p>
                <p className="text-[11px] text-ink/50">Add a label for your own records and choose when it expires.</p>
              </div>
            </div>
            <span className="text-[11px] text-ink/45">Shown once after creating</span>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_170px_auto] sm:items-end">
            <Field
              label="Label (optional)"
              value={label}
              onChange={setLabel}
              placeholder="e.g. Amina Bello"
              autoComplete="off"
              helper="Only admins can see this label."
            />
            <div>
              <label htmlFor="code-expiry" className="mb-2 block text-xs text-ink/75">
                Expires
              </label>
              <select
                id="code-expiry"
                value={expiry}
                onChange={(e) => setExpiry(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-border-soft bg-cloud px-3 text-sm text-ink outline-none focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
              >
                <option value="none">Never</option>
                <option value="7">7 days</option>
                <option value="30">30 days</option>
                <option value="90">90 days</option>
              </select>
            </div>
            <Button loading={creating} onClick={() => void createCode()} iconLeft={<Plus className="h-4 w-4" />}>
              Generate code
            </Button>
          </div>
          {error ? (
            <Notice tone="error" className="mt-4">
              {error}
            </Notice>
          ) : null}
        </Surface>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              { id: "unused" as const, label: "Unused", value: counts.unused },
              { id: "in-use" as const, label: "In use", value: counts["in-use"] },
              { id: "revoked" as const, label: "Revoked", value: counts.revoked },
              { id: "expired" as const, label: "Expired", value: counts.expired },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                playUiSound("interaction.toggle");
                setStatusFilter((prev) => (prev === item.id ? "all" : item.id));
              }}
              aria-pressed={statusFilter === item.id}
              className={`rounded-2xl border p-4 text-left transition ${
                statusFilter === item.id
                  ? "border-ink bg-ink text-cloud"
                  : "border-border-soft bg-cloud hover:border-lavender-deep"
              }`}
            >
              <p
                className={`text-[10px] uppercase tracking-[0.14em] ${
                  statusFilter === item.id ? "text-cloud/55" : "text-ink/45"
                }`}
              >
                {item.label}
              </p>
              <p className="mt-2 font-display text-3xl leading-none tabular-nums">{item.value}</p>
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by label, name or email"
              aria-label="Search access codes"
              className="min-h-11 w-full rounded-xl border border-border-soft bg-cloud pl-10 pr-4 text-sm text-ink outline-none transition placeholder:text-ink/35 focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Code status">
            {(["all", "unused", "in-use", "revoked", "expired"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={statusFilter === value}
                onClick={() => {
                  if (statusFilter !== value) playUiSound("navigation.tab");
                  setStatusFilter(value);
                }}
                className={`min-h-9 rounded-full px-3.5 text-xs capitalize transition ${
                  statusFilter === value
                    ? "bg-ink text-cloud"
                    : "border border-border-soft bg-cloud text-ink/60 hover:border-ink/30 hover:text-ink"
                }`}
              >
                {value === "all" ? "All" : value === "in-use" ? "In use" : value}
              </button>
            ))}
          </div>
        </div>

        {codes.loading ? (
          <ScreenSkeleton rows={3} />
        ) : codes.error ? (
          <Notice tone="error" action={<Button size="sm" variant="secondary" onClick={codes.reload}>Try again</Button>}>
            {codes.error}
          </Notice>
        ) : all.length === 0 ? (
          <EmptyState
            icon={<KeyRound className="h-6 w-6" aria-hidden="true" />}
            title="No codes yet."
            body="Generate an access code above and share it privately with a student."
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Search className="h-6 w-6" aria-hidden="true" />}
            title="No codes match."
            body="Try a different search term or status filter."
            action="Clear filters"
            onAction={() => {
              setSearch("");
              setStatusFilter("all");
            }}
          />
        ) : (
          <ul className="space-y-2.5">
            {filtered.map((c) => {
              const status = statusFor(c);
              const meta = STATUS_META[status];
              const busy = revokingId === c.id;
              return (
                <li key={c.id} className="rounded-2xl border border-border-soft bg-cloud p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm text-ink">{c.label || "No label"}</p>
                        <Pill tone={meta.tone}>{meta.label}</Pill>
                      </div>
                      <p className="mt-1.5 text-[11px] leading-5 text-ink/50">
                        {c.bound_user_id
                          ? `Account: ${c.bound_name || "Student"}${
                              c.bound_email && !c.bound_email.endsWith("@students.crudd.app")
                                ? ` (${c.bound_email})`
                                : ""
                            }`
                          : `Created by ${c.created_by_name || "an admin"}`}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink/45">
                        <span>Created {formatShortDate(c.created_at)}</span>
                        <span>{c.expires_at ? `Expires ${fmt(c.expires_at)}` : "No expiry"}</span>
                        {c.last_used_at ? <span>Last used {timeAgo(c.last_used_at)}</span> : null}
                        {c.revoked_at ? <span className="text-error">Revoked {fmt(c.revoked_at)}</span> : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant={c.revoked_at ? "secondary" : "destructive"}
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
        {all.length > 0 ? (
          <p className="text-[11px] text-ink/45">
            Showing {filtered.length} of {pluralize(all.length, "code")}.
          </p>
        ) : null}
      </div>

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
            <CopyButton
              content={issued?.code ?? ""}
              onCopiedChange={(isCopied: boolean) => {
                if (isCopied) toast({ title: "Code copied", tone: "success" });
              }}
              className="inline-flex min-h-9 shrink-0 select-none items-center justify-center gap-1.5 rounded-[10px] border border-border-soft bg-cloud px-3 text-[13px] font-medium text-ink transition-colors duration-200 hover:border-lavender-deep hover:bg-lilac-mist/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender-deep"
            >
              <CopyCodeContent />
            </CopyButton>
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
              If it leaks, revoke it here and generate a new one. Students enter it on the sign-in screen’s Code tab.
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
            ? `${confirmRevoke.label ? `"${confirmRevoke.label}" ` : "This code "}will stop working immediately. ${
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
    </AdminShell>
  );
}
