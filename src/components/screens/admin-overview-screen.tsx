"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import {
  ArrowRight,
  CheckCircle2,
  Flag,
  KeyRound,
  Library,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import {
  api,
  type AccessCodeListItem,
  type AdminLibraryRow,
  type AdminUserRow,
  type FeedbackRow,
  type ReportRow,
  type SubmissionRow,
} from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { useRemote } from "@/lib/use-remote";
import { CountingNumber } from "@animate-ui/react/primitives/texts/counting-number";
import { Button, EmptyState, Notice, ScreenSkeleton, Surface } from "@/components/ui/primitives";
import { AdminShell } from "@/components/screens/admin-shell";
import { timeAgo } from "@/lib/format";

interface OverviewData {
  users: AdminUserRow[];
  codes: AccessCodeListItem[];
  library: AdminLibraryRow[];
  feedback: FeedbackRow[];
  pendingSubmissions: SubmissionRow[];
  openReports: ReportRow[];
}

function codeActive(c: AccessCodeListItem): boolean {
  if (c.revoked_at) return false;
  if (c.expires_at && new Date(c.expires_at).getTime() <= Date.now()) return false;
  return true;
}

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  onClick,
  tone = "default",
}: {
  label: string;
  value: number;
  hint: string;
  icon: typeof UserRound;
  onClick: () => void;
  tone?: "default" | "attention";
}) {
  return (
    <button
      type="button"
      onClick={() => {
        playUiSound("interaction.tap");
        onClick();
      }}
      className={`group flex flex-col justify-between rounded-2xl border p-4 text-left transition hover:-translate-y-0.5 hover:border-lavender-deep hover:shadow-[0_16px_34px_-24px_rgba(25,23,31,0.45)] sm:p-5 ${
        tone === "attention" ? "border-warning/35 bg-warning/5" : "border-border-soft bg-cloud"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] uppercase tracking-[0.14em] text-ink/45">{label}</span>
        <Icon className="h-4 w-4 text-lavender-deep transition-transform group-hover:scale-110" aria-hidden="true" strokeWidth={1.8} />
      </div>
      <CountingNumber
        number={value}
        className="mt-3 block font-display text-4xl leading-none text-ink tabular-nums"
      />
      <p className="mt-2 flex items-center justify-between gap-2 text-[11px] leading-4 text-ink/50">
        <span>{hint}</span>
        <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-60" aria-hidden="true" />
      </p>
    </button>
  );
}

export function AdminOverviewScreen() {
  const { auth, navigate } = useApp();
  const isAdmin = auth?.profile.role === "admin";

  const overview = useRemote<OverviewData>(
    async () => {
      const [usersRes, codesRes, libraryRes, feedbackRes, submissionsRes, reportsRes] = await Promise.all([
        api<{ users: AdminUserRow[] }>("/api/admin/users"),
        api<{ codes: AccessCodeListItem[] }>("/api/admin/access-codes"),
        api<{ library: AdminLibraryRow[] }>("/api/admin/library"),
        api<{ feedback: FeedbackRow[] }>("/api/admin/feedback"),
        api<{ submissions: SubmissionRow[] }>("/api/submissions?scope=queue&status=pending").catch(() => ({ submissions: [] })),
        api<{ reports: ReportRow[] }>("/api/reports?status=open").catch(() => ({ reports: [] })),
      ]);
      return {
        users: usersRes.users,
        codes: codesRes.codes,
        library: libraryRes.library,
        feedback: feedbackRes.feedback,
        pendingSubmissions: submissionsRes.submissions,
        openReports: reportsRes.reports,
      };
    },
    [auth?.user.id],
    Boolean(auth) && isAdmin,
  );

  if (!auth) {
    return (
      <EmptyState
        icon={<ShieldCheck className="h-6 w-6" aria-hidden="true" />}
        title="Admins only."
        body="Sign in with an admin account to open the admin console."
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
        body="The admin console is restricted to department admins."
        action="Back to library"
        onAction={() => navigate("library")}
      />
    );
  }

  const data = overview.data;
  const users = data?.users ?? [];
  const codes = data?.codes ?? [];
  const library = data?.library ?? [];
  const feedback = data?.feedback ?? [];
  const pendingReviews = data?.pendingSubmissions ?? [];
  const openReports = data?.openReports ?? [];

  const admins = users.filter((u) => u.role === "admin").length;
  const reviewers = users.filter((u) => u.role === "reviewer").length;
  const disabled = users.filter((u) => u.disabled).length;
  const activeUnusedCodes = codes.filter((c) => codeActive(c) && !c.bound_user_id).length;
  const activeBoundCodes = codes.filter((c) => codeActive(c) && c.bound_user_id).length;
  const revokedCodes = codes.filter((c) => c.revoked_at).length;
  const hiddenPacks = library.filter((l) => l.hidden).length;
  const newFeedback = feedback.filter((f) => f.status === "new").length;
  const recentUsers = [...users]
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 5);
  const recentFeedback = [...feedback].slice(0, 3);

  return (
    <AdminShell
      screen="admin-overview"
      title="Overview"
      description="A live read on people, access, library and moderation across the department. Everything here comes straight from your database."
      actions={
        <button
          type="button"
          onClick={() => {
            playUiSound("interaction.tap");
            overview.reload();
          }}
          className="inline-flex min-h-10 items-center gap-2 rounded-full border border-cloud/20 bg-cloud/10 px-4 text-xs text-cloud transition hover:bg-cloud/20"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh
        </button>
      }
    >
      {overview.loading ? (
        <ScreenSkeleton rows={4} />
      ) : overview.error ? (
        <Notice tone="error" action={<Button size="sm" variant="secondary" onClick={overview.reload}>Try again</Button>}>
          {overview.error}
        </Notice>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="People"
              value={users.length}
              hint={`${admins} admin${admins === 1 ? "" : "s"} · ${reviewers} reviewer${reviewers === 1 ? "" : "s"}${disabled > 0 ? ` · ${disabled} disabled` : ""}`}
              icon={UserRound}
              onClick={() => navigate("admin-users")}
            />
            <StatCard
              label="Access codes"
              value={activeUnusedCodes + activeBoundCodes}
              hint={`${activeUnusedCodes} unused · ${activeBoundCodes} in use${revokedCodes > 0 ? ` · ${revokedCodes} revoked` : ""}`}
              icon={KeyRound}
              onClick={() => navigate("admin-access-codes")}
            />
            <StatCard
              label="Library packs"
              value={library.length}
              hint={hiddenPacks > 0 ? `${hiddenPacks} hidden from students` : "All visible to students"}
              icon={Library}
              onClick={() => navigate("admin-library")}
            />
            <StatCard
              label="New feedback"
              value={newFeedback}
              hint={`${feedback.length} message${feedback.length === 1 ? "" : "s"} in the inbox`}
              icon={CheckCircle2}
              onClick={() => navigate("admin-feedback")}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
            <Surface className="p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.14em] text-ink/45">Needs attention</p>
                  <h2 className="mt-1 font-display text-2xl text-ink">Moderation queue</h2>
                </div>
                <ShieldCheck className="h-5 w-5 text-lavender-deep" aria-hidden="true" />
              </div>
              <div className="mt-4 grid gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    playUiSound("interaction.tap");
                    navigate("review");
                  }}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-border-soft bg-cloud px-4 py-3.5 text-left transition hover:border-lavender-deep"
                >
                  <span>
                    <span className="block text-sm text-ink">Submissions awaiting review</span>
                    <span className="mt-0.5 block text-[11px] text-ink/50">
                      Approve or reject student packs before they go live
                    </span>
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs tabular-nums ${
                      pendingReviews.length > 0 ? "bg-warning/15 text-warning-ink" : "bg-surface-muted text-ink/50"
                    }`}
                  >
                    {pendingReviews.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playUiSound("interaction.tap");
                    navigate("reports");
                  }}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-border-soft bg-cloud px-4 py-3.5 text-left transition hover:border-lavender-deep"
                >
                  <span>
                    <span className="block text-sm text-ink">Open card reports</span>
                    <span className="mt-0.5 block text-[11px] text-ink/50">
                      Student flags about wrong or unclear library answers
                    </span>
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs tabular-nums ${
                      openReports.length > 0 ? "bg-warning/15 text-warning-ink" : "bg-surface-muted text-ink/50"
                    }`}
                  >
                    <Flag className="mr-1 inline h-3 w-3" aria-hidden="true" />
                    {openReports.length}
                  </span>
                </button>
              </div>
              <div className="mt-5 flex flex-wrap gap-2 border-t border-border-soft pt-4">
                <Button size="sm" onClick={() => navigate("admin-access-codes")} iconLeft={<Plus className="h-3.5 w-3.5" />}>
                  New access code
                </Button>
                <Button size="sm" variant="secondary" onClick={() => navigate("admin-library")}>
                  Manage library
                </Button>
                <Button size="sm" variant="ghost" onClick={() => navigate("admin-feedback")}>
                  Open feedback inbox
                </Button>
              </div>
            </Surface>

            <div className="grid gap-4">
              <Surface className="p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.14em] text-ink/45">Newest accounts</p>
                    <h2 className="mt-1 font-display text-2xl text-ink">Recently joined</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      playUiSound("interaction.tap");
                      navigate("admin-users");
                    }}
                    className="inline-flex min-h-9 items-center gap-1 text-xs text-ink/55 hover:text-ink"
                  >
                    All people <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                {recentUsers.length === 0 ? (
                  <p className="mt-4 text-xs text-ink/50">No accounts yet.</p>
                ) : (
                  <ul className="mt-4 space-y-2">
                    {recentUsers.map((user) => (
                      <li key={user.id} className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink text-[10px] text-lime">
                            {user.name
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((p) => p[0]?.toUpperCase())
                              .join("") || "?"}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm text-ink">{user.name}</span>
                            <span className="block truncate text-[11px] text-ink/45">{user.email}</span>
                          </span>
                        </span>
                        <span className="shrink-0 text-[10px] uppercase tracking-[0.12em] text-ink/45">
                          {user.role}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Surface>

              <Surface tone="muted" className="p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.14em] text-ink/45">Inbox</p>
                    <h2 className="mt-1 font-display text-2xl text-ink">Latest feedback</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      playUiSound("interaction.tap");
                      navigate("admin-feedback");
                    }}
                    className="inline-flex min-h-9 items-center gap-1 text-xs text-ink/55 hover:text-ink"
                  >
                    Open <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                {recentFeedback.length === 0 ? (
                  <p className="mt-4 text-xs text-ink/50">No feedback yet.</p>
                ) : (
                  <ul className="mt-4 space-y-3">
                    {recentFeedback.map((row) => (
                      <li key={row.id} className="rounded-xl bg-cloud px-3.5 py-3">
                        <p className="line-clamp-2 text-xs leading-5 text-ink/80">
                          {row.message ?? (row.rating ? `Rated ${row.rating}/10` : "No comment")}
                        </p>
                        <p className="mt-1.5 text-[10px] text-ink/45">
                          {timeAgo(row.created_at)} · {row.status}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Surface>
            </div>
          </div>

          <p className="flex items-center gap-2 text-[11px] leading-5 text-ink/45">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Admin actions are logged to the database with your account and protected by role checks on every request.
          </p>
        </div>
      )}
    </AdminShell>
  );
}
