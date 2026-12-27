INSERT INTO relay_users(id, name) VALUES('demo', 'Alex Morgan') ON CONFLICT DO NOTHING;
INSERT INTO relay_workspaces(id, name) VALUES('demo', 'Acme Inc.') ON CONFLICT DO NOTHING;
INSERT INTO relay_members VALUES('demo','demo','owner') ON CONFLICT DO NOTHING;
WITH created AS (
  INSERT INTO relay_projects(id, workspace_id, name, project_key, demo, status_public)
  VALUES('demo','demo','acme-web','project_123', true, true) ON CONFLICT DO NOTHING RETURNING id
), rules AS (
  INSERT INTO relay_rules(project_id, metric, threshold, enabled)
  SELECT created.id, metric, threshold, true FROM created CROSS JOIN (VALUES ('errorRate', 2), ('p95', 600)) r(metric,threshold)
)
INSERT INTO relay_incidents(project_id, title, message, severity, status, created_at, updated_at)
SELECT id, 'Elevated checkout latency', 'A fix has been deployed. We are monitoring response times.', 'minor', 'monitoring',
  EXTRACT(EPOCH FROM now()) * 1000 - 3600000, EXTRACT(EPOCH FROM now()) * 1000 - 600000 FROM created;
