import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { AI_NAVIGABLE_ROUTES, sanitizeAiNavigationPath } from "./safe_redirect.ts";

/** Real pages the assistant must not open: sign-in, payment, exams and internal tools. */
const NOT_FOR_ASSISTANT = /^\/(auth|payment|assessments|invitations|dev|presentation)(\/|$)/;

const pages = readdirSync(new URL("../app", import.meta.url), { recursive: true, encoding: "utf8" })
  .map((file) => `/${file.replaceAll("\\", "/")}`)
  .filter((file) => file.endsWith("/page.tsx"))
  .map((file) => file.replace(/\/page\.tsx$/, "").replace(/\/\([^)]+\)/g, "") || "/")
  .filter((route) => !NOT_FOR_ASSISTANT.test(route))
  .sort();

describe("sanitizeAiNavigationPath", () => {
  it("knows every page of the app, and only those", () => {
    assert.deepEqual([...AI_NAVIGABLE_ROUTES].sort(), pages);
  });

  it("keeps real pages with their query and hash", () => {
    for (const path of [
      "/",
      "/my-learning?tab=certificates",
      "/courses/python-ai#reviews",
      "/studio/courses/abc/question-bank/import",
    ]) {
      assert.equal(sanitizeAiNavigationPath(path), path);
    }
  });

  it("rejects guessed, templated, blocked and external paths", () => {
    for (const path of [
      "/catalog",
      "/studio/courses/abc/quiz",
      "/courses/[courseId]",
      "/auth/login",
      "//evil.com",
      "https://evil.com",
    ]) {
      assert.equal(sanitizeAiNavigationPath(path), "", path);
    }
  });
});
