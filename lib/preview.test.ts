import { expect, test } from "vitest";
import { previewSession } from "./preview";
test("public demo has no live key and locally resolved issues never affect a second visitor", () => {
  const a = previewSession(),
    b = previewSession();
  const first = a.read(24, "", "");
  expect(first.project.key).toBe("");
  const issueId = first.issues[0].id;
  a.apply({
    action: "setResolved",
    projectId: first.project.id,
    issueId,
    resolved: true,
  });
  expect(a.read(24, "", "").issues[0].resolved).toBe(true);
  expect(b.read(24, "", "").issues[0].resolved).toBe(false);
  expect(() =>
    a.apply({ action: "setStatus", projectId: "sample", statusPublic: true }),
  ).toThrow();
});
