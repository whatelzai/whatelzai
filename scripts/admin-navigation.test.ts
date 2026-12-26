import assert from "node:assert/strict";
import { test } from "node:test";
import { adminNavigation, cleanAdminPath } from "../lib/admin-navigation";

test("clean host paths and preview /admin paths select the same navigation", () => {
  for (const path of [
    "/",
    "/today/routines/whatelz-morning-brief",
    "/users",
    "/settings",
    "/team/example",
    "/day-job",
    "/blog/new",
  ]) {
    assert.deepEqual(
      adminNavigation(path),
      adminNavigation(`/admin${path === "/" ? "" : path}`),
    );
  }
  assert.equal(cleanAdminPath("/administrator"), "/administrator");
});
test("Personal is a Home epic while Settings owns its utility links", () => {
  assert.deepEqual(adminNavigation("/personal/notes"), {
    tab: "home",
    workstream: "Personal",
  });
  for (const path of ["/profile", "/settings", "/tokens", "/developer"])
    assert.deepEqual(adminNavigation(path), {
      tab: "profile",
      workstream: null,
    });
  assert.equal(adminNavigation("/users-guide").tab, "home");
});
test("existing tools stay under their parent venture and Today stays reachable under Overview", () => {
  for (const path of [
    "/team/person",
    "/calendar-access",
    "/network-marketing",
    "/users",
    "/users/example",
  ])
    assert.deepEqual(adminNavigation(path), {
      tab: "home",
      workstream: "Network Marketing",
    });
  for (const path of [
    "/ai-business/profile",
    "/design-system",
    "/testimonials/templates/new",
    "/site-dashboard",
    "/events/example",
  ])
    assert.deepEqual(adminNavigation(path), {
      tab: "home",
      workstream: "Network Marketing",
    });
  assert.deepEqual(adminNavigation("/day-job"), {
    tab: "home",
    workstream: "Overview",
  });
  assert.deepEqual(adminNavigation("/today/routines/whatelz-weekly-closeout"), {
    tab: "home",
    workstream: "Overview",
  });
});
test("NM Business owns the studio and publishing routes", () => {
  for (const path of [
    "/marketing",
    "/admin/blog/new",
    "/newsletter",
    "/personal/reels",
  ])
    assert.equal(adminNavigation(path).workstream, "Network Marketing");
});
