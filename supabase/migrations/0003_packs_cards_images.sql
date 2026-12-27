-- =====================================================================
-- 0003 private packs, cards, images, image masks
-- BUILD_DIRECTIVE §4 (packs & cards, limits), §8 (data model), §9 (RLS)
-- =====================================================================

create table public.packs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  course text not null default '' check (char_length(course) <= 120),
  description text not null default '' check (char_length(description) <= 500),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index packs_owner_idx on public.packs (owner_id) where deleted_at is null;
create index packs_owner_updated_idx on public.packs (owner_id, updated_at desc) where deleted_at is null;

create table public.images (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  path text not null unique,
  width integer not null check (width between 1 and 20000),
  height integer not null check (height between 1 and 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Storage path must live under the owner's folder: "<owner_id>/<image_id>.<ext>".
  constraint images_path_owned check (path like (owner_id::text || '/%'))
);

create index images_owner_idx on public.images (owner_id);

create table public.cards (
  id uuid primary key default gen_random_uuid(),
  pack_id uuid not null references public.packs (id) on delete cascade,
  type public.card_type not null default 'text',
  question text not null check (char_length(question) <= 500),
  answer text not null check (char_length(answer) <= 120),
  alternatives text[] not null default '{}'
    check (cardinality(alternatives) <= 10 and array_position(alternatives, null) is null),
  source text not null default '' check (char_length(source) <= 200),
  topic text not null default '' check (char_length(topic) <= 80),
  reversible boolean not null default false,
  image_id uuid references public.images (id) on delete restrict,
  position integer not null default 0 check (position >= 0),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- Text cards need a question and answer.
  constraint cards_text_required check (
    type = 'picture' or (char_length(btrim(question)) > 0 and char_length(btrim(answer)) > 0)
  ),
  -- Picture cards must reference an image and cannot be reversible.
  constraint cards_picture_image check (type <> 'picture' or image_id is not null),
  constraint cards_picture_not_reversible check (not (type = 'picture' and reversible)),
  -- Never allow "|" inside field text: it breaks export/import round-trips.
  constraint cards_no_pipe check (
    position('|' in question) = 0
    and position('|' in answer) = 0
    and position('|' in source) = 0
    and position('|' in topic) = 0
  )
);

create index cards_pack_idx on public.cards (pack_id, position) where deleted_at is null;
create index cards_image_idx on public.cards (image_id) where image_id is not null;
create index cards_updated_idx on public.cards (updated_at);

create table public.image_masks (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards (id) on delete cascade,
  x numeric(6, 4) not null check (x >= 0 and x <= 1),
  y numeric(6, 4) not null check (y >= 0 and y <= 1),
  w numeric(6, 4) not null check (w > 0 and w <= 1),
  h numeric(6, 4) not null check (h > 0 and h <= 1),
  -- One answer per box (BUILD_DIRECTIVE §4). Every box carries a non-blank answer.
  answer text not null check (char_length(btrim(answer)) between 1 and 120),
  position integer not null default 0 check (position >= 0),
  constraint image_masks_inside check (x + w <= 1.0001 and y + h <= 1.0001)
);

create index image_masks_card_idx on public.image_masks (card_id, position);

create trigger packs_set_updated_at before update on public.packs
  for each row execute function public.set_updated_at();
create trigger cards_set_updated_at before update on public.cards
  for each row execute function public.set_updated_at();
create trigger images_set_updated_at before update on public.images
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Pack ownership helper (SECURITY DEFINER avoids recursive RLS on cards).
-- ---------------------------------------------------------------------
create or replace function public.crudd_owns_pack(p_pack_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.packs pk
    join public.profiles pr on pr.id = pk.owner_id
    where pk.id = p_pack_id
      and pk.owner_id = auth.uid()
      and pk.deleted_at is null
      and not pr.disabled
      and not pr.must_change_password
  );
$$;

create or replace function public.crudd_owns_card(p_card_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.cards c
    join public.packs pk on pk.id = c.pack_id
    where c.id = p_card_id
      and c.deleted_at is null
      and public.crudd_owns_pack(pk.id)
  );
$$;

-- ---------------------------------------------------------------------
-- Enforce the 500-cards-per-pack limit on insert/reactivation.
-- ---------------------------------------------------------------------
create or replace function public.crudd_cards_limit_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if new.deleted_at is null and (tg_op = 'INSERT' or old.deleted_at is not null) then
    select count(*) into v_count
    from public.cards
    where pack_id = new.pack_id and deleted_at is null and id <> new.id;
    if v_count >= 500 then
      raise exception 'A pack can hold at most 500 cards.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger cards_limit_guard
  before insert or update on public.cards
  for each row execute function public.crudd_cards_limit_guard();

-- ---------------------------------------------------------------------
-- Image ownership guard: a card may only reference an image owned by
-- the pack owner.
-- ---------------------------------------------------------------------
create or replace function public.crudd_cards_image_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_image_owner uuid;
begin
  if new.image_id is not null then
    select owner_id into v_owner from public.packs where id = new.pack_id;
    select owner_id into v_image_owner from public.images where id = new.image_id;
    if v_image_owner is null or v_image_owner <> v_owner then
      raise exception 'Card image must belong to the pack owner.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger cards_image_guard
  before insert or update of image_id, pack_id on public.cards
  for each row execute function public.crudd_cards_image_guard();

revoke all on function public.crudd_cards_limit_guard() from public, anon, authenticated;
revoke all on function public.crudd_cards_image_guard() from public, anon, authenticated;
grant execute on function public.crudd_owns_pack(uuid) to authenticated;
grant execute on function public.crudd_owns_card(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- RLS: owners only for private data. Disabled accounts and accounts with
-- a pending password change cannot read or write via RLS either.
-- ---------------------------------------------------------------------
alter table public.packs enable row level security;
alter table public.packs force row level security;
alter table public.cards enable row level security;
alter table public.cards force row level security;
alter table public.images enable row level security;
alter table public.images force row level security;
alter table public.image_masks enable row level security;
alter table public.image_masks force row level security;

create policy packs_select_own on public.packs
  for select to authenticated
  using (owner_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

create policy packs_insert_own on public.packs
  for insert to authenticated
  with check (owner_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

create policy packs_update_own on public.packs
  for update to authenticated
  using (owner_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password())
  with check (owner_id = auth.uid());

create policy packs_delete_own on public.packs
  for delete to authenticated
  using (owner_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

create policy cards_select_own on public.cards
  for select to authenticated
  using (public.crudd_owns_pack(pack_id));

create policy cards_insert_own on public.cards
  for insert to authenticated
  with check (public.crudd_owns_pack(pack_id));

create policy cards_update_own on public.cards
  for update to authenticated
  using (public.crudd_owns_pack(pack_id))
  with check (public.crudd_owns_pack(pack_id));

create policy cards_delete_own on public.cards
  for delete to authenticated
  using (public.crudd_owns_pack(pack_id));

create policy images_select_own on public.images
  for select to authenticated
  using (owner_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

create policy images_insert_own on public.images
  for insert to authenticated
  with check (owner_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

create policy images_update_own on public.images
  for update to authenticated
  using (owner_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password())
  with check (owner_id = auth.uid());

create policy images_delete_own on public.images
  for delete to authenticated
  using (owner_id = auth.uid() and public.crudd_is_active() and not public.crudd_must_change_password());

create policy image_masks_select_own on public.image_masks
  for select to authenticated
  using (public.crudd_owns_card(card_id));

create policy image_masks_insert_own on public.image_masks
  for insert to authenticated
  with check (public.crudd_owns_card(card_id));

create policy image_masks_update_own on public.image_masks
  for update to authenticated
  using (public.crudd_owns_card(card_id))
  with check (public.crudd_owns_card(card_id));

create policy image_masks_delete_own on public.image_masks
  for delete to authenticated
  using (public.crudd_owns_card(card_id));

-- Table privileges (RLS still applies on top).
grant select, insert, update, delete on public.packs to authenticated;
grant select, insert, update, delete on public.cards to authenticated;
grant select, insert, update, delete on public.images to authenticated;
grant select, insert, update, delete on public.image_masks to authenticated;
revoke all on public.packs, public.cards, public.images, public.image_masks from anon;
