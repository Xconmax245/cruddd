"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Flag,
  KeyRound,
  Library,
  ShieldCheck,
  Star,
  Trash2,
  UserCog,
  UserRound,
  X,
} from "lucide-react";
import {
  api,
  ApiClientError,
  type AdminLibraryRow,
  type AdminUserRow,
  type FeedbackRatingSummary,
  type FeedbackRow,
  type ReportRow,
  type Role,
  type SubmissionRow,
} from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { useRemote } from "@/lib/use-remote";
import {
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
import { formatShortDate, pluralize, timeAgo } from "@/lib/format";
import { AdminShell } from "@/components/screens/admin-shell";
import { copyToClipboard, publicPackUrl } from "@/lib/public-link";

function friendly(err: unknown): string {
  return err instanceof ApiClientError ? err.message : "Something went wrong. Please try again.";
}

function Gate({ title, body, actionLabel, onAction }: { title: string; body: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mt-4">
        <EmptyState icon={<ShieldCheck className="h-6 w-6" aria-hidden="true" />} title={title} body={body} action={actionLabel} onAction={onAction} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Review queue (reviewer+)                                             */
/* ------------------------------------------------------------------ */

interface SnapshotShape {
  pack?: { title?: string; course?: string; description?: string };
  cards?: Array<{ question?: string; answer?: string; alternatives?: string[]; source?: string; topic?: string }>;
}

export function ReviewQueueScreen() {
  const { auth, navigate } = useApp();
  const isStaff = auth?.profile.role === "reviewer" || auth?.profile.role === "admin";
  const [status, setStatus] = useState<"pending" | "approved" | "rejected" | "all">("pending");
  const queue = useRemote<{ submissions: SubmissionRow[] }>(
    () => api(`/api/submissions?scope=${status === "all" ? "all" : "queue"}${status !== "all" ? `&status=${status}` : ""}`),
    [auth?.user.id, status],
    Boolean(auth) && isStaff,
  );
  const [decision, setDecision] = useState<{ submission: SubmissionRow; kind: "approved" | "rejected" } | null>(null);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!auth) return <Gate title="Reviewers only." body="Sign in with a reviewer or admin account to see the review queue." actionLabel="Sign in" onAction={() => navigate("auth", { authMode: "login" })} />;
  if (!isStaff) return <Gate title="Reviewers only." body="Your account doesn't have reviewer access. Ask a department admin if you should be reviewing submissions." actionLabel="Back to library" onAction={() => navigate("library")} />;

  const decide = async () => {
    if (!decision) return;
    if (decision.kind === "rejected" && reason.trim().length === 0) {
      setError("Give the submitter a reason when rejecting.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await api(`/api/submissions/${decision.submission.id}/review`, {
        method: "POST",
        body: { decision: decision.kind, reason: reason.trim() },
      });
      setPending(false);
      toast({
        title: decision.kind === "approved" ? "Submission approved" : "Submission rejected",
        description: decision.kind === "approved" ? "The live library version was updated." : "The submitter will see your reason.",
        tone: "success",
      });
      setDecision(null);
      setReason("");
      queue.reload();
    } catch (err) {
      setPending(false);
      setError(friendly(err));
    }
  };

  return (
    <AdminShell
      screen="review"
      title="Review queue"
      description="Preview every card before approving. You cannot approve your own submission unless you are the only admin. The old approved version stays live until a new one is approved."
    >
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Submission status">
        {(["pending", "approved", "rejected", "all"] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={status === s}
            onClick={() => {
              if (status !== s) playUiSound("navigation.tab");
              setStatus(s);
            }}
            className={`min-h-9 rounded-full px-3.5 text-xs capitalize transition ${
              status === s ? "bg-ink text-cloud" : "border border-border-soft bg-cloud text-ink/60 hover:border-ink/30 hover:text-ink"
            }`}
          >
            {s === "all" ? "All" : s}
          </button>
        ))}
      </div>

      {queue.loading ? (
        <div className="mt-6">
          <ScreenSkeleton rows={3} />
        </div>
      ) : queue.error ? (
        <Notice tone="error" className="mt-6" action={<Button size="sm" variant="secondary" onClick={queue.reload}>Try again</Button>}>
          {queue.error}
        </Notice>
      ) : (queue.data?.submissions.length ?? 0) === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={<CheckCircle2 className="h-6 w-6" aria-hidden="true" />}
            title={status === "pending" ? "Queue is clear." : "Nothing here."}
            body={status === "pending" ? "No submissions are waiting for review. Enjoy the quiet." : "No submissions with that status."}
          />
        </div>
      ) : (
        <ul className="intro-list mt-6 space-y-3">
          {queue.data?.submissions.map((sub) => {
            const snap = (sub.snapshot ?? {}) as SnapshotShape;
            const cards = snap.cards ?? [];
            const isOwn = sub.submitted_by === auth.user.id;
            return (
              <li key={sub.id} className="rounded-[22px] border border-border-soft bg-cloud p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-display text-2xl leading-tight text-ink">{snap.pack?.title ?? "Untitled pack"}</p>
                    <p className="mt-1 text-xs text-ink/50">
                      {snap.pack?.course || "General"} · by {sub.submitted_by_name ?? "Student"} · {timeAgo(sub.created_at)} ·{" "}
                      {pluralize(cards.length, "card")}
                    </p>
                  </div>
                  <Pill
                    tone={
                      sub.status === "approved" ? "success" : sub.status === "rejected" ? "error" : sub.status === "pending" ? "warning" : "neutral"
                    }
                  >
                    {sub.status}
                  </Pill>
                </div>
                {sub.note ? <p className="mt-3 rounded-xl bg-surface-muted px-3 py-2 text-xs leading-5 text-ink/65">Note: {sub.note}</p> : null}
                {sub.reason ? <p className="mt-2 text-xs leading-5 text-ink/55">Reason: {sub.reason}</p> : null}

                <details className="group mt-4">
                  <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg text-xs text-ink/60 hover:text-ink">
                    <span className="underline decoration-ink/20 underline-offset-4 group-open:no-underline">Preview every card ({cards.length})</span>
                  </summary>
                  <ol className="mt-3 max-h-96 space-y-2 overflow-y-auto rounded-xl bg-surface-muted/60 p-3">
                    {cards.map((card, i) => (
                      <li key={i} className="rounded-lg bg-cloud px-3 py-2.5 text-xs">
                        <p className="text-sm text-ink">{card.question}</p>
                        <p className="mt-1 text-ink/65">
                          <span className="text-ink/40">Answer: </span>
                          {card.answer}
                          {card.alternatives && card.alternatives.length > 0 ? ` · also ${card.alternatives.join("; ")}` : ""}
                        </p>
                        {card.topic || card.source ? (
                          <p className="mt-1 text-[11px] text-ink/40">{[card.topic, card.source].filter(Boolean).join(" · ")}</p>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                </details>

                {sub.status === "pending" ? (
                  <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-border-soft pt-4">
                    {isOwn ? (
                      <p className="mr-auto self-center text-[11px] text-ink/45">Your own submission, another reviewer has to decide.</p>
                    ) : null}
                    <Button
                      variant="destructive"
                      onClick={() => {
                        setDecision({ submission: sub, kind: "rejected" });
                        setReason("");
                        setError(null);
                      }}
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                      Reject
                    </Button>
                    <Button
                      disabled={isOwn && auth.profile.role !== "admin"}
                      onClick={() => {
                        setDecision({ submission: sub, kind: "approved" });
                        setReason("");
                        setError(null);
                      }}
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      Approve
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={decision !== null}
        onClose={() => setDecision(null)}
        title={decision?.kind === "approved" ? "Approve this submission?" : "Reject this submission?"}
        description={
          decision?.kind === "approved"
            ? "It becomes the live library version immediately. Students can study and copy it right away."
            : "The submitter keeps their private pack; they'll see your reason on their submissions list."
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setDecision(null)}>
              Cancel
            </Button>
            <Button variant={decision?.kind === "approved" ? "primary" : "destructive"} loading={pending} onClick={() => void decide()}>
              {decision?.kind === "approved" ? "Approve & publish" : "Reject with reason"}
            </Button>
          </>
        }
      >
        {decision?.kind === "rejected" ? (
          <Field
            label="Reason for rejection"
            required
            multiline
            rows={3}
            value={reason}
            onChange={(v) => {
              setReason(v);
              if (error) setError(null);
            }}
            maxLength={500}
            error={error}
            placeholder="e.g. Card 4 answer is wrong, the nerve is the femoral, not the obturator."
          />
        ) : error ? (
          <Notice tone="error">{error}</Notice>
        ) : null}
      </Dialog>
    </AdminShell>
  );
}

/* ------------------------------------------------------------------ */
/* Reports (reviewer+)                                                  */
/* ------------------------------------------------------------------ */

export function ReportsScreen() {
  const { auth, navigate } = useApp();
  const isStaff = auth?.profile.role === "reviewer" || auth?.profile.role === "admin";
  const [status, setStatus] = useState<"open" | "resolved" | "dismissed">("open");
  const reports = useRemote<{ reports: ReportRow[] }>(() => api(`/api/reports?status=${status}`), [auth?.user.id, status], Boolean(auth) && isStaff);
  const [active, setActive] = useState<{ report: ReportRow; action: "resolved" | "dismissed" } | null>(null);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!auth) return <Gate title="Reviewers only." body="Sign in with a reviewer or admin account to resolve reports." actionLabel="Sign in" onAction={() => navigate("auth", { authMode: "login" })} />;
  if (!isStaff) return <Gate title="Reviewers only." body="Your account doesn't have reviewer access." actionLabel="Back to library" onAction={() => navigate("library")} />;

  const resolve = async () => {
    if (!active) return;
    setPending(true);
    setError(null);
    try {
      await api(`/api/reports/${active.report.id}/resolve`, { method: "POST", body: { status: active.action, note: note.trim() } });
      setPending(false);
      toast({ title: active.action === "resolved" ? "Report resolved" : "Report dismissed", tone: "success" });
      setActive(null);
      setNote("");
      reports.reload();
    } catch (err) {
      setPending(false);
      setError(friendly(err));
    }
  };

  return (
    <AdminShell
      screen="reports"
      title="Reports"
      description="Students report wrong answers in library cards. Resolve the ones you fix (the author should submit a new version), or dismiss the ones that turn out fine."
    >
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Report status">
        {(["open", "resolved", "dismissed"] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={status === s}
            onClick={() => {
              if (status !== s) playUiSound("navigation.tab");
              setStatus(s);
            }}
            className={`min-h-9 rounded-full px-3.5 text-xs capitalize transition ${
              status === s ? "bg-ink text-cloud" : "border border-border-soft bg-cloud text-ink/60 hover:border-ink/30 hover:text-ink"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {reports.loading ? (
        <div className="mt-6">
          <ScreenSkeleton rows={3} />
        </div>
      ) : reports.error ? (
        <Notice tone="error" className="mt-6" action={<Button size="sm" variant="secondary" onClick={reports.reload}>Try again</Button>}>
          {reports.error}
        </Notice>
      ) : (reports.data?.reports.length ?? 0) === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={<Flag className="h-6 w-6" aria-hidden="true" />}
            title={status === "open" ? "No open reports." : "Nothing here."}
            body={status === "open" ? "Nobody has flagged a library card. Keep an eye here after exams season." : "No reports with that status."}
          />
        </div>
      ) : (
        <ul className="intro-list mt-6 space-y-3">
          {reports.data?.reports.map((report) => (
            <li key={report.id} className="rounded-[22px] border border-border-soft bg-cloud p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm text-ink">{report.reason}</p>
                  <p className="mt-1 text-[11px] text-ink/45">
                    {report.pack_title ? `${report.pack_title} · ` : ""}reported {timeAgo(report.created_at)}
                  </p>
                </div>
                <Pill tone={report.status === "open" ? "warning" : report.status === "resolved" ? "success" : "neutral"}>{report.status}</Pill>
              </div>
              {report.card ? (
                <div className="mt-3 rounded-xl bg-surface-muted/70 px-4 py-3 text-xs leading-5">
                  <p className="text-sm text-ink">{report.card.question}</p>
                  <p className="mt-1 text-ink/65">
                    <span className="text-ink/40">Answer: </span>
                    {report.card.answer}
                  </p>
                  {report.card.source ? <p className="mt-1 text-[11px] text-ink/40">Source: {report.card.source}</p> : null}
                </div>
              ) : (
                <p className="mt-3 text-xs text-ink/45">The card is no longer in the live library version.</p>
              )}
              {report.note ? <p className="mt-3 text-xs leading-5 text-ink/65">Reporter&apos;s note: {report.note}</p> : null}
              {report.resolution_note ? (
                <p className="mt-2 text-xs leading-5 text-ink/55">Resolution note: {report.resolution_note}</p>
              ) : null}
              {report.status === "open" ? (
                <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-border-soft pt-4">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setActive({ report, action: "dismissed" });
                      setNote("");
                      setError(null);
                    }}
                  >
                    Dismiss
                  </Button>
                  <Button
                    onClick={() => {
                      setActive({ report, action: "resolved" });
                      setNote("");
                      setError(null);
                    }}
                  >
                    <Check className="h-4 w-4" aria-hidden="true" />
                    Mark resolved
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={active !== null}
        onClose={() => setActive(null)}
        title={active?.action === "resolved" ? "Mark as resolved?" : "Dismiss this report?"}
        description={
          active?.action === "resolved"
            ? "Use this when the card is fixed or removed. Add a short note for the record."
            : "Use this when the card is actually correct. Add a short note for the record."
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setActive(null)}>
              Cancel
            </Button>
            <Button loading={pending} onClick={() => void resolve()}>
              {active?.action === "resolved" ? "Resolve" : "Dismiss"}
            </Button>
          </>
        }
      >
        <Field label="Resolution note (optional)" multiline rows={3} value={note} onChange={setNote} maxLength={500} error={error} />
      </Dialog>
    </AdminShell>
  );
}

/* ------------------------------------------------------------------ */
/* Admin: users                                                         */
/* ------------------------------------------------------------------ */

export function AdminUsersScreen() {
  const { auth, navigate } = useApp();
  const isAdmin = auth?.profile.role === "admin";
  const users = useRemote<{ users: AdminUserRow[] }>(() => api("/api/admin/users"), [auth?.user.id], Boolean(auth) && isAdmin);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | Role>("all");
  const [tempPassword, setTempPassword] = useState<{ user: AdminUserRow; password: string } | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (users.data?.users ?? []).filter(
      (u) =>
        (roleFilter === "all" || u.role === roleFilter) &&
        (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)),
    );
  }, [users.data, search, roleFilter]);

  if (!auth) return <Gate title="Admins only." body="Sign in with an admin account." actionLabel="Sign in" onAction={() => navigate("auth", { authMode: "login" })} />;
  if (!isAdmin) {
    return <Gate title="Admins only." body="User management is restricted to department admins. Ask an admin if you need a role change or a temporary password." actionLabel="Back to settings" onAction={() => navigate("settings")} />;
  }

  const patchUser = async (user: AdminUserRow, patch: { role?: Role; disabled?: boolean }) => {
    setPendingId(user.id);
    try {
      await api("/api/admin/users", { method: "PATCH", body: { user_id: user.id, ...patch } });
      toast({ title: "User updated", description: `${user.name} is now ${patch.role ?? (patch.disabled ? "disabled" : user.role)}.`, tone: "success" });
      users.reload();
    } catch (err) {
      toast({ title: "Could not update user", description: friendly(err), tone: "error" });
    } finally {
      setPendingId(null);
    }
  };

  const issueTempPassword = async (user: AdminUserRow) => {
    setPendingId(user.id);
    try {
      const result = await api<{ temporary_password: string; notice: string }>("/api/admin/users", {
        method: "POST",
        body: { user_id: user.id },
      });
      setTempPassword({ user, password: result.temporary_password });
      users.reload();
    } catch (err) {
      toast({ title: "Could not issue a temporary password", description: friendly(err), tone: "error" });
    } finally {
      setPendingId(null);
    }
  };

  return (
    <AdminShell
      screen="admin-users"
      title="People"
      description="Roles, access and temporary passwords. The last admin cannot be demoted or disabled, and nobody can change their own role here."
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "People", value: users.data?.users.length ?? 0 },
          { label: "Admins", value: users.data?.users.filter((u) => u.role === "admin").length ?? 0 },
          { label: "Reviewers", value: users.data?.users.filter((u) => u.role === "reviewer").length ?? 0 },
          { label: "Disabled", value: users.data?.users.filter((u) => u.disabled).length ?? 0 },
        ].map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-border-soft bg-cloud p-4">
            <p className="text-[10px] uppercase tracking-[0.14em] text-ink/45">{stat.label}</p>
            <p className="mt-2 font-display text-3xl leading-none tabular-nums text-ink">{stat.value}</p>
          </div>
        ))}
      </div>

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name or email"
          aria-label="Search users"
          className="min-h-12 w-full max-w-sm rounded-xl border border-border-soft bg-cloud px-4 text-sm text-ink outline-none transition placeholder:text-ink/35 focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
        />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by role">
          {(["all", "student", "reviewer", "admin"] as const).map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={roleFilter === r}
              onClick={() => {
                if (roleFilter !== r) playUiSound("navigation.tab");
                setRoleFilter(r);
              }}
              className={`min-h-9 rounded-full px-3.5 text-xs capitalize transition ${
                roleFilter === r ? "bg-ink text-cloud" : "border border-border-soft bg-cloud text-ink/60 hover:border-ink/30 hover:text-ink"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {users.loading ? (
        <div className="mt-6">
          <ScreenSkeleton rows={3} />
        </div>
      ) : users.error ? (
        <Notice tone="error" className="mt-6" action={<Button size="sm" variant="secondary" onClick={users.reload}>Try again</Button>}>
          {users.error}
        </Notice>
      ) : filtered.length === 0 ? (
        <div className="mt-6">
          <EmptyState icon={<UserRound className="h-6 w-6" aria-hidden="true" />} title="No users match." body="Try a different search or role filter." />
        </div>
      ) : (
        <ul className="intro-list mt-6 space-y-2.5">
          {filtered.map((user) => {
            const isSelf = user.id === auth.user.id;
            const busy = pendingId === user.id;
            return (
              <li key={user.id} className="rounded-2xl border border-border-soft bg-cloud p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ink text-xs text-lime">
                      {user.name.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?"}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm text-ink">
                        {user.name}
                        {isSelf ? <span className="ml-1.5 text-[11px] text-ink/45">(you)</span> : null}
                      </p>
                      <p className="truncate text-xs text-ink/50">{user.email}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Pill tone={user.role === "admin" ? "ink" : user.role === "reviewer" ? "lilac" : "neutral"}>{user.role}</Pill>
                    {user.disabled ? <Pill tone="error">Disabled</Pill> : null}
                    {user.must_change_password ? <Pill tone="warning">Temp password</Pill> : null}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border-soft pt-3.5">
                  <label htmlFor={`role-${user.id}`} className="text-[11px] uppercase tracking-[0.12em] text-ink/40">
                    Role
                  </label>
                  <select
                    id={`role-${user.id}`}
                    value={user.role}
                    disabled={isSelf || busy}
                    onChange={(e) => void patchUser(user, { role: e.target.value as Role })}
                    className="min-h-10 rounded-lg border border-border-soft bg-cloud px-3 text-sm text-ink outline-none focus:border-lavender-deep disabled:opacity-50"
                  >
                    <option value="student">Student</option>
                    <option value="reviewer">Reviewer</option>
                    <option value="admin">Admin</option>
                  </select>
                  <Button
                    size="sm"
                    variant={user.disabled ? "secondary" : "destructive"}
                    disabled={isSelf || busy}
                    loading={busy}
                    onClick={() => void patchUser(user, { disabled: !user.disabled })}
                    iconLeft={user.disabled ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                  >
                    {user.disabled ? "Re-enable" : "Disable"}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={user.disabled || busy}
                    onClick={() => void issueTempPassword(user)}
                    iconLeft={<KeyRound className="h-3.5 w-3.5" />}
                  >
                    Issue temp password
                  </Button>
                  <span className="ml-auto text-[11px] text-ink/40">
                    {user.last_sign_in_at ? `Last seen ${timeAgo(user.last_sign_in_at)}` : "Never signed in"} · joined {formatShortDate(user.created_at)}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={tempPassword !== null}
        onClose={() => setTempPassword(null)}
        title="Temporary password issued"
        description={
          tempPassword
            ? `Share this with ${tempPassword.user.name} privately (WhatsApp, in person). They must change it the next time they log in. It will not be shown again.`
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                if (tempPassword) {
                  void navigator.clipboard.writeText(tempPassword.password).then(() => toast({ title: "Copied", tone: "success" }));
                }
              }}
            >
              Copy password
            </Button>
            <Button onClick={() => setTempPassword(null)}>Done</Button>
          </>
        }
      >
        {tempPassword ? (
          <div>
            <code className="block select-all rounded-xl bg-ink px-4 py-4 text-center text-xl tracking-[0.12em] text-lime">{tempPassword.password}</code>
            <p className="mt-3 text-[11px] leading-5 text-ink/50">
              Never send this in a public group. Reset it again from this screen if it leaks.
            </p>
          </div>
        ) : null}
      </Dialog>
    </AdminShell>
  );
}

/* ------------------------------------------------------------------ */
/* Admin: library                                                       */
/* ------------------------------------------------------------------ */

export function AdminLibraryScreen() {
  const { auth, navigate } = useApp();
  const isAdmin = auth?.profile.role === "admin";
  const library = useRemote<{ library: AdminLibraryRow[] }>(() => api("/api/admin/library"), [auth?.user.id], Boolean(auth) && isAdmin);
  const [importText, setImportText] = useState("");
  const [importKind, setImportKind] = useState<"admin_pack" | "sample_pack">("admin_pack");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<AdminLibraryRow | null>(null);

  if (!auth) return <Gate title="Admins only." body="Sign in with an admin account." actionLabel="Sign in" onAction={() => navigate("auth", { authMode: "login" })} />;
  if (!isAdmin) return <Gate title="Admins only." body="Library management is restricted to department admins." actionLabel="Back to library" onAction={() => navigate("library")} />;

  const copyPublicLink = async (row: AdminLibraryRow) => {
    const url = publicPackUrl(row.id);
    const ok = await copyToClipboard(url);
    toast(
      ok
        ? { title: "Public link copied", description: "Anyone with the link can study this pack without an account.", tone: "success" }
        : { title: "Copy failed", description: url, tone: "info" },
    );
  };

  const setHidden = async (row: AdminLibraryRow, hidden: boolean) => {
    setPendingId(row.id);
    try {
      await api("/api/admin/library", { method: "PATCH", body: { library_pack_id: row.id, hidden } });
      toast({ title: hidden ? "Hidden from the library" : "Visible in the library", tone: "success" });
      library.reload();
    } catch (err) {
      toast({ title: "Could not update the pack", description: friendly(err), tone: "error" });
    } finally {
      setPendingId(null);
    }
  };

  const removePack = async (row: AdminLibraryRow) => {
    setPendingId(row.id);
    try {
      await api(`/api/admin/library?id=${encodeURIComponent(row.id)}`, { method: "DELETE" });
      toast({ title: "Removed from the library", tone: "success" });
      setConfirmDelete(null);
      library.reload();
    } catch (err) {
      toast({ title: "Could not remove the pack", description: friendly(err), tone: "error" });
    } finally {
      setPendingId(null);
    }
  };

  const importContent = async () => {
    setError(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(importText);
    } catch {
      setError("That isn't valid JSON. Paste the full content pack object.");
      return;
    }
    setBusy(true);
    try {
      const result = await api<{ card_count: number }>("/api/admin/library", {
        method: "POST",
        body: { kind: importKind, payload: parsed },
      });
      setBusy(false);
      setImportText("");
      toast({ title: "Content imported", description: `${pluralize(result.card_count, "card")} added as ${importKind === "sample_pack" ? "the sample pack" : "a library pack"}.`, tone: "success" });
      library.reload();
    } catch (err) {
      setBusy(false);
      setError(friendly(err));
    }
  };

  return (
    <AdminShell
      screen="admin-library"
      title="Library"
      description="Hide packs that shouldn't be visible, remove packs from the library, or import owner-supplied content."
    >
      {library.loading ? (
        <div className="mt-6">
          <ScreenSkeleton rows={3} />
        </div>
      ) : library.error ? (
        <Notice tone="error" className="mt-6" action={<Button size="sm" variant="secondary" onClick={library.reload}>Try again</Button>}>
          {library.error}
        </Notice>
      ) : (library.data?.library.length ?? 0) === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={<Library className="h-6 w-6" aria-hidden="true" />}
            title="The library is empty."
            body="Approve a student submission, or import owner-supplied content as JSON below."
          />
        </div>
      ) : (
        <ul className="intro-list mt-6 space-y-2.5">
          {library.data?.library.map((row) => {
            const busyRow = pendingId === row.id;
            return (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-soft bg-cloud p-4 sm:p-5">
                <div className="min-w-0">
                  <p className="truncate text-sm text-ink">
                    {row.title || "Untitled"}
                    {row.hidden ? <span className="ml-2"><Pill tone="warning">Hidden</Pill></span> : null}
                  </p>
                  <p className="mt-1 text-[11px] text-ink/45">
                    {row.course || "General"} · {pluralize(row.card_count, "card")} · updated {timeAgo(row.updated_at)}
                    {row.current_version_id ? "" : " · no approved version yet"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!row.hidden && row.current_version_id ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void copyPublicLink(row)}
                      iconLeft={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      Copy public link
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyRow || !row.current_version_id}
                    loading={busyRow}
                    onClick={() => void setHidden(row, !row.hidden)}
                  >
                    {row.hidden ? "Show" : "Hide"}
                  </Button>
                  <Button size="sm" variant="destructive" disabled={busyRow} onClick={() => setConfirmDelete(row)}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Surface tone="muted" className="mt-10 p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
          <Label>Import content</Label>
        </div>
        <p className="mt-2 text-xs leading-5 text-ink/60">
          Paste a JSON pack:{" "}
          <code className="rounded bg-cloud px-1.5 py-0.5">{`{ key, title, course, description, cards: [{ question, answer, alternatives, source, topic, reversible }] }`}</code>
        </p>
        <p className="mt-1.5 text-xs leading-5 text-ink/50">
          Library pack goes live right away. Sample pack is the pack students can save in one tap.
        </p>
        <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Import kind">
          {(
            [
              { id: "admin_pack", label: "Library pack" },
              { id: "sample_pack", label: "Sample pack" },
            ] as const
          ).map((k) => (
            <button
              key={k.id}
              type="button"
              aria-pressed={importKind === k.id}
              onClick={() => {
                if (importKind !== k.id) playUiSound("navigation.tab");
                setImportKind(k.id);
              }}
              className={`min-h-9 rounded-full px-3.5 text-xs transition ${
                importKind === k.id ? "bg-ink text-cloud" : "border border-border-soft bg-cloud text-ink/60 hover:border-ink/30 hover:text-ink"
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>
        <textarea
          value={importText}
          onChange={(e) => {
            setImportText(e.target.value);
            if (error) setError(null);
          }}
          rows={7}
          spellCheck={false}
          placeholder='{ "title": "Anatomy essentials", "course": "Anatomy", "cards": [ ... ] }'
          aria-label="Content pack JSON"
          className="mt-3 min-h-40 w-full rounded-xl border border-border-soft bg-cloud px-4 py-3 font-mono text-xs leading-5 text-ink outline-none focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
        />
        {error ? (
          <Notice tone="error" className="mt-3">
            {error}
          </Notice>
        ) : null}
        <div className="mt-3 flex justify-end">
          <Button loading={busy} disabled={!importText.trim()} onClick={() => void importContent()}>
            Import content
          </Button>
        </div>
      </Surface>

      <Dialog
        open={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title="Remove from the library?"
        description={
          confirmDelete
            ? `"${confirmDelete.title || "Untitled"}" will disappear from the library. Snapshots still referenced by students' copies and challenge links stay intact.`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
              Cancel
            </Button>
            <Button variant="destructive" loading={pendingId === confirmDelete?.id} onClick={() => confirmDelete && void removePack(confirmDelete)}>
              Remove pack
            </Button>
          </>
        }
      />
    </AdminShell>
  );
}

/* ------------------------------------------------------------------ */
/* Admin: feedback                                                      */
/* ------------------------------------------------------------------ */

export function AdminFeedbackScreen() {
  const { auth, navigate } = useApp();
  const isAdmin = auth?.profile.role === "admin";
  const [status, setStatus] = useState<"all" | "new" | "read" | "closed">("all");
  const feedback = useRemote<{ feedback: FeedbackRow[]; rating_summary: FeedbackRatingSummary }>(
    () => api(`/api/admin/feedback${status === "all" ? "" : `?status=${status}`}`),
    [auth?.user.id, status],
    Boolean(auth) && isAdmin,
  );
  const ratingSummary = feedback.data?.rating_summary ?? { average: null, count: 0 };
  const [pendingId, setPendingId] = useState<string | null>(null);

  if (!auth) return <Gate title="Admins only." body="Sign in with an admin account." actionLabel="Sign in" onAction={() => navigate("auth", { authMode: "login" })} />;
  if (!isAdmin) return <Gate title="Admins only." body="Feedback inbox is restricted to department admins." actionLabel="Back to settings" onAction={() => navigate("settings")} />;

  const setFeedbackStatus = async (row: FeedbackRow, next: FeedbackRow["status"]) => {
    setPendingId(row.id);
    try {
      await api("/api/admin/feedback", { method: "PATCH", body: { id: row.id, status: next } });
      feedback.reload();
    } catch (err) {
      toast({ title: "Could not update feedback", description: friendly(err), tone: "error" });
    } finally {
      setPendingId(null);
    }
  };

  return (
    <AdminShell
      screen="admin-feedback"
      title="Feedback"
      description="Everything students send through the feedback screen, newest first."
    >
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <Surface tone="lilac" className="p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Star className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
            <span className="text-[11px] uppercase tracking-[0.14em] text-ink/55">Average rating</span>
          </div>
          <p className="mt-2 font-display text-4xl leading-none text-ink">
            {ratingSummary.average !== null ? ratingSummary.average.toFixed(1) : "—"}
            <span className="ml-1 text-lg text-ink/40">/10</span>
          </p>
        </Surface>
        <Surface className="p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Star className="h-4 w-4 text-lavender-deep" aria-hidden="true" />
            <span className="text-[11px] uppercase tracking-[0.14em] text-ink/55">Ratings received</span>
          </div>
          <p className="mt-2 font-display text-4xl leading-none text-ink">
            {ratingSummary.count}
            <span className="ml-1 text-lg text-ink/40">{ratingSummary.count === 1 ? "rating" : "ratings"}</span>
          </p>
        </Surface>
      </div>

      <div className="mt-5 flex flex-wrap gap-1.5" role="tablist" aria-label="Feedback status">
        {(["all", "new", "read", "closed"] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={status === s}
            onClick={() => {
              if (status !== s) playUiSound("navigation.tab");
              setStatus(s);
            }}
            className={`min-h-9 rounded-full px-3.5 text-xs capitalize transition ${
              status === s ? "bg-ink text-cloud" : "border border-border-soft bg-cloud text-ink/60 hover:border-ink/30 hover:text-ink"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {feedback.loading ? (
        <div className="mt-6">
          <ScreenSkeleton rows={3} />
        </div>
      ) : feedback.error ? (
        <Notice tone="error" className="mt-6" action={<Button size="sm" variant="secondary" onClick={feedback.reload}>Try again</Button>}>
          {feedback.error}
        </Notice>
      ) : (feedback.data?.feedback.length ?? 0) === 0 ? (
        <div className="mt-6">
          <EmptyState icon={<UserCog className="h-6 w-6" aria-hidden="true" />} title="Inbox zero." body="No feedback messages here yet. When students write in, they'll land on this page." />
        </div>
      ) : (
        <ul className="intro-list mt-6 space-y-3">
          {feedback.data?.feedback.map((row) => (
            <li key={row.id} className="rounded-2xl border border-border-soft bg-cloud p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-ink/45">
                  {timeAgo(row.created_at)} · {formatShortDate(row.created_at)}
                </span>
                <Pill tone={row.status === "new" ? "warning" : row.status === "read" ? "lilac" : "neutral"}>{row.status}</Pill>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-sm text-ink">{row.user_id ? (row.name ?? "Student") : "Guest"}</span>
                {typeof row.rating === "number" ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-lilac-mist px-2.5 py-0.5 text-[11px] text-ink/75">
                    <Star className="h-3 w-3 text-lavender-deep" aria-hidden="true" />
                    {row.rating}/10
                  </span>
                ) : null}
              </div>
              {row.message ? (
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-ink/85">{row.message}</p>
              ) : (
                <p className="mt-2 text-xs italic text-ink/45">No comment left.</p>
              )}
              <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border-soft pt-3">
                {(["new", "read", "closed"] as const)
                  .filter((s) => s !== row.status)
                  .map((s) => (
                    <Button key={s} size="sm" variant="secondary" loading={pendingId === row.id} onClick={() => void setFeedbackStatus(row, s)}>
                      Mark {s}
                    </Button>
                  ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </AdminShell>
  );
}
