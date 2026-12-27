import type { Dashboard, Action } from "./types";
import { demoMetrics } from "./demo";

// This dataset lives only in a visitor's tab. It never uses a guest session,
// shares a real project key, or writes to the ingestion API.
export function previewSession() {
  const project = {
    id: "sample",
    name: "acme-web",
    key: "",
    workspaceId: "sample",
    demo: true,
    statusPublic: false,
  };
  const resolved = new Set<string>();
  let rules: Dashboard["rules"] = [
    { id: "1", metric: "p95", threshold: 600, enabled: true },
    { id: "2", metric: "errorRate", threshold: 2, enabled: true },
  ];
  const now = Date.now();
  let incidents: Dashboard["incidents"] = [
    {
      id: "1",
      title: "Elevated checkout latency",
      severity: "minor",
      status: "monitoring",
      createdAt: now - 3600000,
      updatedAt: now - 600000,
      message: "A fix has been deployed. We are monitoring response times.",
    },
  ];
  return {
    read(hours: number, environment: string, release: string): Dashboard {
      const metrics = demoMetrics(hours, environment, release, Date.now());
      return {
        ...metrics,
        issues: metrics.issues.map((issue) => ({
          ...issue,
          resolved: resolved.has(issue.id),
        })),
        user: { name: "Alex Morgan", guest: true },
        workspaces: [{ id: "sample", name: "Acme Inc.", role: "owner" }],
        members: [],
        projects: [project],
        project,
        incidents,
        rules,
        resolvedIds: [...resolved],
      };
    },
    apply(action: Action) {
      switch (action.action) {
        case "setResolved":
          if (action.resolved) resolved.add(action.issueId);
          else resolved.delete(action.issueId);
          break;
        case "saveRule":
          rules = [
            { ...action.rule, id: action.rule.id ?? crypto.randomUUID() },
            ...rules.filter((r) => r.id !== action.rule.id),
          ];
          break;
        case "deleteRule":
          rules = rules.filter((r) => r.id !== action.id);
          break;
        case "saveIncident": {
          const { incident } = action;
          const old = incidents.find((i) => i.id === incident.id);
          incidents = [
            {
              ...incident,
              id: incident.id ?? crypto.randomUUID(),
              createdAt: old?.createdAt ?? Date.now(),
              updatedAt: Date.now(),
            },
            ...incidents.filter((i) => i.id !== incident.id),
          ];
          break;
        }
        default:
          throw Error("Sign in to use this feature.");
      }
    },
  };
}
