-- 바다요정 의견 창구 저장 표
-- Supabase 대시보드 > SQL Editor 에 통째로 붙여 넣고 Run 하세요.
-- 규칙: 누구나 "보내기"만 가능, "읽기"는 운영자(대시보드 로그인)만 가능.

create table if not exists public.feedback (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind       text not null check (kind in ('map','app','guide','etc')),
  place      text check (char_length(place) <= 80),
  body       text not null check (char_length(body) between 1 and 1000),
  contact    text check (char_length(contact) <= 80),
  app_ver    text check (char_length(app_ver) <= 20),
  handled    boolean not null default false  -- 확인·반영했으면 운영자가 체크
);

alter table public.feedback enable row level security;

-- 보내기(insert)만 허용. 읽기·수정·삭제 정책은 일부러 만들지 않음 → 앱 키로는 아무도 못 읽음
drop policy if exists "anyone can send feedback" on public.feedback;
create policy "anyone can send feedback"
  on public.feedback for insert
  to anon
  with check (handled = false);

-- 도배 방지: 전체 기준으로 1분에 20건, 하루 500건을 넘으면 거절
create or replace function public.feedback_throttle() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.feedback where created_at > now() - interval '1 minute') >= 20
     or (select count(*) from public.feedback where created_at > now() - interval '1 day') >= 500 then
    raise exception 'too many feedback' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists feedback_throttle on public.feedback;
create trigger feedback_throttle before insert on public.feedback
  for each row execute function public.feedback_throttle();

-- anon 은 표에 넣기만 가능하도록 권한도 좁힘
revoke all on public.feedback from anon, authenticated;
grant insert on public.feedback to anon;
