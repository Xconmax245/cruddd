-- =====================================================================
-- 0009 attempt override RPC + auth trigger hardening
--
-- attempts are append-only for users (no update/delete policy): an attempt
-- is never discarded. The only permitted change is flipping `overridden`
-- from false to true ("I was right"), stored separately from the strict
-- result. This RPC allows exactly that.
-- =====================================================================

create or replace function public.crudd_set_attempt_override(p_attempt_id uuid)
returns public.attempts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.attempts;
begin
  if not public.crudd_is_student() or public.crudd_must_change_password() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  update public.attempts
     set overridden = true
   where id = p_attempt_id
     and user_id = auth.uid()
     and not strict_correct
     and not overridden
  returning * into v_row;
  if not found then
    -- Either missing/not owned, or already strict-correct (cannot override).
    select * into v_row from public.attempts where id = p_attempt_id and user_id = auth.uid();
    if not found then
      raise exception 'Attempt not found.' using errcode = 'P0002';
    end if;
    if v_row.strict_correct then
      raise exception 'A strict-correct attempt cannot be overridden.' using errcode = '22023';
    end if;
  end if;
  return v_row;
end;
$$;

revoke all on function public.crudd_set_attempt_override(uuid) from public, anon;
grant execute on function public.crudd_set_attempt_override(uuid) to authenticated;

-- Users can read only their own review state, but the sync route needs to
-- upsert it; the existing review_state_* policies cover that. Attempts remain
-- insert-only for clients: drop any accidental grant of update/delete.
revoke update, delete on public.attempts from authenticated;
revoke update on public.runs from anon;
