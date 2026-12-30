-- People sign in to the dashboard with an email and a password. Keys are for agents only.
create table accounts (
  id text primary key,
  email text not null unique check (email = lower(email)),
  name text not null,
  -- Empty until the person has chosen one, through a password link.
  password_hash text,
  notify_email boolean not null default false,
  telegram_chat text,
  created_at timestamptz not null default now()
);

create table account_projects (
  account_id text not null references accounts (id) on delete cascade,
  project_id text not null references projects (id) on delete cascade,
  role text not null check (role in ('owner', 'member')),
  primary key (account_id, project_id)
);

-- Sessions and links are secrets: only their hash is kept.
create table sessions (
  hash text primary key,
  account_id text not null references accounts (id) on delete cascade,
  expires_at timestamptz not null
);

create table password_links (
  hash text primary key,
  account_id text not null references accounts (id) on delete cascade,
  expires_at timestamptz not null
);

create table invitations (
  id text primary key,
  hash text not null unique,
  project_id text not null references projects (id) on delete cascade,
  email text not null check (email = lower(email)),
  expires_at timestamptz not null,
  unique (project_id, email)
);

create table password_attempts (
  email text not null,
  at timestamptz not null default now()
);
create index password_attempts_by_email on password_attempts (email, at);

update access_keys set revoked_at = now() where kind = 'developer' and revoked_at is null;
