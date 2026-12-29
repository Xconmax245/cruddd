-- =====================================================================
-- 0014 feedback ratings and guest submissions
-- First-run rating pop-up: feedback keeps the existing message field but
-- adds an optional 1-10 rating. A row needs a rating or a message (or
-- both). Guests submit through a rate-limited server route with
-- user_id = null; signed-in rows keep their owner.
-- =====================================================================

alter table public.feedback alter column user_id drop not null;
alter table public.feedback alter column message drop not null;

alter table public.feedback
  add column if not exists rating integer;

alter table public.feedback drop constraint if exists feedback_message_check;
alter table public.feedback
  add constraint feedback_message_check
  check (message is null or char_length(btrim(message)) between 5 and 2000);

alter table public.feedback drop constraint if exists feedback_rating_check;
alter table public.feedback
  add constraint feedback_rating_check
  check (rating is null or rating between 1 and 10);

alter table public.feedback drop constraint if exists feedback_rating_or_message_check;
alter table public.feedback
  add constraint feedback_rating_or_message_check
  check (rating is not null or (message is not null and char_length(btrim(message)) >= 5));

create index if not exists feedback_rating_created_idx
  on public.feedback (created_at desc)
  where rating is not null;
