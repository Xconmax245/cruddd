"use client";

import { playUiSound } from "@/components/providers/sensory-provider";

import { useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  Check,
  Copy,
  Image as ImageIcon,
  Layers,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { exportCards, PICTURE_EXCLUDED_NOTICE } from "@/backend/core/paste";
import { useApp } from "@/lib/app-context";
import type { LocalPack } from "@/lib/guest-store";
import { Button, Dialog, EmptyState, Label, toast } from "@/components/ui/primitives";
import { SubmitPackDialog } from "@/components/screens/submit-pack-dialog";
import { formatShortDate, pluralize, timeAgo } from "@/lib/format";
import { MOTION_EASE } from "@/lib/motion";

/** Decorative stacked-card motif used on every pack tile (signature §4.6). */
function PackStack({ tone, hovered, count }: { tone: number; hovered: boolean; count: number }) {
  const tones = [
    "bg-lilac-mist border-lavender/50",
    "bg-lavender/45 border-lavender",
    "bg-cloud border-border-soft",
    "bg-lime/45 border-lime",
  ];
  const reduce = useReducedMotion();
  const spread = hovered && !reduce;
  const layers = Math.min(3, Math.max(1, count));
  return (
    <div className="relative h-16 w-14 shrink-0" aria-hidden="true">
      {Array.from({ length: layers }).map((_, i) => {
        const fromTop = layers - 1 - i;
        return (
          <motion.span
            key={i}
            className={`absolute inset-0 rounded-[10px] border ${tones[(tone + i) % tones.length]}`}
            animate={{
              rotate: spread ? (fromTop === 0 ? -3 : fromTop === 1 ? 6 : -9) : (fromTop === 0 ? 0 : fromTop === 1 ? 3 : -4),
              y: spread ? fromTop * -4 : fromTop * 3,
              x: spread ? (fromTop === 0 ? 0 : fromTop === 1 ? 6 : -5) : fromTop * 2,
            }}
            transition={{ duration: 0.4, ease: MOTION_EASE.spring }}
          />
        );
      })}
      <span className="absolute inset-0 grid place-items-center font-display text-xl text-ink/70">{count}</span>
    </div>
  );
}

export function PacksScreen() {
  const { packs, navigate, deletePack, auth } = useApp();
  const [query, setQuery] = useState("");
  const [courseFilter, setCourseFilter] = useState<string>("all");
  const [confirmDelete, setConfirmDelete] = useState<LocalPack | null>(null);
  const [submitPack, setSubmitPack] = useState<LocalPack | null>(null);
  const [exportedId, setExportedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const courses = useMemo(() => {
    const set = new Set<string>();
    packs.forEach((p) => {
      if (p.course.trim()) set.add(p.course.trim());
    });
    return Array.from(set).sort();
  }, [packs]);

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = packs
    .filter((pack) => (courseFilter === "all" ? true : pack.course.trim() === courseFilter))
    .filter((pack) =>
      normalizedQuery
        ? pack.title.toLowerCase().includes(normalizedQuery) ||
          pack.course.toLowerCase().includes(normalizedQuery) ||
          pack.description.toLowerCase().includes(normalizedQuery) ||
          pack.cards.some((c) => c.question.toLowerCase().includes(normalizedQuery))
        : true,
    )
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const handleExport = async (pack: LocalPack) => {
    const result = exportCards(pack.cards);
    if (result.exportedCount === 0) {
      toast({
        title: "Nothing to export",
        description: result.excludedPictureCount > 0 ? PICTURE_EXCLUDED_NOTICE : "Add a text card first.",
        tone: "info",
      });
      return;
    }
    try {
      await navigator.clipboard.writeText(result.text);
      setExportedId(pack.id);
      window.setTimeout(() => setExportedId(null), 2200);
      toast({
        title: `Copied ${pluralize(result.exportedCount, "text card")}`,
        description: result.excludedPictureCount > 0 ? PICTURE_EXCLUDED_NOTICE : "Ready to paste back into any import box.",
        tone: "success",
      });
    } catch {
      toast({
        title: "Clipboard unavailable",
        description: "Your browser blocked clipboard access. Check permissions and try again.",
        tone: "error",
      });
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Label>{auth ? "Synced to your account" : "Your study material · private to this device"}</Label>
          <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Packs</h1>
          <p className="mt-4 max-w-md text-sm leading-6 text-ink/60">
            {auth
              ? "Everything here is saved to your account when you are online, and kept on this device for offline study."
              : "Stored privately on this device until you sign in. Export any pack as plain text any time."}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => navigate("import")} iconLeft={<Upload className="h-4 w-4" />}>
            Turn notes into cards
          </Button>
          <Button onClick={() => navigate("create")} iconLeft={<Plus className="h-4 w-4" />}>
            New pack
          </Button>
        </div>
      </div>

      {packs.length > 0 ? (
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative w-full max-w-md flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by title, course, or a question"
              aria-label="Search packs"
              className="min-h-12 w-full rounded-xl border border-border-soft bg-cloud pl-10 pr-10 text-sm text-ink outline-none transition placeholder:text-ink/35 focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-ink/45 hover:bg-surface-muted hover:text-ink"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          {courses.length > 0 ? (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by course">
              {["all", ...courses].map((course) => (
                <button
                  key={course}
                  type="button"
                  onClick={() => {
                    if (courseFilter !== course) playUiSound("navigation.tab");
                    setCourseFilter(course);
                  }}
                  aria-pressed={courseFilter === course}
                  className={`min-h-9 rounded-full px-3.5 text-xs transition ${
                    courseFilter === course
                      ? "bg-ink text-cloud"
                      : "border border-border-soft bg-cloud text-ink/60 hover:border-ink/30 hover:text-ink"
                  }`}
                >
                  {course === "all" ? "All courses" : course}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-8">
        {packs.length === 0 ? (
          <EmptyState
            tone="playful"
            icon={<Layers className="h-6 w-6" aria-hidden="true" />}
            title="No packs yet. Rude."
            body="Create a private pack from your notes with ChatGPT or Gemini, or type cards by hand. Guest packs stay on this device, and you can export them as plain text whenever you like."
            action="Create your first pack"
            onAction={() => navigate("create")}
            secondaryAction="Turn notes into cards"
            onSecondaryAction={() => navigate("import")}
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Search className="h-6 w-6" aria-hidden="true" />}
            title="No matching packs."
            body={`Nothing matched "${query.trim() || courseFilter}". Try a shorter search or clear the filters.`}
            action="Clear filters"
            onAction={() => {
              setQuery("");
              setCourseFilter("all");
            }}
          />
        ) : (
          <motion.div layout className="grid gap-4 sm:grid-cols-2">
            {filtered.map((pack, index) => {
              const pictureCount = pack.cards.filter((c) => c.type === "picture").length;
              const reversibleCount = pack.cards.filter((c) => c.reversible).length;
              return (
                <motion.article
                  key={pack.id}
                  layout
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(index * 0.04, 0.24), duration: 0.32, ease: MOTION_EASE.standard }}
                  onMouseEnter={() => setHoveredId(pack.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  className="group flex flex-col justify-between rounded-[24px] border border-border-soft bg-cloud p-6 transition-all duration-300 hover:-translate-y-1 hover:border-lavender-deep hover:shadow-[0_20px_44px_-24px_rgba(25,23,31,0.4)]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-lilac-mist px-3 py-1 text-[10px] uppercase tracking-[0.14em] text-ink/80">
                          {pack.course.trim() || "Uncategorised"}
                        </span>
                        {pictureCount > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2 py-1 text-[10px] text-ink/60">
                            <ImageIcon className="h-3 w-3" aria-hidden="true" /> {pictureCount} picture
                          </span>
                        ) : null}
                      </div>
                      <PackStack tone={index} hovered={hoveredId === pack.id} count={pack.cards.length} />
                    </div>

                    <h2 className="mt-3 pr-2 font-display text-3xl leading-[1.02] text-ink">{pack.title}</h2>
                    <p className="mt-2 line-clamp-2 text-sm leading-6 text-ink/60">
                      {pack.description || "No description yet. Add one so future-you remembers why this pack exists."}
                    </p>
                    <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink/45">
                      <span>{pluralize(pack.cards.length, "card")}</span>
                      {reversibleCount > 0 ? <span>· {reversibleCount} reversible</span> : null}
                      <span>· Updated {timeAgo(pack.updatedAt)}</span>
                      <span className="hidden sm:inline">· {formatShortDate(pack.updatedAt)}</span>
                    </p>
                  </div>

                  <div className="mt-6 border-t border-border-soft pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Button
                        onClick={() => navigate("setup", { packId: pack.id })}
                        disabled={pack.cards.length === 0}
                        iconRight={<ArrowRight className="h-4 w-4" />}
                      >
                        Study
                      </Button>

                      <div className="flex items-center gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon"
                          ariaLabel={`Publish ${pack.title} to library`}
                          onClick={() => setSubmitPack(pack)}
                        >
                          <Send className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          ariaLabel={`Edit ${pack.title}`}
                          onClick={() => navigate("create", { editPackId: pack.id })}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          ariaLabel={`Export ${pack.title}`}
                          disabled={pack.cards.length === 0}
                          onClick={() => void handleExport(pack)}
                        >
                          {exportedId === pack.id ? (
                            <Check className="h-4 w-4 text-success" aria-hidden="true" />
                          ) : (
                            <Copy className="h-4 w-4" aria-hidden="true" />
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          ariaLabel={`Delete ${pack.title}`}
                          onClick={() => setConfirmDelete(pack)}
                        >
                          <Trash2 className="h-4 w-4 text-error/80" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </motion.div>
        )}
      </div>

      <AnimatePresence>
        {confirmDelete ? (
          <Dialog
            open
            onClose={() => setConfirmDelete(null)}
            title="Delete this pack?"
            description={`"${confirmDelete.title}" and its ${pluralize(confirmDelete.cards.length, "card")} will be removed from this device. This cannot be undone.`}
            footer={
              <>
                <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
                  Keep it
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => {
                    deletePack(confirmDelete.id);
                    toast({ title: "Pack deleted", description: `"${confirmDelete.title}" is gone.`, tone: "default" });
                    setConfirmDelete(null);
                  }}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Delete pack
                </Button>
              </>
            }
          >
            <p className="rounded-xl bg-surface-muted px-4 py-3 text-xs leading-5 text-ink/60">
              Tip: export the pack first if you might want the cards back later.
            </p>
          </Dialog>
        ) : null}
      </AnimatePresence>

      <SubmitPackDialog
        open={submitPack !== null}
        pack={submitPack}
        onClose={() => setSubmitPack(null)}
      />
    </div>
  );
}
