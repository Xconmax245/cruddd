"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ImagePlus,
  Trash2,
  Upload,
} from "lucide-react";
import {
  boxFromPoints,
  clampBox,
  compressImageInBrowser,
  isMeaningfulBox,
  PATIENT_IMAGE_WARNING,
  validateImageUpload,
  type FractionBox,
} from "@/backend/core/images";
import { LIMITS } from "@/backend/core/types";
import { useApp } from "@/lib/app-context";
import { makeId, type LocalCard, type LocalMask, type LocalPack } from "@/lib/guest-store";
import { BackLink, Button, Field, Label, Notice, SelectField, Surface, toast } from "@/components/ui/primitives";
import { pluralize } from "@/lib/format";

type DragMode =
  | { kind: "draw"; start: { x: number; y: number } }
  | { kind: "move"; id: string; offset: { x: number; y: number } }
  | null;

function maskFromBox(box: FractionBox, answer: string): LocalMask {
  return { id: makeId("mask"), x: box.x, y: box.y, w: box.w, h: box.h, answer };
}

export function PictureEditorScreen() {
  const { params, packs, savePack, navigate, auth } = useApp();
  const targetPack = params.picturePackId ? packs.find((p) => p.id === params.picturePackId) ?? null : null;

  const [packId, setPackId] = useState<string>(targetPack?.id ?? packs[0]?.id ?? "__new__");
  const [newPackTitle, setNewPackTitle] = useState("");

  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [imageName, setImageName] = useState<string>("picture");
  const [compressing, setCompressing] = useState(false);

  const [question, setQuestion] = useState("What is highlighted?");
  const [fallbackAnswer, setFallbackAnswer] = useState("");
  const [source, setSource] = useState("");
  const [topic, setTopic] = useState("");

  const [masks, setMasks] = useState<LocalMask[]>([]);
  const [selectedMaskId, setSelectedMaskId] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragMode>(null);
  const [draftBox, setDraftBox] = useState<FractionBox | null>(null);
  const [errors, setErrors] = useState<string | null>(null);

  const frameRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const selectedMask = useMemo(() => masks.find((m) => m.id === selectedMaskId) ?? null, [masks, selectedMaskId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.key === "Delete" || event.key === "Backspace") && selectedMaskId) {
        const target = event.target as HTMLElement | null;
        if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
        setMasks((prev) => prev.filter((m) => m.id !== selectedMaskId));
        setSelectedMaskId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedMaskId]);

  const handleFile = async (file: File | null) => {
    setErrors(null);
    if (!file) return;
    const basicError = validateImageUpload(file);
    if (basicError) {
      setErrors(basicError);
      return;
    }
    setCompressing(true);
    try {
      const { blob, width, height } = await compressImageInBrowser(file, { maxBytes: LIMITS.imageBytes });
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Could not read the image."));
        reader.readAsDataURL(blob);
      });
      setImageDataUrl(dataUrl);
      setImageName(file.name.replace(/\.[^.]+$/, "") || "picture");
      if (width > 0 && height > 0) {
        setNatural({ w: width, h: height });
      } else {
        const probe = new window.Image();
        probe.onload = () => setNatural({ w: probe.naturalWidth, h: probe.naturalHeight });
        probe.src = dataUrl;
      }
      setMasks([]);
      setSelectedMaskId(null);
      toast({
        title: "Picture ready",
        description: `${Math.max(1, Math.round(blob.size / 1024))} KB after compression. Now draw the answer boxes.`,
        tone: "success",
      });
    } catch (err) {
      setErrors(err instanceof Error ? err.message : "Could not process that image.");
    } finally {
      setCompressing(false);
    }
  };

  const relPoint = (clientX: number, clientY: number) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)),
    };
  };

  const onPointerDownFrame = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!imageDataUrl) return;
    if (event.target !== event.currentTarget) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const start = relPoint(event.clientX, event.clientY);
    setDrag({ kind: "draw", start });
    setDraftBox({ x: start.x, y: start.y, w: 0, h: 0 });
    setSelectedMaskId(null);
  };

  const onPointerDownMask = (event: React.PointerEvent<HTMLButtonElement>, mask: LocalMask) => {
    event.stopPropagation();
    setSelectedMaskId(mask.id);
    const point = relPoint(event.clientX, event.clientY);
    setDrag({ kind: "move", id: mask.id, offset: { x: point.x - mask.x, y: point.y - mask.y } });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const point = relPoint(event.clientX, event.clientY);
    if (drag.kind === "draw") {
      setDraftBox(boxFromPoints(drag.start, point));
    } else {
      setMasks((prev) =>
        prev.map((m) =>
          m.id === drag.id ? { ...m, ...clampBox({ x: point.x - drag.offset.x, y: point.y - drag.offset.y, w: m.w, h: m.h }) } : m,
        ),
      );
    }
  };

  const onPointerUp = () => {
    if (drag?.kind === "draw" && draftBox) {
      if (isMeaningfulBox(draftBox)) {
        const created = maskFromBox(draftBox, "");
        setMasks((prev) => [...prev, created]);
        setSelectedMaskId(created.id);
      }
      setDraftBox(null);
    }
    setDrag(null);
  };

  const updateMaskAnswer = (id: string, answer: string) => {
    setMasks((prev) => prev.map((m) => (m.id === id ? { ...m, answer } : m)));
  };

  const removeMask = (id: string) => {
    setMasks((prev) => prev.filter((m) => m.id !== id));
    if (selectedMaskId === id) setSelectedMaskId(null);
  };

  const buildCard = (): LocalCard | null => {
    if (!imageDataUrl) {
      setErrors("Choose a picture first.");
      return null;
    }
    if (masks.length === 0) {
      setErrors("Draw at least one answer box on the picture.");
      return null;
    }
    const missingAnswer = masks.find((m) => m.answer.trim().length === 0);
    if (missingAnswer) {
      setErrors("Every box needs an answer. Select the empty box and type its answer.");
      return null;
    }
    if (!question.trim() && !fallbackAnswer.trim()) {
      setErrors("Add a question (or keep the default) so the card has a prompt.");
      return null;
    }
    setErrors(null);
    return {
      id: makeId("card"),
      type: "picture",
      question: question.trim() || "What is highlighted?",
      answer: (fallbackAnswer.trim() || masks[0].answer).slice(0, LIMITS.cardAnswer),
      alternatives: [],
      source: source.trim(),
      topic: topic.trim(),
      reversible: false,
      updatedAt: new Date().toISOString(),
      imageDataUrl,
      imageWidth: natural?.w ?? 0,
      imageHeight: natural?.h ?? 0,
      masks: masks.map((m) => ({ ...m, answer: m.answer.trim() })),
    };
  };

  const handleAttach = () => {
    const card = buildCard();
    if (!card) return;

    const now = card.updatedAt;
    if (packId === "__new__") {
      if (!newPackTitle.trim()) {
        setErrors("Name the new pack so the picture card has a home.");
        return;
      }
      const created: LocalPack = {
        id: makeId("pack"),
        title: newPackTitle.trim(),
        course: "",
        description: "",
        cards: [card],
        updatedAt: now,
      };
      savePack(created);
      toast({ title: `Created "${created.title}"`, description: "Picture card added.", tone: "success" });
      navigate("packs");
      return;
    }
    const target = packs.find((p) => p.id === packId);
    if (!target) {
      setErrors("Pick a pack for this card.");
      return;
    }
    savePack({ ...target, cards: [...target.cards, card], updatedAt: now });
    toast({ title: "Picture card added", description: `Saved into "${target.title}".`, tone: "success" });
    navigate("packs");
  };

  return (
    <div className="max-w-4xl">
      <BackLink onClick={() => navigate("packs")}>Back to packs</BackLink>

      <Label>Picture cards</Label>
      <h1 className="mt-4 font-display text-5xl leading-none tracking-[-0.04em] text-ink sm:text-6xl">Point at the answer.</h1>
      <p className="mt-4 max-w-xl text-sm leading-6 text-ink/60">
        Upload a diagram or image, draw a box around the part you want to ask about, and give each box one answer. During
        study, all boxes hide and the card highlights only the one being asked.
      </p>

      <Notice tone="warning" className="mt-6">
        <span className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          <span>{PATIENT_IMAGE_WARNING}</span>
        </span>
      </Notice>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        {/* ------------------------- Canvas column ------------------------- */}
        <Surface className="p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <Label>Picture</Label>
              <p className="mt-1 text-xs text-ink/55">JPG, PNG or WebP, compressed in your browser to about 200 KB.</p>
            </div>
            <Button variant="secondary" onClick={() => fileRef.current?.click()} loading={compressing} iconLeft={<Upload className="h-4 w-4" />}>
              {imageDataUrl ? "Replace picture" : "Choose picture"}
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => {
                void handleFile(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
          </div>

          {!imageDataUrl ? (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="mt-4 flex min-h-[300px] w-full flex-col items-center justify-center rounded-2xl border border-dashed border-ink/20 bg-surface-muted/40 text-center transition hover:border-lavender-deep hover:bg-lilac-mist/30"
            >
              <span className="grid h-14 w-14 place-items-center rounded-[18px_22px_18px_22px] bg-cloud text-lavender-deep shadow-[0_10px_28px_-14px_rgba(25,23,31,0.3)]">
                <ImagePlus className="h-6 w-6" aria-hidden="true" />
              </span>
              <span className="mt-4 font-display text-2xl text-ink">Drop or choose a picture</span>
              <span className="mt-1 max-w-xs text-xs leading-5 text-ink/50">
                Anatomy diagrams, histology slides, ECG strips, anything that labels a structure.
              </span>
            </button>
          ) : (
            <>
              <p className="mt-4 text-[11px] text-ink/45">
                Drag on the picture to draw a box. Drag a box to move it. Tap a box to type its answer.
              </p>
              <div
                ref={frameRef}
                onPointerDown={onPointerDownFrame}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                className="relative mt-3 w-full touch-none select-none overflow-hidden rounded-2xl border border-border-soft bg-surface-muted"
                style={{ aspectRatio: natural ? `${natural.w} / ${natural.h}` : "4 / 3" }}
                role="application"
                aria-label="Picture with answer boxes. Drag to draw a new box."
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imageDataUrl}
                  alt={imageName}
                  draggable={false}
                  className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                />
                {masks.map((mask, index) => {
                  const active = mask.id === selectedMaskId;
                  const answered = mask.answer.trim().length > 0;
                  return (
                    <button
                      key={mask.id}
                      type="button"
                      onPointerDown={(e) => onPointerDownMask(e, mask)}
                      aria-label={`Box ${index + 1}${answered ? `: ${mask.answer}` : " (no answer yet)"}`}
                      aria-pressed={active}
                      className={`absolute cursor-move touch-none rounded-lg border-2 transition-colors ${
                        active
                          ? "border-lime bg-lime/20"
                          : answered
                            ? "border-lavender-deep bg-lavender/15 hover:bg-lavender/25"
                            : "border-error bg-error/15"
                      }`}
                      style={{ left: `${mask.x * 100}%`, top: `${mask.y * 100}%`, width: `${mask.w * 100}%`, height: `${mask.h * 100}%` }}
                    >
                      <span
                        className={`absolute -left-0.5 -top-0.5 grid h-6 min-w-6 place-items-center rounded-tl-lg rounded-br-lg px-1 text-[11px] tabular-nums ${
                          active ? "bg-lime text-ink" : "bg-lavender-deep text-cloud"
                        }`}
                      >
                        {index + 1}
                      </span>
                      {answered ? (
                        <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-ink/70 px-1.5 py-0.5 text-[10px] text-cloud">
                          {mask.answer}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
                {draftBox ? (
                  <span
                    className="pointer-events-none absolute rounded-lg border-2 border-dashed border-lime bg-lime/15"
                    style={{ left: `${draftBox.x * 100}%`, top: `${draftBox.y * 100}%`, width: `${draftBox.w * 100}%`, height: `${draftBox.h * 100}%` }}
                  />
                ) : null}
              </div>

              {/* Box list */}
              <div className="mt-4">
                <div className="flex items-center justify-between">
                  <Label>{pluralize(masks.length, "box", "boxes")}</Label>
                  <span className="text-[11px] text-ink/45">Answer boxes stay as fractions of the image size.</span>
                </div>
                {masks.length === 0 ? (
                  <p className="mt-2 rounded-xl border border-dashed border-ink/15 px-4 py-4 text-center text-xs leading-5 text-ink/50">
                    No boxes yet. Drag a rectangle around a structure on the picture.
                  </p>
                ) : (
                  <ul className="intro-list mt-2 space-y-2">
                    {masks.map((mask, index) => (
                      <li
                        key={mask.id}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${
                          mask.id === selectedMaskId ? "border-lavender-deep bg-lilac-mist/40" : "border-border-soft bg-cloud"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedMaskId(mask.id)}
                          aria-label={`Select box ${index + 1}`}
                          className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-xs tabular-nums ${
                            mask.id === selectedMaskId ? "bg-lime text-ink" : "bg-lilac-mist text-ink/75"
                          }`}
                        >
                          {index + 1}
                        </button>
                        <input
                          type="text"
                          value={mask.answer}
                          onChange={(e) => updateMaskAnswer(mask.id, e.target.value)}
                          onFocus={() => setSelectedMaskId(mask.id)}
                          maxLength={LIMITS.cardAnswer}
                          placeholder={`Answer for box ${index + 1}`}
                          aria-label={`Answer for box ${index + 1}`}
                          className={`min-h-10 min-w-0 flex-1 rounded-lg border bg-cloud px-3 text-sm text-ink outline-none transition placeholder:text-ink/35 focus:border-lavender-deep focus:ring-4 focus:ring-lilac-mist ${
                            mask.answer.trim().length === 0 ? "border-error/50" : "border-border-soft"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => removeMask(mask.id)}
                          aria-label={`Delete box ${index + 1}`}
                          className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-ink/45 transition hover:bg-error/10 hover:text-error"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {selectedMask ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-ink/50">
                    <Check className="h-3.5 w-3.5 text-lavender-deep" aria-hidden="true" />
                    Box selected. Drag it on the picture to reposition, or press Delete to remove it.
                  </div>
                ) : null}
              </div>
            </>
          )}
        </Surface>

        {/* ------------------------- Form column ------------------------- */}
        <div className="space-y-4">
          <Surface className="p-5 sm:p-6">
            <Label>Card details</Label>
            <div className="mt-4 grid gap-4">
              <Field
                label="Question shown above the picture"
                value={question}
                onChange={setQuestion}
                maxLength={LIMITS.cardQuestion}
                placeholder="What is highlighted?"
              />
              <Field
                label="Overall answer (fallback)"
                value={fallbackAnswer}
                onChange={setFallbackAnswer}
                maxLength={LIMITS.cardAnswer}
                helper="Used when the whole picture is asked without a box. Boxes keep their own answers."
                placeholder="e.g. Anterior view of the heart"
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Source" value={source} onChange={setSource} maxLength={LIMITS.cardSource} placeholder="Lecture 07" />
                <Field label="Topic" value={topic} onChange={setTopic} maxLength={LIMITS.cardTopic} placeholder="Heart" />
              </div>
            </div>
          </Surface>

          <Surface tone="muted" className="p-5 sm:p-6">
            <Label>Add to pack</Label>
            <div className="mt-4 grid gap-4">
              <SelectField
                label="Pack"
                value={packId}
                onChange={setPackId}
                options={[
                  ...(packs.length === 0 ? [{ value: "__new__", label: "Create a new pack" }] : []),
                  ...packs.map((pack) => ({
                    value: pack.id,
                    label: `${pack.title} (${pluralize(pack.cards.length, "card")})`,
                  })),
                  ...(packs.length > 0 ? [{ value: "__new__", label: "Create a new pack…" }] : []),
                ]}
              />
              {packId === "__new__" ? (
                <Field
                  label="New pack title"
                  required
                  value={newPackTitle}
                  onChange={setNewPackTitle}
                  maxLength={LIMITS.packTitle}
                  placeholder="e.g. Histology diagrams"
                />
              ) : null}
            </div>
          </Surface>

          {errors ? <Notice tone="error">{errors}</Notice> : null}

          {auth ? (
            <Notice tone="info">
              Picture cards are stored on this device. Uploading them to your account arrives with the offline sync update.
            </Notice>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => navigate("packs")} iconLeft={<ArrowLeft className="h-4 w-4" />}>
              Cancel
            </Button>
            <Button onClick={handleAttach} disabled={!imageDataUrl || masks.length === 0}>
              Add picture card
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
