-- =====================================================================
-- 0013 "Your class missed this" library card totals
--
-- Aggregated per-card attempt totals for approved library snapshots.
-- Rules:
--  * Totals only, never identities.
--  * One vote per person per card (their first attempt), so repeat retries
--    do not skew the class percentage.
--  * Only returned once at least 5 distinct people have answered the card.
--  * Callers only receive refs that exist in a currently published,
--    non-hidden library version, and only signed-in active students.
-- =====================================================================

create index if not exists attempts_card_ref_idx
  on public.attempts (card_ref, user_id, answered_at);

create or replace function public.crudd_library_card_stats(p_refs text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not public.crudd_is_student() or public.crudd_must_change_password() then
    raise exception 'Sign in to view class totals.' using errcode = '42501';
  end if;

  if p_refs is null or array_length(p_refs, 1) is null then
    return '[]'::jsonb;
  end if;
  if array_length(p_refs, 1) > 500 then
    raise exception 'Too many card references.' using errcode = '22023';
  end if;

  with requested as (
    select distinct ref
    from unnest(p_refs) as ref
    where ref is not null
  ),
  valid_refs as (
    select distinct (card ->> 'id') as card_ref
    from public.library_packs lp
    join public.library_versions lv on lv.id = lp.current_version_id
    cross join lateral jsonb_array_elements(coalesce(lv.snapshot -> 'cards', '[]'::jsonb)) as card
    where not lp.hidden
      and (card ->> 'id') in (select ref from requested)
  ),
  first_per_person as (
    select distinct on (a.card_ref, a.user_id)
      a.card_ref,
      a.user_id,
      (a.strict_correct or a.overridden) as correct
    from public.attempts a
    join valid_refs vr on vr.card_ref = a.card_ref
    order by a.card_ref, a.user_id, a.answered_at asc, a.created_at asc
  ),
  totals as (
    select
      card_ref,
      count(*)::int as total,
      (count(*) filter (where not correct))::int as wrong
    from first_per_person
    group by card_ref
    having count(*) >= 5
  ),
  mine as (
    select distinct a.card_ref
    from public.attempts a
    join valid_refs vr on vr.card_ref = a.card_ref
    where a.user_id = auth.uid()
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'card_ref', totals.card_ref,
        'total', totals.total,
        'wrong', totals.wrong,
        'wrong_pct', round(totals.wrong::numeric * 100 / totals.total)::int,
        'answered_by_me', (mine.card_ref is not null)
      )
      order by totals.card_ref
    ),
    '[]'::jsonb
  )
  into v_result
  from totals
  left join mine on mine.card_ref = totals.card_ref;

  return v_result;
end;
$$;

revoke all on function public.crudd_library_card_stats(text[]) from public, anon;
grant execute on function public.crudd_library_card_stats(text[]) to authenticated;
