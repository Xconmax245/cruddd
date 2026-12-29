import Link from "next/link";
import { APP_NAME } from "@/lib/brand";
import { DisplayHeading, Label } from "@/components/ui/primitives";

export default function PublicPackNotFound() {
  return (
    <main className="relative min-h-dvh overflow-hidden bg-cloud">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-lilac-mist/80"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-8 top-24 h-3.5 w-3.5 rounded-full bg-lime"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-16 -left-16 h-48 w-48 rounded-[56px] bg-lavender/20"
      />

      <div className="screen-intro relative">
        <div className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-5 pb-[max(3rem,var(--safe-bottom))] pt-[max(3rem,var(--safe-top))]">
          <Label>{APP_NAME} · Public pack link</Label>
          <DisplayHeading size="lg" className="mt-4">
            Pack not found.
          </DisplayHeading>
          <p className="mt-4 max-w-md text-sm leading-6 text-ink/60">
            This link is invalid, the pack was hidden, or it is not approved for public study anymore. Ask whoever shared it for a
            fresh link.
          </p>
          <div className="mt-7 flex flex-wrap gap-2.5">
            <Link
              href="/"
              className="inline-flex min-h-12 shrink-0 select-none items-center justify-center gap-2 rounded-[14px] bg-ink px-5 text-[15px] font-medium text-cloud shadow-[0_10px_24px_-14px_rgba(25,23,31,0.55)] transition-colors duration-200 hover:bg-ink/88 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender-deep motion-reduce:active:scale-100"
            >
              Open {APP_NAME}
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
