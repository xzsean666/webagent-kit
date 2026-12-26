import { describe, expect, it } from "vitest";
import { WEBAGENT_KIT_VERSION } from "../../src/index.js";

describe("smoke", () => {
  it("exposes injected package version", () => {
    expect(WEBAGENT_KIT_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });
});
