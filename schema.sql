-- 까먹지마 (가칭) — 데이터베이스 구조
-- 일의 단위 = 요청. kind: mine(나에게 한 요청) / received(받은 요청) / requested(보낸 요청)

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  raw text,                                   -- 원문 (공유·입력 그대로)
  title text,                                 -- 다음 행동 한 줄 (AI 또는 사람이 정리)
  kind text check (kind in ('mine','received','requested')),
  status text not null default 'inbox'
    check (status in ('inbox','active','done','dropped','someday')),
  arena text,                                 -- 판: 편한가 / 달팩토리 / 플레인에그 / 개인
  person text,                                -- 받은 요청: 요청한 사람 / 보낸 요청: 맡은 사람
  source text not null default 'input'
    check (source in ('input','voice','share','flow','call','claude','mail','notion','recording','slack')),
  due date,                                   -- 마감
  hard_due boolean not null default false,    -- 진짜 마감 여부
  snooze_until date,                          -- "내일로" 눌렀을 때 다시 보일 날
  ai_suggested boolean not null default false,-- AI가 정리한 제안이 채워져 있음
  ai_note text,                               -- AI 메모 (근거, 재촉 문구 등)
  external_id text,                           -- Flow 업무 ID 등 외부 연결 키
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists items_user_external_idx
  on public.items (user_id, external_id) where external_id is not null;
create index if not exists items_user_status_idx on public.items (user_id, status);

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  if new.status = 'done' and (old.status is distinct from 'done') then
    new.done_at = now();
  end if;
  return new;
end $$;

drop trigger if exists items_touch on public.items;
create trigger items_touch before update on public.items
  for each row execute function public.touch_updated_at();

alter table public.items enable row level security;

drop policy if exists "own items" on public.items;
create policy "own items" on public.items
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 받은 요청 그룹 (요청자 그룹 편집용)
create table if not exists public.request_groups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,           -- 화면에 보일 그룹 이름 (예: 대표님)
  match_people text[] not null default '{}',  -- 이 그룹에 묶을 요청자 이름들
  sort int not null default 0
);
alter table public.request_groups enable row level security;
drop policy if exists "own groups" on public.request_groups;
create policy "own groups" on public.request_groups
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 로그인한 사용자에게 표 사용 권한 (행 단위 보안 규칙과 함께 동작)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.items to authenticated;
grant select, insert, update, delete on public.request_groups to authenticated;

-- 사업·프로젝트 (판 › 사업군 › 사업) 과 하위 할 일
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  arena text not null,
  parent_id uuid references public.projects(id) on delete cascade,
  name text not null,
  kind text not null default 'business' check (kind in ('business','tracking','long')),
  status text not null default 'active' check (status in ('active','paused','done')),
  aliases text[] not null default '{}',
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.projects enable row level security;
create policy "own projects" on public.projects for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.projects to authenticated;
alter table public.items add column if not exists project_id uuid references public.projects(id) on delete set null;
alter table public.items add column if not exists parent_id uuid references public.items(id) on delete cascade;

-- v0.5 (2026-12-05): 수신함 확신도 · 보낸 요청 공 위치 · 회사/개인 출퇴근
alter table public.items add column if not exists ai_confidence text check (ai_confidence in ('high','low'));
alter table public.items add column if not exists ai_check text;
alter table public.items add column if not exists ball text check (ball in ('me','them'));
alter table public.items add column if not exists ball_note text;
alter table public.items add column if not exists ball_at timestamptz;

create table if not exists public.work_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  mode text not null check (mode in ('work','side')),
  start_at timestamptz not null default now(),
  end_at timestamptz,
  closed_done int not null default 0,
  closed_moved int not null default 0
);
create index if not exists work_sessions_user_idx on public.work_sessions (user_id, start_at desc);
alter table public.work_sessions enable row level security;
create policy "own sessions" on public.work_sessions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.work_sessions to authenticated;

-- v0.6 (2026-12-24): 오늘 3개. 고른 날짜와 순서만 저장하고, 날짜가 바뀌면 화면에서 저절로 비워진다
alter table public.items add column if not exists picked_on date;
alter table public.items add column if not exists pick_slot smallint check (pick_slot between 1 and 3);
