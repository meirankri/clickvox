create table projects (
  id text primary key,
  name text not null,
  public_key text not null,
  created_at timestamptz not null default now()
);

create table access_keys (
  id text primary key,
  hash text not null unique,
  kind text not null check (kind in ('developer', 'agent')),
  name text not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table access_key_projects (
  access_key_id text not null references access_keys (id) on delete cascade,
  project_id text not null references projects (id) on delete cascade,
  primary key (access_key_id, project_id)
);

create table feedbacks (
  project_id text not null references projects (id) on delete cascade,
  id text not null,
  reporter_id text not null,
  status text not null,
  version integer not null,
  document jsonb not null,
  created_at timestamptz not null,
  primary key (project_id, id)
);
create index feedbacks_by_date on feedbacks (project_id, created_at desc);

create table trace_events (
  seq bigint generated always as identity primary key,
  project_id text not null,
  feedback_id text not null,
  event jsonb not null,
  foreign key (project_id, feedback_id) references feedbacks (project_id, id) on delete cascade
);
create index trace_events_by_feedback on trace_events (project_id, feedback_id, seq);

-- Second lock: even a query that forgot its "where project_id" only sees the current project.
-- Without a current project, it sees nothing.
alter table feedbacks enable row level security;
alter table feedbacks force row level security;
create policy one_project on feedbacks
  using (project_id = current_setting('clickvox.project_id', true))
  with check (project_id = current_setting('clickvox.project_id', true));

alter table trace_events enable row level security;
alter table trace_events force row level security;
create policy one_project on trace_events
  using (project_id = current_setting('clickvox.project_id', true))
  with check (project_id = current_setting('clickvox.project_id', true));
