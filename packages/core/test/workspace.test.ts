import { expect, test } from "vitest";
import { workspaceSmoke } from "../src/index.js";

test("imports the core workspace module", () => {
  expect(workspaceSmoke).toBe("ready");
});
