-- =====================================================================
-- 0011 sentence-aware grading (owner request, 2026-12-30)
--
-- AI-written answers are sometimes a full sentence while students type the
-- traditional short answer (or paste the sentence when the card holds the
-- short answer). When one side has at least 3 words and the other is a
-- meaningful whole-word phrase (4+ chars, not a common stopword) inside it,
-- accept the answer. Numbers and meaningful symbols still require an exact
-- match. Mirrors src/backend/core/grade.ts.
-- =====================================================================

create or replace function public.crudd_sentence_match(p_candidate text, p_target text)
returns boolean
language plpgsql
immutable
parallel safe
as $$
declare
  shorter text;
  longer text;
  v_short_words text[];
  v_long_words text[];
begin
  if p_candidate = '' or p_target = '' or p_candidate = p_target then
    return false;
  end if;
  -- Keep numbers and meaningful symbols (Na+, Cl-, pH 7.4) exact.
  if p_candidate ~ '[0-9+-]' or p_target ~ '[0-9+-]' then
    return false;
  end if;

  shorter := regexp_replace(regexp_replace(
    case when char_length(p_candidate) <= char_length(p_target) then p_candidate else p_target end,
    '[^a-z'' ]+', ' ', 'g'), '[[:space:]]+', ' ', 'g');
  longer := regexp_replace(regexp_replace(
    case when char_length(p_candidate) <= char_length(p_target) then p_target else p_candidate end,
    '[^a-z'' ]+', ' ', 'g'), '[[:space:]]+', ' ', 'g');
  shorter := btrim(shorter);
  longer := btrim(longer);
  if shorter = '' or longer = '' then
    return false;
  end if;
  if char_length(shorter) < 4 then
    return false;
  end if;

  v_short_words := regexp_split_to_array(shorter, ' ');
  if array_length(v_short_words, 1) = 1 and shorter = any(array[
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'are', 'was', 'were',
    'has', 'have', 'had', 'not', 'but', 'you', 'your', 'can', 'may', 'also', 'which',
    'what', 'when', 'where', 'who', 'how', 'all', 'any', 'each', 'more', 'most', 'some',
    'such', 'than', 'then', 'they', 'them', 'their', 'there', 'these', 'those', 'will',
    'would', 'should', 'could', 'about', 'after', 'before', 'between', 'during', 'under',
    'over', 'only', 'very', 'just', 'like', 'used', 'using', 'called', 'known', 'its',
    'it''s', 'is', 'of', 'to', 'in', 'on', 'at', 'by', 'as', 'or', 'if', 'be', 'do',
    'does', 'did', 'an', 'a'
  ]) then
    return false;
  end if;

  v_long_words := regexp_split_to_array(longer, ' ');
  if array_length(v_long_words, 1) < 3 then
    return false;
  end if;

  return position(' ' || shorter || ' ' in ' ' || longer || ' ') > 0;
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
  if accepted <> '' and (
    candidate = accepted
    or public.crudd_close_match(candidate, accepted)
    or public.crudd_sentence_match(candidate, accepted)
  ) then
    return true;
  end if;
  foreach alt in array coalesce(p_alternatives, array[]::text[]) loop
    accepted := public.crudd_norm_answer(alt);
    if accepted <> '' and (
      candidate = accepted
      or public.crudd_close_match(candidate, accepted)
      or public.crudd_sentence_match(candidate, accepted)
    ) then
      return true;
    end if;
  end loop;
  return false;
end;
$$;
