-- Paste this entire file into Supabase -> SQL Editor -> Run

create table if not exists public.attempts (
  id uuid primary key,
  paper_id text not null,
  paper_title text not null,
  day_number integer not null default 1,
  exam_type text not null default 'TS EAMCET',
  student_name text not null default 'Student',
  shift_label text not null,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  duration_minutes integer not null default 60,
  time_taken_sec integer not null default 0,
  status text not null default 'in_progress',
  auto_submit_reason text,
  score numeric not null default 0,
  max_score numeric not null default 0,
  right_count integer not null default 0,
  wrong_count integer not null default 0,
  unattempted_count integer not null default 0,
  true_score numeric not null default 0,
  lucky_score numeric not null default 0,
  simulated_mains_score numeric not null default 0,
  violation_count integer not null default 0,
  answers_json jsonb,
  analytics_json jsonb
);

create table if not exists public.violations (
  id bigserial primary key,
  attempt_id uuid not null references public.attempts(id) on delete cascade,
  type text not null,
  detail text,
  question_no integer,
  occurred_at timestamptz not null default now()
);

create index if not exists idx_attempts_started_at on public.attempts(started_at desc);
create index if not exists idx_attempts_paper_id on public.attempts(paper_id);
create index if not exists idx_violations_attempt_id on public.violations(attempt_id);

-- Lock down direct public access; Netlify Functions use the Service Role Key
alter table public.attempts enable row level security;
alter table public.violations enable row level security;
