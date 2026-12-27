export type Workspace = { id: string; name: string; role: "owner" | "member" };
export type Project = {
  id: string;
  name: string;
  key: string;
  workspaceId: string;
  demo?: boolean;
  statusPublic: boolean;
};
export type Member = { name: string; role: string };
export type Incident = {
  id: string;
  title: string;
  severity: "minor" | "major" | "critical";
  status: "investigating" | "monitoring" | "resolved";
  createdAt: number;
  updatedAt: number;
  message: string;
};
export type Rule = {
  id: string;
  metric: "errorRate" | "p95" | "errors";
  threshold: number;
  enabled: boolean;
};
export type Span = {
  name: string;
  service: string;
  start: number;
  duration: number;
};
export type Trace = {
  id: string;
  timestamp: number;
  method: string;
  path: string;
  status: number;
  duration: number;
  spans: Span[];
  environment: string;
  release: string;
};
export type Issue = {
  id: string;
  name: string;
  message: string;
  stack: string;
  path: string;
  environment: string;
  release: string;
  events: number;
  lastSeen: number;
  firstSeen: number;
  trend: number[];
  resolved: boolean;
};
export type Point = {
  time: number;
  requests: number;
  errors: number;
  p50: number;
  p95: number;
  p99: number;
  failed: number;
};
export type Summary = Omit<Point, "time">;
export type Segment = Summary & { name: string };
export type Metrics = {
  points: Point[];
  previous: Point[];
  total: Summary;
  prior: Summary;
  issues: Issue[];
  traces: Trace[];
  environments: Segment[];
  releases: Segment[];
};
export type Dashboard = Metrics & {
  user: { name: string; guest?: boolean };
  workspaces: Workspace[];
  members: Member[];
  projects: Project[];
  project: Project;
  incidents: Incident[];
  rules: Rule[];
  resolvedIds: string[];
};
export type PublicStatus = {
  name: string;
  incidents: Incident[];
  uptime: number | null;
};
export type Action =
  | { action: "createWorkspace"; name: string }
  | { action: "createProject"; name: string; workspaceId: string }
  | { action: "invite"; workspaceId: string }
  | { action: "join"; token: string }
  | { action: "setStatus"; projectId: string; statusPublic: boolean }
  | { action: "rotateProjectKey"; projectId: string }
  | {
      action: "setResolved";
      projectId: string;
      issueId: string;
      resolved: boolean;
    }
  | {
      action: "saveIncident";
      projectId: string;
      incident: Omit<Incident, "id" | "createdAt" | "updatedAt"> & {
        id?: string;
      };
    }
  | {
      action: "saveRule";
      projectId: string;
      rule: Omit<Rule, "id"> & { id?: string };
    }
  | { action: "deleteRule"; projectId: string; id: string }
  | { action: "login"; name: string; password: string; register?: boolean }
  | { action: "changePassword"; password: string; newPassword: string }
  | { action: "deleteOwnAccount"; password: string }
  | { action: "logout" };
