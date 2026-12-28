"use client";

import type { ReactNode } from "react";
import {
  FileText,
  Flag,
  KeySquare,
  LayoutDashboard,
  Library,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useApp } from "@/lib/app-context";
import type { Screen } from "@/lib/guest-store";

export type AdminScreen =
  | "admin-overview"
  | "admin-users"
  | "admin-access-codes"
  | "admin-library"
  | "admin-feedback"
  | "review"
  | "reports";

const ADMIN_TABS: Array<{ id: AdminScreen; label: string; icon: typeof LayoutDashboard }> = [
  { id: "admin-overview", label: "Overview", icon: LayoutDashboard },
  { id: "admin-access-codes", label: "Access codes", icon: KeySquare },
  { id: "admin-users", label: "People", icon: UserRound },
  { id: "admin-library", label: "Library", icon: Library },
  { id: "admin-feedback", label: "Feedback", icon: FileText },
  { id: "review", label: "Review queue", icon: ShieldCheck },
  { id: "reports", label: "Reports", icon: Flag },
];

const MODERATION_TABS: Array<{ id: AdminScreen; label: string; icon: typeof LayoutDashboard }> = [
  { id: "review", label: "Review queue", icon: ShieldCheck },
  { id: "reports", label: "Reports", icon: Flag },
];

export function AdminShell({
  screen,
  title,
  description,
  actions,
  children,
}: {
  screen: AdminScreen;
  title: string;
  description: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { auth, navigate } = useApp();
  const isAdmin = auth?.profile.role === "admin";
  const tabs = isAdmin ? ADMIN_TABS : MODERATION_TABS;

  return (
    <div className="mx-auto max-w-6xl">
      <section className="relative overflow-hidden rounded-[26px] bg-ink px-5 py-6 text-cloud sm:px-8 sm:py-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-lime/15 blur-3xl"
        />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-lime text-ink">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-cloud/50">
                {isAdmin ? "Admin console" : "Moderation"}
              </p>
              <p className="mt-0.5 text-xs text-cloud/70">
                {auth ? `${auth.profile.name} · ${auth.profile.role}` : ""}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-cloud/15 bg-cloud/10 px-3 py-1.5 text-[11px] text-lime">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {isAdmin ? "Admin privileges" : "Reviewer access"}
          </span>
        </div>
        <h1 className="relative mt-6 font-display text-4xl leading-none tracking-[-0.03em] text-cloud sm:text-5xl">
          {title}
        </h1>
        <p className="relative mt-3 max-w-2xl text-sm leading-6 text-cloud/60">{description}</p>
        {actions ? <div className="relative mt-5 flex flex-wrap gap-2">{actions}</div> : null}
      </section>

      <nav
        aria-label={isAdmin ? "Admin sections" : "Moderation sections"}
        className="-mx-1 mt-4 flex gap-1.5 overflow-x-auto px-1 pb-1"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = screen === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => navigate(tab.id as Screen)}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-xs transition ${
                active
                  ? "border-ink bg-ink text-cloud"
                  : "border-border-soft bg-cloud text-ink/60 hover:border-lavender-deep hover:text-ink"
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" strokeWidth={1.8} />
              {tab.label}
            </button>
          );
        })}
      </nav>

      <div className="mt-6">{children}</div>
    </div>
  );
}
