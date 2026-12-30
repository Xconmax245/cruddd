"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  Check,
  Copy,
  Flag,
  Library,
  MessageCircle,
  Search,
  Send,
  Sparkles,
  Users,
} from "lucide-react";
import { api, ApiClientError, type LibraryDetail, type LibraryListItem, type SubmissionRow } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { useRemote } from "@/lib/use-remote";
import { toUuid } from "@/lib/run-remote";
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
import { formatShortDate, pluralize, timeAgo } from "@/lib/format";
import { SubmitPackDialog } from "@/components/screens/submit-pack-dialog";
import { copyToClipboard, publicPackUrl, whatsappPublicPackUrl } from "@/lib/public-link";

function friendly(err: unknown): string {
  return err instanceof ApiClientError ? err.message : "Something went wrong. Please try again.";
}

/** Copy a library pack into the caller's own packs. Shared by the button and post-sign-in resume. */
async function runCopy(
  libraryPackId: string,
  setCopying: (busy: boolean) => void,
  setCopied: (done: boolean) => void,
): Promise<void> {
  setCopying(true);
  try {
    const result = await api<{ pack_id: string; card_count?: number; already_copied?: boolean }>(
      `/api/library/${libraryPackId}/copy`,
      { method: "POST", body: { new_pack_id: toUuid(`copy:${libraryPackId}`) } },
    );
    setCopying(false);
    setCopied(true);
    toast({
      title: result.already_copied ? "Already copied" : "Copied to your packs",
      description: "You can edit your copy without touching the library version.",
      tone: "success",
    });
  } catch (err) {
    setCopying(false);
    toast({ title: "Could not copy the pack", description: friendly(err), tone: "error" });
  }
}

/* ------------------------------------------------------------------ */
/* Library browse                                                       */
/* ------------------------------------------------------------------ */

export function LibraryScreen() {
  const { auth, navigate } = useApp();
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [course, setCourse] = useState("all");
  const [topic, setTopic] = useState("all");
  const [tab, setTab] = useState<"browse" | "mine">("browse");
  const [submitOpen, setSubmitOpen] = useState(false);

  // Guests may browse the published library read-only; studying/copying asks them to sign in.
  const browse = useRemote<{ library: LibraryListItem[]; total: number }>(
    async () => {
      const params = new URLSearchParams({ limit: "100" });
      if (submittedQuery.trim()) params.set("q", submittedQuery.trim());
      if (course !== "all") params.set("course", course);
      if (topic !== "all") params.set("topic", topic);
      return api(`/api/library?${params.toString()}`);
    },
    [submittedQuery, course, topic],
    true,
  );

  const mine = useRemote<{ submissions: SubmissionRow[]; is_reviewer: boolean }>(
    () => api("/api/submissions?scope=mine"),
    [auth?.user.id],
    Boolean(auth) && tab === "mine",
  );

  const items = browse.data?.library ?? [];
  const courses = Array.from(new Set(items.map((i) => i.course).filter(Boolean))).sort();
  const topics = Array.from(new Set(items.flatMap((i) => i.topics))).sort();
  const hasFilters = submittedQuery.trim() !== "" || course !== "all" || topic !== "all";

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Label>Shared by the department</Label>
          <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Library</h1>
          <p className="mt-4 max-w-lg text-sm leading-6 text-ink/60">
            Published packs from classmates. Study them directly or copy one into your own packs to edit and keep.
          </p>
        </div>
        {auth ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              onClick={() => setSubmitOpen(true)}
              iconLeft={<Send className="h-4 w-4" aria-hidden="true" />}
            >
              Publish a pack
            </Button>
            <div className="flex rounded-[14px] bg-surface-muted p-1" role="tablist" aria-label="Library views">
              {(
                [
                  { id: "browse", label: "Browse" },
                  { id: "mine", label: "My submissions" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => {
                    if (tab !== t.id) playUiSound("navigation.tab");
                    setTab(t.id);
                  }}
                  className={`min-h-10 rounded-[10px] px-4 text-sm transition ${
                    tab === t.id ? "bg-cloud text-ink shadow-[0_2px_8px_rgba(25,23,31,0.08)]" : "text-ink/55 hover:text-ink"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {!auth ? (
        <Notice tone="info" className="mt-6">
          Browsing openly. Sign in when you want to study a pack, copy it or report a card — your guest packs stay private on this device.
        </Notice>
      ) : null}

      {tab === "browse" ? (
        <>
          <form
            className="mt-8 grid gap-3 sm:grid-cols-[1fr_auto_auto_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              setSubmittedQuery(query);
            }}
          >
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by title, course or topic"
                aria-label="Search the library"
                className="min-h-12 w-full rounded-xl border border-border-soft bg-cloud pl-10 pr-4 text-sm text-ink outline-none transition placeholder:text-ink/35 focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
              />
            </div>
            <select
              value={course}
              onChange={(e) => setCourse(e.target.value)}
              aria-label="Filter by course"
              className="min-h-12 rounded-xl border border-border-soft bg-cloud px-3.5 text-sm text-ink outline-none focus:border-lavender-deep"
            >
              <option value="all">All courses</option>
              {courses.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              aria-label="Filter by topic"
              className="min-h-12 rounded-xl border border-border-soft bg-cloud px-3.5 text-sm text-ink outline-none focus:border-lavender-deep"
            >
              <option value="all">All topics</option>
              {topics.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>

          {browse.loading ? (
            <div className="mt-8">
              <ScreenSkeleton rows={4} />
            </div>
          ) : browse.error ? (
            <div className="mt-8">
              <Notice tone="error" action={<Button size="sm" variant="secondary" onClick={browse.reload}>Try again</Button>}>
                {browse.error}
              </Notice>
            </div>
          ) : items.length === 0 ? (
            hasFilters ? (
              <div className="mt-8">
                <EmptyState
                  icon={<Search className="h-6 w-6" aria-hidden="true" />}
                  title="Nothing matched that."
                  body="No published pack matches those filters yet. Try a broader search or clear the filters."
                  action="Clear filters"
                  onAction={() => {
                    setQuery("");
                    setSubmittedQuery("");
                    setCourse("all");
                    setTopic("all");
                  }}
                />
              </div>
            ) : (
              <div className="mt-8">
                <EmptyState
                  icon={<Library className="h-6 w-6" aria-hidden="true" />}
                  title="The library is still growing."
                  body="No published packs yet. If you have a good pack, publish it and it goes live for the department right away."
                  action="Publish a pack"
                  onAction={() => setSubmitOpen(true)}
                  secondaryAction="Go to my packs"
                  onSecondaryAction={() => navigate("packs")}
                />
              </div>
            )
          ) : (
            <motion.div layout className="mt-8 grid gap-4 sm:grid-cols-2">
              {items.map((item, index) => (
                <motion.article
                  key={item.library_pack_id}
                  layout
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(index * 0.04, 0.24), duration: 0.32 }}
                  className="flex flex-col justify-between rounded-[24px] border border-border-soft bg-cloud p-6 transition-all duration-300 hover:-translate-y-1 hover:border-lavender-deep hover:shadow-[0_20px_44px_-24px_rgba(25,23,31,0.4)]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="rounded-full bg-lilac-mist px-3 py-1 text-[10px] uppercase tracking-[0.14em] text-ink/80">
                        {item.course || "General"}
                      </span>
                      <span className="text-[11px] text-ink/45">{pluralize(item.card_count, "card")}</span>
                    </div>
                    <h2 className="mt-5 font-display text-3xl leading-[1.02] text-ink">{item.title || "Untitled pack"}</h2>
                    <p className="mt-2 line-clamp-2 text-sm leading-6 text-ink/60">{item.description || "No description provided."}</p>
                    {item.topics.length > 0 ? (
                      <div className="mt-4 flex flex-wrap gap-1.5">
                        {item.topics.slice(0, 4).map((t) => (
                          <Pill key={t} tone="outline">
                            {t}
                          </Pill>
                        ))}
                        {item.topics.length > 4 ? <Pill tone="outline">+{item.topics.length - 4}</Pill> : null}
                      </div>
                    ) : null}
                  </div>
                  <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-border-soft pt-4">
                    <Button onClick={() => navigate("library", { libraryId: item.library_pack_id })}>
                      Open pack
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <span className="text-[11px] text-ink/45">Updated {timeAgo(item.updated_at)}</span>
                  </div>
                </motion.article>
              ))}
            </motion.div>
          )}
        </>
      ) : (
        <div className="mt-8">
          {mine.loading ? (
            <ScreenSkeleton rows={3} />
          ) : mine.error ? (
            <Notice tone="error" action={<Button size="sm" variant="secondary" onClick={mine.reload}>Try again</Button>}>
              {mine.error}
            </Notice>
          ) : (mine.data?.submissions.length ?? 0) === 0 ? (
            <EmptyState
              icon={<Send className="h-6 w-6" aria-hidden="true" />}
              title="Nothing published yet."
              body="Pick one of your packs and publish it to the library. It goes live right away."
              action="Publish a pack"
              onAction={() => setSubmitOpen(true)}
              secondaryAction="Go to my packs"
              onSecondaryAction={() => navigate("packs")}
            />
          ) : (
            <ul className="intro-list space-y-3">
              {mine.data?.submissions.map((sub) => (
                <li key={sub.id} className="rounded-2xl border border-border-soft bg-cloud p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm text-ink">Submission {sub.id.slice(0, 8)}</p>
                      <p className="mt-1 text-xs text-ink/50">Sent {timeAgo(sub.created_at)} · {formatShortDate(sub.created_at)}</p>
                    </div>
                    <SubmissionStatusPill status={sub.status} />
                  </div>
                  {sub.note ? <p className="mt-3 text-xs leading-5 text-ink/60">Note: {sub.note}</p> : null}
                  {sub.status === "rejected" && sub.reason ? (
                    <Notice tone="error" className="mt-3">
                      Reason: {sub.reason}
                    </Notice>
                  ) : null}
                  {sub.status === "pending" ? (
                    <p className="mt-3 text-xs text-ink/55">
                      This legacy submission is still pending. Publish your pack again to make it live now.
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <SubmitPackDialog
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        onSubmitted={() => {
          setTab("mine");
          mine.reload();
        }}
      />
    </div>
  );
}

function SubmissionStatusPill({ status }: { status: SubmissionRow["status"] }) {
  const map = {
    pending: { tone: "warning" as const, label: "Publishing" },
    approved: { tone: "success" as const, label: "Published" },
    rejected: { tone: "error" as const, label: "Rejected" },
    withdrawn: { tone: "neutral" as const, label: "Withdrawn" },
  }[status];
  return <Pill tone={map.tone}>{map.label}</Pill>;
}

/* ------------------------------------------------------------------ */
/* Library pack detail (also handles lib:<id> study handoff)            */
/* ------------------------------------------------------------------ */

export function LibraryPackScreen({ libraryId }: { libraryId: string }) {
  const { auth, navigate, params } = useApp();
  const [copied, setCopied] = useState(false);
  const [copying, setCopying] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [reportCard, setReportCard] = useState<{ id: string; question: string; answer: string } | null>(null);
  /** Guest tried an action that needs an account; explains why before prompting. */
  const [signInFor, setSignInFor] = useState<"study" | "copy" | "report" | null>(null);
  const resumed = useRef(false);

  // Guests can read published packs; class stats only exist for signed-in users.
  const detail = useRemote<LibraryDetail>(() => api(`/api/library/${libraryId}`), [libraryId, Boolean(auth)], true);

  // After signing in from a locked action, resume it on the pack they came from.
  useEffect(() => {
    if (!auth || resumed.current) return;
    const intent = params.resumeIntent;
    if (!intent) return;
    if (intent === "study") {
      resumed.current = true;
      navigate("setup", { packId: `lib:${libraryId}` });
      return;
    }
    if (intent === "copy" && detail.data) {
      resumed.current = true;
      void runCopy(detail.data.library_pack_id, setCopying, setCopied);
    }
  }, [auth, params.resumeIntent, libraryId, navigate, detail.data]);

  const askSignIn = (intent: "study" | "copy" | "report") => {
    playUiSound("overlay.expand");
    setSignInFor(intent);
  };

  if (detail.loading) {
    return (
      <div>
        <BackLink onClick={() => navigate("library")}>Back to library</BackLink>
        <ScreenSkeleton rows={2} />
      </div>
    );
  }

  if (detail.error || !detail.data) {
    return (
      <div>
        <BackLink onClick={() => navigate("library")}>Back to library</BackLink>
        <Notice tone="error" action={<Button size="sm" variant="secondary" onClick={detail.reload}>Try again</Button>}>
          {detail.error ?? "Library pack not found."}
        </Notice>
      </div>
    );
  }

  const data = detail.data;
  const pack = data.snapshot.pack;
  const cards = data.snapshot.cards ?? [];
  const textCount = cards.filter((c) => c.type === "text").length;
  const reversibleCount = cards.filter((c) => c.reversible).length;
  const statsByCard = new Map((data.card_stats ?? []).map((s) => [s.card_ref, s]));

  const handleStudy = () => {
    if (!auth) return askSignIn("study");
    navigate("setup", { packId: `lib:${data.library_pack_id}` });
  };

  const handleCopyPublicLink = async () => {
    const ok = await copyToClipboard(publicPackUrl(data.library_pack_id));
    if (!ok) {
      toast({ title: "Copy failed", description: publicPackUrl(data.library_pack_id), tone: "info" });
      return;
    }
    setLinkCopied(true);
    window.setTimeout(() => setLinkCopied(false), 2000);
    toast({
      title: "Public link copied",
      description: "Anyone with the link can study this pack — no sign-up needed.",
      tone: "success",
    });
  };

  const handleCopy = async () => {
    if (!auth) return askSignIn("copy");
    await runCopy(data.library_pack_id, setCopying, setCopied);
  };

  return (
    <div>
      <BackLink onClick={() => navigate("library")}>Back to library</BackLink>

      <div className="grid gap-8 lg:grid-cols-[1fr_340px] lg:items-start">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="lilac">{pack.course || "General"}</Pill>
            <Pill tone="success">Published</Pill>
            <span className="text-xs text-ink/50">
              {pluralize(cards.length, "card")} · published {formatShortDate(data.approved_at)}
            </span>
          </div>
          <h1 className="mt-4 font-display text-5xl leading-[0.95] tracking-[-0.035em] text-ink sm:text-6xl">{pack.title}</h1>
          <p className="mt-4 max-w-xl text-sm leading-6 text-ink/60">{pack.description || "No description provided."}</p>

          <div className="mt-8">
            <Label>Card preview ({cards.length})</Label>
            <ol className="intro-list mt-4 space-y-3">
              {cards.map((card, index) => {
                const stat = statsByCard.get(card.id);
                return (
                <li key={card.id} className="rounded-2xl border border-border-soft bg-cloud p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-lilac-mist text-[11px] tabular-nums text-ink/70">
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm leading-6 text-ink">{card.question}</p>
                        <p className="mt-1.5 text-sm text-ink/75">
                          <span className="text-[11px] uppercase tracking-[0.12em] text-ink/40">Answer </span>
                          {card.answer}
                          {card.alternatives.length > 0 ? (
                            <span className="text-ink/50"> · also {card.alternatives.join("; ")}</span>
                          ) : null}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {card.topic ? <Pill tone="outline">{card.topic}</Pill> : null}
                          {card.source ? <Pill tone="outline">{card.source}</Pill> : null}
                          {card.reversible ? <Pill tone="lilac">Reversible</Pill> : null}
                        </div>
                        {stat && stat.answered_by_me && stat.total >= 5 ? (
                          <div className="mt-2.5 inline-flex flex-wrap items-center gap-1.5 rounded-full border border-lavender/50 bg-lilac-mist/55 px-2.5 py-1 text-[11px] text-ink/70">
                            <Users className="h-3 w-3 text-lavender-deep" aria-hidden="true" />
                            Your class missed this: <span className="font-medium text-ink">{stat.wrong_pct}%</span> got it wrong
                            <span className="text-ink/45">· {pluralize(stat.total, "classmate")}</span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        playUiSound("interaction.tap");
                        if (!auth) {
                          askSignIn("report");
                          return;
                        }
                        setReportCard({ id: card.id, question: card.question, answer: card.answer });
                      }}
                      aria-label={`Report an error in card ${index + 1}`}
                      className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs text-ink/45 transition hover:bg-error/8 hover:text-error"
                    >
                      <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                      Report
                    </button>
                  </div>
                </li>
                );
              })}
            </ol>
          </div>
        </div>

        <aside className="order-first lg:order-none lg:sticky lg:top-24">
          <Surface className="p-6">
            <Label>What you can do</Label>
            <div className="mt-4 grid gap-2.5">
              <Button size="lg" fullWidth onClick={handleStudy} disabled={cards.length === 0}>
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                Study this pack
              </Button>              <Button
                variant="secondary"
                fullWidth
                loading={copying}
                onClick={() => void handleCopy()}
                iconLeft={copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
              >
                {copied ? "Copied to my packs" : auth ? "Copy to my packs" : "Sign in to copy"}
              </Button>
            </div>
            {!auth ? (
              <Notice tone="info" className="mt-4">
                Reading is open to everyone. Studying or copying needs a free account — takes a moment.
              </Notice>
            ) : null}
            <div className="mt-5 border-t border-border-soft pt-4">
              <Label>Share with anyone</Label>
              <p className="mt-2 text-xs leading-5 text-ink/60">
                The public link opens a read-only page. Anyone can study the cards without an account — nothing is saved, synced or
                ranked.
              </p>
              <div className="mt-3 grid gap-2">
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={() => void handleCopyPublicLink()}
                  iconLeft={linkCopied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
                >
                  {linkCopied ? "Public link copied" : "Copy public link"}
                </Button>
                <a
                  href={whatsappPublicPackUrl(pack.title, data.library_pack_id, cards.length)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border-soft bg-cloud px-4 text-sm text-ink transition hover:border-success hover:text-success"
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                  Share on WhatsApp
                </a>
              </div>
            </div>
            <dl className="mt-6 space-y-2.5 border-t border-border-soft pt-4 text-xs text-ink/60">
              <div className="flex justify-between gap-2">
                <dt>Cards</dt>
                <dd className="tabular-nums text-ink">{cards.length}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>Text cards</dt>
                <dd className="tabular-nums text-ink">{textCount}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>Reversible</dt>
                <dd className="tabular-nums text-ink">{reversibleCount}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>Version published</dt>
                <dd className="text-ink">{formatShortDate(data.approved_at)}</dd>
              </div>
            </dl>
            <p className="mt-4 text-[11px] leading-5 text-ink/45">
              The library version is frozen. If the author edits their pack, the copy here stays live until they publish the
              new version.
            </p>
          </Surface>
        </aside>
      </div>

      <ReportDialog
        card={reportCard}
        onClose={() => setReportCard(null)}
      />

      {/* Guest taps Study / Copy / Report: explain why an account is needed, then go to sign-in. */}
      <Dialog
        open={signInFor !== null}
        onClose={() => setSignInFor(null)}
        title={
          signInFor === "study"
            ? "Sign in to study this pack"
            : signInFor === "copy"
              ? "Sign in to copy this pack"
              : "Sign in to report a card"
        }
        description={
          signInFor === "study"
            ? "Studying from the library saves your progress, streaks and mistakes to your account. It takes a moment to sign in or create one."
            : signInFor === "copy"
              ? "Copies live in your own packs, so they need an account to stay synced. Your guest packs stay private on this device."
              : "Reports go to the reviewers, so we need an account to send the result back to you."
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setSignInFor(null)}>
              Keep browsing
            </Button>
            <Button
              onClick={() => {
                const intent = signInFor ?? undefined;
                setSignInFor(null);
                navigate("auth", { authMode: "login", afterSignIn: { screen: "library", libraryId, intent } });
              }}
            >
              Sign in or create account
            </Button>
          </>
        }
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Report a card dialog                                                 */
/* ------------------------------------------------------------------ */

export function ReportDialog({
  card,
  onClose,
}: {
  card: { id: string; question: string; answer: string } | null;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const reset = () => {
    setReason("");
    setNote("");
    setError(null);
    setDone(false);
  };

  if (!card) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (reason.trim().length < 3) {
      setError("Tell us what is wrong in a few words.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await api("/api/reports", { method: "POST", body: { card_ref: card.id, reason: reason.trim(), note: note.trim() } });
      setPending(false);
      setDone(true);
      toast({ title: "Report sent", description: "A reviewer will take a look. Thanks for keeping the library honest.", tone: "success" });
    } catch (err) {
      setPending(false);
      setError(friendly(err));
    }
  };

  return (
    <Dialog
      open
      onClose={() => {
        reset();
        onClose();
      }}
      title={done ? "Report received." : "Report an error"}
      description={done ? "A reviewer will check this card. You can keep studying, nothing is lost." : `Card: "${card.question}"`}
      footer={
        done ? (
          <Button
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Done
          </Button>
        ) : (
          <>
            <Button
              variant="ghost"
              onClick={() => {
                reset();
                onClose();
              }}
            >
              Cancel
            </Button>
            <Button type="submit" form="report-form" loading={pending}>
              Send report
            </Button>
          </>
        )
      }
    >
      {done ? null : (
        <form id="report-form" onSubmit={submit} className="grid gap-4">
          <Field
            label="What is wrong?"
            required
            value={reason}
            onChange={setReason}
            maxLength={120}
            placeholder="e.g. Answer is wrong, typo in question…"
            error={error ?? undefined}
          />
          <Field
            label="Extra details (optional)"
            value={note}
            onChange={setNote}
            maxLength={500}
            multiline
            rows={3}
            placeholder="What should the answer be, and where did you see it?"
          />
        </form>
      )}
    </Dialog>
  );
}
