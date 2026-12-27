-- =====================================================================
-- 0001 foundation: helpers, enums, shared functions
-- CRUDD Flashcard App — BUILD_DIRECTIVE §8, §9
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type public.user_role as enum ('student', 'reviewer', 'admin');
create type public.card_type as enum ('text', 'picture');
create type public.pack_mode as enum ('normal', 'reverse');
create type public.confidence_level as enum ('sure', 'guessing');
create type public.submission_status as enum ('pending', 'approved', 'rejected', 'withdrawn');
create type public.report_status as enum ('open', 'resolved', 'dismissed');

-- ---------------------------------------------------------------------
-- updated_at trigger
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  if new.updated_at is null then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Lagos (Africa/Lagos, WAT = UTC+1, no DST) calendar helpers.
-- BUILD_DIRECTIVE §6: streak calendar and spaced review use Lagos dates.
-- ---------------------------------------------------------------------
create or replace function public.lagos_date(p_instant timestamptz)
returns date
language sql
immutable
parallel safe
as $$
  select ((p_instant at time zone 'UTC') + interval '1 hour')::date;
$$;

create or replace function public.lagos_day_start(p_day date)
returns timestamptz
language sql
immutable
parallel safe
as $$
  select (p_day::timestamp - interval '1 hour') at time zone 'UTC';
$$;

-- ---------------------------------------------------------------------
-- Strict answer grading mirrored from src/backend/core/grade.ts.
-- Used by triggers so strict_correct cannot be forged for library cards.
-- Rules: NFKC, strip invisible chars, unify quotes, lowercase, collapse
-- whitespace, drop trailing . , ; : ! ? ; exact match vs answer or alt.
-- ---------------------------------------------------------------------
create or replace function public.crudd_norm_answer(p_input text)
returns text
language plpgsql
immutable
parallel safe
as $$
declare
  s text := coalesce(p_input, '');
  prev text;
begin
  s := normalize(s, NFKC);
  -- Zero-width / soft-hyphen / BOM characters.
  s := regexp_replace(s, '[\u200B-\u200D\u2060\uFEFF\u00AD]', '', 'g');
  -- Unify single quotes and primes to ASCII apostrophe (9 characters).
  s := translate(s, U&'\2018\2019\201A\201B\2032\02BC\0060\00B4\FF07', repeat(chr(39), 9));
  -- Unify double quotes and guillemets (8 characters).
  s := translate(s, U&'\201C\201D\201E\201F\2033\00AB\00BB\FF02', repeat(chr(34), 8));
  -- Unify dashes to hyphen-minus (10 characters).
  s := translate(s, U&'\2010\2011\2012\2013\2014\2015\2212\FE58\FE63\FF0D', repeat('-', 10));
  -- Unify Unicode spaces (NBSP, figure, thin, ideographic) to plain spaces.
  s := translate(s, U&'\00A0\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\202F\205F\3000', repeat(' ', 15));
  s := lower(s);
  s := regexp_replace(s, '[[:space:]]+', ' ', 'g');
  s := btrim(s);
  loop
    prev := s;
    s := regexp_replace(s, '[[:space:].;:!?,]+$', '');
    exit when s = prev;
  end loop;
  return btrim(s);
end;
$$;

create or replace function public.crudd_grade(p_typed text, p_answer text, p_alternatives text[])
returns boolean
language plpgsql
immutable
parallel safe
as $$
declare
  candidate text := public.crudd_norm_answer(p_typed);
  accepted text;
  alt text;
begin
  if candidate = '' then
    return false;
  end if;
  accepted := public.crudd_norm_answer(p_answer);
  if accepted <> '' and candidate = accepted then
    return true;
  end if;
  foreach alt in array coalesce(p_alternatives, array[]::text[]) loop
    accepted := public.crudd_norm_answer(alt);
    if accepted <> '' and candidate = accepted then
      return true;
    end if;
  end loop;
  return false;
end;
$$;

-- ---------------------------------------------------------------------
-- Random tokens: unguessable challenge codes and temporary passwords.
-- Uses pgcrypto's gen_random_bytes (never random()). 128 bits of entropy.
-- ---------------------------------------------------------------------
create or replace function public.crudd_random_token(p_bytes integer default 16)
returns text
language sql
volatile
as $$
  select translate(
    rtrim(encode(extensions.gen_random_bytes(greatest(8, least(p_bytes, 48))), 'base64'), '='),
    '+/', '-_'
  );
$$;
