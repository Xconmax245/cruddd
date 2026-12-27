-- =====================================================================
-- 0010 typo-tolerant grading (owner request, 2026-12-27)
--
-- Extends the shared grading rule in 0001_foundation.sql so small typos are
-- forgiven when at least 94% of the normalised answer matches (Levenshtein
-- similarity), and clear single-word variants such as ulna/ulnar or
-- nephron/nephrons are accepted. Symbols, numbers and dangerous near-misses
-- (ileum/ilium, median/medial, abductor/adductor, car/card) stay strict.
--
-- Mirrors src/backend/core/grade.ts.
-- =====================================================================

create or replace function public.crudd_levenshtein(p_a text, p_b text)
returns integer
language plpgsql
immutable
parallel safe
as $$
declare
  a text := coalesce(p_a, '');
  b text := coalesce(p_b, '');
  la integer := char_length(a);
  lb integer := char_length(b);
  prev integer[];
  cur integer[];
  i integer;
  j integer;
  cost integer;
begin
  if a = b then return 0; end if;
  if la = 0 then return lb; end if;
  if lb = 0 then return la; end if;

  prev := array(select generate_series(0, lb));
  for i in 1..la loop
    cur := array_fill(0, array[lb + 1]);
    cur[1] := i;
    for j in 1..lb loop
      if substr(a, i, 1) = substr(b, j, 1) then
        cost := 0;
      else
        cost := 1;
      end if;
      cur[j + 1] := least(cur[j] + 1, prev[j + 1] + 1, prev[j] + cost);
    end loop;
    prev := cur;
  end loop;
  return prev[lb + 1];
end;
$$;

create or replace function public.crudd_close_match(p_candidate text, p_target text)
returns boolean
language plpgsql
immutable
parallel safe
as $$
declare
  v_longer integer;
  v_shorter text;
  v_long_word text;
begin
  if p_candidate = '' or p_target = '' then
    return false;
  end if;
  -- Only plain letter answers (with spaces/apostrophes) are fuzzed. Numbers
  -- and meaningful symbols (Na+, Ca2+, Cl-, pH 7.4) must match exactly.
  if p_candidate !~ '^[a-z'' ]+$' or p_target !~ '^[a-z'' ]+$' then
    return false;
  end if;

  v_longer := greatest(char_length(p_candidate), char_length(p_target));
  if public.crudd_levenshtein(p_candidate, p_target) * 100 <= v_longer * 6 then
    return true;
  end if;

  -- Single-word variants (ulna/ulnar, nephron/nephrons): shorter word is a
  -- prefix, at least 4 letters and at least 75% of the longer word.
  if p_candidate ~ '^[a-z]+$' and p_target ~ '^[a-z]+$' then
    if char_length(p_candidate) <= char_length(p_target) then
      v_shorter := p_candidate;
      v_long_word := p_target;
    else
      v_shorter := p_target;
      v_long_word := p_candidate;
    end if;
    if char_length(v_shorter) >= 4
       and char_length(v_shorter) * 4 >= char_length(v_long_word) * 3
       and left(v_long_word, char_length(v_shorter)) = v_shorter then
      return true;
    end if;
  end if;

  return false;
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
  if accepted <> '' and (candidate = accepted or public.crudd_close_match(candidate, accepted)) then
    return true;
  end if;
  foreach alt in array coalesce(p_alternatives, array[]::text[]) loop
    accepted := public.crudd_norm_answer(alt);
    if accepted <> '' and (candidate = accepted or public.crudd_close_match(candidate, accepted)) then
      return true;
    end if;
  end loop;
  return false;
end;
$$;
