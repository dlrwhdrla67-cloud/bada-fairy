-- 바다요정 조과 지도: 글 저장 표, 열람 규칙, 사진 저장 공간
-- 여러 번 실행해도 괜찮아요. feedback.sql 과 같은 Supabase 프로젝트에서 실행합니다.
--
-- 규칙
--  · 앱은 표를 직접 읽거나 쓰지 못하고, 아래 catch_* 함수로만 오갑니다.
--  · 지도 동그라미(건수·어종)는 누구나. 자세한 글은 회원이 open_until_users 명이 될 때까지 누구나,
--    그 뒤에는 공개 글을 1개 이상 쓴 사람만.
--  · 정확한 좌표는 저장하지 않습니다. 폰에서 약 1km 칸 번호로 바꾼 값만 받습니다.
--  · 신고된 글은 자동으로 가리지 않고, 운영자에게 물어본 뒤 운영자가 정합니다.
--  · 글쓴이를 알 수 있는 값(user_id)은 어떤 함수도 돌려주지 않습니다.

create table if not exists public.catch_settings (
  id               int primary key default 1 check (id = 1),
  open_until_users int not null default 100,  -- 이 회원 수까지는 잠그지 않음
  posts_per_day    int not null default 10    -- 한 사람이 하루에 올릴 수 있는 글
);
alter table public.catch_settings drop column if exists hide_reports; -- 신고가 쌓여도 자동으로 가리지 않음
insert into public.catch_settings (id) values (1) on conflict do nothing;

create table if not exists public.catch_posts (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  posted_day date not null default ((now() at time zone 'Asia/Seoul')::date),
  kind       text not null check (kind in ('catch','none','ask')),       -- 잡았어요 / 꽝이에요 / 질문이에요
  vis        text not null check (vis in ('cell','area','private')),     -- 1km 구역 / 수역 이름만 / 나만 보기
  cy         int,                                                         -- 1km 칸 번호 (위도 / 0.009)
  cx         int,                                                         -- 1km 칸 번호 (경도 / 0.0112)
  area       text not null check (char_length(area) between 1 and 40),    -- 예: 경남 통영시
  caught_at  timestamptz not null,
  fish       text check (char_length(fish) between 1 and 20),
  size_cm    int check (size_cm between 1 and 400),
  cnt        int check (cnt between 1 and 999),
  rig        text check (char_length(rig) <= 100),
  note       text check (char_length(note) <= 500),
  env        jsonb not null default '{}',                                 -- 물때·날씨 원본 값
  score      int check (score between 0 and 100),
  score_ver  text check (char_length(score_ver) <= 20),                   -- 어떤 계산식의 지수인지 (나중에 다시 계산하려고)
  photos     text[] not null default '{}' check (cardinality(photos) <= 3),
  hidden     boolean not null default false,
  check (vis = 'area' or (cy is not null and cx is not null and cy between 3555 and 4444 and cx between 11071 and 11875)),
  check (kind <> 'catch' or fish is not null),
  check (kind <> 'ask' or coalesce(char_length(note), 0) >= 5)
);
create index if not exists catch_posts_when on public.catch_posts (caught_at desc);
create index if not exists catch_posts_cell on public.catch_posts (cy, cx);
create index if not exists catch_posts_photos on public.catch_posts using gin (photos);
-- "꽝이에요"는 한 사람당 하루 1번 (한국 날짜 기준)
create unique index if not exists catch_posts_one_none on public.catch_posts (user_id, posted_day) where kind = 'none';

create table if not exists public.catch_reports (
  post_id    bigint not null references public.catch_posts (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.catch_posts add column if not exists reviewed_at timestamptz; -- 운영자가 신고를 보고 정한 때

-- 운영자: 신고된 글을 숨길지 정하는 사람. 로그인한 뒤 Supabase 에서 직접 넣음
--   insert into public.catch_admins select id from auth.users where id = '운영자 회원 번호';
create table if not exists public.catch_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.catch_admins enable row level security;
revoke all on public.catch_admins from anon, authenticated;

alter table public.catch_settings enable row level security;
alter table public.catch_posts    enable row level security;
alter table public.catch_reports  enable row level security;
revoke all on public.catch_settings, public.catch_posts, public.catch_reports from anon, authenticated;

-- 자세한 글을 볼 수 있는 사람인지
create or replace function public.catch_unlocked() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select count(*) from auth.users) <= (select open_until_users from public.catch_settings)
      or exists (select 1 from public.catch_posts where user_id = auth.uid() and vis <> 'private' and not hidden);
$$;

create or replace function public.catch_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.catch_admins where user_id = auth.uid());
$$;

-- 아직 운영자가 정하지 않은 신고가 있는 글인지 (정한 뒤 새로 들어온 신고는 다시 물어봄)
create or replace function public.catch_pending(p public.catch_posts) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.catch_reports r where r.post_id = p.id and r.created_at > coalesce(p.reviewed_at, '-infinity'));
$$;

create or replace function public.catch_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'unlocked', public.catch_unlocked(),
    'login', auth.uid() is not null,
    'admin', public.catch_is_admin(),
    'reported', case when public.catch_is_admin() then
      (select count(*) from public.catch_posts p where not p.hidden and public.catch_pending(p)) else 0 end,
    'none_today', exists (select 1 from public.catch_posts where user_id = auth.uid() and kind = 'none'
                          and posted_day = (now() at time zone 'Asia/Seoul')::date));
$$;

create or replace function public.catch_key(p public.catch_posts) returns text
language sql immutable set search_path = '' as $$
  select case when p.vis = 'cell' then 'c:' || p.cy || ':' || p.cx else 'a:' || p.area end;
$$;

-- 지도 동그라미: 누구나 볼 수 있는 요약 (칸, 건수, 어종별 건수, 오늘 올라온 글이 있는지)
create or replace function public.catch_summary(p_days int default 7)
returns table (key text, n bigint, blank bigint, ask bigint, fish jsonb, last_at timestamptz, fresh boolean)
language sql stable security definer set search_path = '' as $$
  with v as (
    select public.catch_key(p) as k, p.kind, p.fish, p.caught_at, p.posted_day
    from public.catch_posts p
    where p.vis <> 'private' and not p.hidden
      and p.caught_at > now() - make_interval(days => least(greatest(p_days, 1), 90))
  ), f as (
    select k, jsonb_object_agg(fish, c) as fish
    from (select k, fish, count(*) as c from v where fish is not null group by k, fish) x group by k
  )
  select v.k, count(*), count(*) filter (where kind = 'none'), count(*) filter (where kind = 'ask'),
         coalesce(f.fish, '{}'), max(caught_at),
         bool_or(posted_day = (now() at time zone 'Asia/Seoul')::date)
  from v left join f on f.k = v.k
  group by v.k, f.fish
  limit 5000;
$$;

create or replace function public.catch_json(p public.catch_posts) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'key', public.catch_key(p), 'kind', p.kind, 'vis', p.vis, 'area', p.area,
    'caught_at', p.caught_at, 'fish', p.fish, 'size_cm', p.size_cm, 'cnt', p.cnt, 'rig', p.rig, 'note', p.note,
    'env', p.env, 'score', p.score, 'photos', to_jsonb(p.photos), 'hidden', p.hidden,
    'mine', p.user_id is not distinct from auth.uid());
$$;

-- 한 구역의 자세한 글. 볼 수 없는 사람에게는 아무것도 보내지 않음
create or replace function public.catch_list(p_key text, p_days int default 7) returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select public.catch_json(p) from public.catch_posts p
  where public.catch_unlocked()
    and p.vis <> 'private' and not p.hidden and public.catch_key(p) = p_key
    and p.caught_at > now() - make_interval(days => least(greatest(p_days, 1), 90))
  order by p.caught_at desc limit 50;
$$;

create or replace function public.catch_mine() returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select public.catch_json(p) from public.catch_posts p
  where p.user_id = auth.uid() order by p.caught_at desc limit 200;
$$;

create or replace function public.catch_add(p jsonb) returns bigint
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  e jsonb := coalesce(p->'env', '{}');
  ph text[] := coalesce(array(select jsonb_array_elements_text(coalesce(p->'photos', '[]'))), '{}');
  at timestamptz := (p->>'caught_at')::timestamptz;
  new_id bigint;
begin
  if uid is null then raise exception 'login_required'; end if;
  -- 같은 사람이 동시에 여러 번 눌러도 하루 한도를 넘지 않게
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  if (select count(*) from public.catch_posts where user_id = uid
      and posted_day = (now() at time zone 'Asia/Seoul')::date) >= (select posts_per_day from public.catch_settings) then
    raise exception 'too_many_today';
  end if;
  if at is null or at > now() + interval '10 minutes' or at < now() - interval '3 days' then
    raise exception 'bad_time';
  end if;
  -- 사진은 본인이 방금 올린 파일만 붙일 수 있음
  if exists (select 1 from unnest(ph) x where not exists (
      select 1 from storage.objects o where o.bucket_id = 'catch' and o.name = x and o.owner_id = uid::text)) then
    raise exception 'bad_photo';
  end if;
  insert into public.catch_posts (user_id, kind, vis, cy, cx, area, caught_at, fish, size_cm, cnt, rig, note, env, score, score_ver, photos)
  values (uid, p->>'kind', p->>'vis',
    -- "수역 이름만"이면 칸 번호도 저장하지 않음
    case when p->>'vis' = 'area' then null else (p->>'cy')::int end,
    case when p->>'vis' = 'area' then null else (p->>'cx')::int end,
    btrim(p->>'area'), at,
    case when p->>'kind' = 'catch' then nullif(btrim(p->>'fish'), '') end,
    case when p->>'kind' = 'catch' then (p->>'size_cm')::int end,
    case when p->>'kind' = 'catch' then (p->>'cnt')::int end,
    nullif(btrim(p->>'rig'), ''), nullif(btrim(p->>'note'), ''),
    jsonb_strip_nulls(jsonb_build_object(
      'mul', left(e->>'mul', 10), 'tide', left(e->>'tide', 30), 'sky', left(e->>'sky', 10),
      'ms', left(e->>'ms', 6), 'dir', left(e->>'dir', 4), 'wave', left(e->>'wave', 6), 'wt', left(e->>'wt', 6), 't', left(e->>'t', 6))),
    (p->>'score')::int, p->>'score_ver', ph)
  returning id into new_id;
  return new_id;
exception when unique_violation then
  raise exception 'none_today';
end $$;

-- 내 글 지우기. 지운 글의 사진 이름을 돌려줘서 앱이 파일도 지움
create or replace function public.catch_delete(p_id bigint) returns text[]
language sql volatile security definer set search_path = '' as $$
  delete from public.catch_posts where id = p_id and user_id = auth.uid() returning photos;
$$;

create or replace function public.catch_report(p_id bigint) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'login_required'; end if;
  insert into public.catch_reports (post_id, user_id)
    select id, auth.uid() from public.catch_posts where id = p_id and user_id <> auth.uid() and vis <> 'private'
    on conflict do nothing;
end $$;

-- 운영자용: 신고된 글과 이미 숨긴 글
create or replace function public.catch_reported() returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select public.catch_json(p) || jsonb_build_object('reports', (select count(*) from public.catch_reports r where r.post_id = p.id))
  from public.catch_posts p
  where public.catch_is_admin() and (p.hidden or public.catch_pending(p))
  order by p.hidden, p.created_at desc limit 100;
$$;
-- 운영자용: "이 글을 숨길까요?"에 대한 답
create or replace function public.catch_decide(p_id bigint, p_hide boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.catch_is_admin() then raise exception 'not_admin'; end if;
  update public.catch_posts set hidden = p_hide, reviewed_at = clock_timestamp() where id = p_id;
end $$;

-- 사진 저장 공간: 비공개, 장당 1MB, jpg만
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('catch', 'catch', false, 1048576, array['image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/jpeg'];

create or replace function public.catch_photo_visible(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.catch_posts p where p.photos @> array[p_name]
    and (p.user_id = auth.uid() or (public.catch_is_admin() and (p.hidden or public.catch_pending(p))) or (p.vis <> 'private' and not p.hidden and public.catch_unlocked())));
$$;
-- 무료 저장 공간(1GB)이 한 사람에게 차지 않게: 하루 30장까지
create or replace function public.catch_photo_quota() returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) < 30 from storage.objects
  where bucket_id = 'catch' and owner_id = auth.uid()::text and created_at > now() - interval '1 day';
$$;

drop policy if exists "catch photo read" on storage.objects;
create policy "catch photo read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'catch' and (owner_id = (select auth.uid())::text or public.catch_photo_visible(name)));
drop policy if exists "catch photo add" on storage.objects;
create policy "catch photo add" on storage.objects for insert to authenticated
  with check (bucket_id = 'catch' and owner_id = (select auth.uid())::text and public.catch_photo_quota());
drop policy if exists "catch photo delete" on storage.objects;
create policy "catch photo delete" on storage.objects for delete to authenticated
  using (bucket_id = 'catch' and owner_id = (select auth.uid())::text);

-- 함수 실행 권한: 필요한 것만 열기
revoke execute on function public.catch_unlocked(), public.catch_state(), public.catch_key(public.catch_posts),
  public.catch_summary(int), public.catch_json(public.catch_posts), public.catch_list(text, int), public.catch_mine(),
  public.catch_add(jsonb), public.catch_delete(bigint), public.catch_report(bigint),
  public.catch_is_admin(), public.catch_pending(public.catch_posts), public.catch_reported(), public.catch_decide(bigint, boolean),
  public.catch_photo_visible(text), public.catch_photo_quota() from public, anon, authenticated;
grant execute on function public.catch_state(), public.catch_summary(int), public.catch_list(text, int),
  public.catch_photo_visible(text) to anon, authenticated;
grant execute on function public.catch_mine(), public.catch_add(jsonb), public.catch_delete(bigint),
  public.catch_report(bigint), public.catch_reported(), public.catch_decide(bigint, boolean), public.catch_photo_quota() to authenticated;
