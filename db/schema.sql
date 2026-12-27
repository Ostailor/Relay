-- All times exposed to clients use epoch milliseconds. Double precision is exact
-- for integer millisecond values within JavaScript's date range.
CREATE TABLE IF NOT EXISTS relay_users (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name text NOT NULL,
  password_hash text
);
CREATE UNIQUE INDEX IF NOT EXISTS relay_user_login ON relay_users(lower(name));

CREATE TABLE IF NOT EXISTS relay_sessions (
  digest text PRIMARY KEY,
  user_id text NOT NULL REFERENCES relay_users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS relay_workspaces (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS relay_members (
  user_id text REFERENCES relay_users ON DELETE CASCADE,
  workspace_id text REFERENCES relay_workspaces ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('member', 'owner')),
  PRIMARY KEY (user_id, workspace_id)
);
CREATE INDEX IF NOT EXISTS relay_members_workspace ON relay_members(workspace_id);
CREATE TABLE IF NOT EXISTS relay_invites (
  digest text PRIMARY KEY,
  workspace_id text REFERENCES relay_workspaces ON DELETE CASCADE NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS relay_projects (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  workspace_id text NOT NULL REFERENCES relay_workspaces ON DELETE CASCADE,
  name text NOT NULL,
  project_key text NOT NULL UNIQUE,
  status_public boolean NOT NULL DEFAULT false,
  demo boolean NOT NULL DEFAULT false,
  revision bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS relay_projects_workspace ON relay_projects(workspace_id);
CREATE TABLE IF NOT EXISTS relay_events (
  project_id text REFERENCES relay_projects ON DELETE CASCADE,
  id uuid,
  occurred double precision NOT NULL,
  environment text NOT NULL,
  release text NOT NULL,
  fingerprint text,
  duration double precision,
  status integer,
  payload jsonb NOT NULL,
  PRIMARY KEY (project_id, id)
);
CREATE INDEX IF NOT EXISTS relay_events_time ON relay_events(project_id, occurred DESC);
CREATE INDEX IF NOT EXISTS relay_events_env ON relay_events(project_id, environment, occurred DESC);
CREATE INDEX IF NOT EXISTS relay_events_release ON relay_events(project_id, release, occurred DESC);
CREATE INDEX IF NOT EXISTS relay_errors_time ON relay_events(project_id, fingerprint, occurred DESC)
  WHERE fingerprint IS NOT NULL;

CREATE TABLE IF NOT EXISTS relay_resolutions (
  project_id text REFERENCES relay_projects ON DELETE CASCADE,
  fingerprint text,
  PRIMARY KEY (project_id, fingerprint)
);
CREATE TABLE IF NOT EXISTS relay_rules (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  project_id text NOT NULL REFERENCES relay_projects ON DELETE CASCADE,
  metric text NOT NULL CHECK (metric IN ('p95', 'errors', 'errorRate')),
  threshold double precision NOT NULL,
  enabled boolean NOT NULL
);
CREATE INDEX IF NOT EXISTS relay_rules_project ON relay_rules(project_id);
CREATE TABLE IF NOT EXISTS relay_incidents (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  project_id text NOT NULL REFERENCES relay_projects ON DELETE CASCADE,
  title text NOT NULL,
  message text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('minor','major','critical')),
  status text NOT NULL CHECK (status IN ('investigating','monitoring','resolved')),
  created_at double precision NOT NULL,
  updated_at double precision NOT NULL,
  rule_id text REFERENCES relay_rules ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS relay_incidents_recent ON relay_incidents(project_id, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS relay_incidents_open ON relay_incidents(rule_id) WHERE status <> 'resolved';

CREATE INDEX IF NOT EXISTS relay_sessions_expiry ON relay_sessions(expires_at);
CREATE INDEX IF NOT EXISTS relay_invites_expiry ON relay_invites(expires_at);
CREATE TABLE IF NOT EXISTS relay_migrations (
  version integer PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO relay_migrations(version) VALUES (1) ON CONFLICT DO NOTHING;
