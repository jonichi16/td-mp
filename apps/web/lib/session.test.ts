import { describe, expect, it } from "vitest";
import { parseSession } from "./session";

describe("the session contract", () => {
  it("keeps the signed-out view distinct from an unknown response", () => {
    expect(parseSession({ state: "signedOut" })).toEqual({
      state: "signedOut",
    });
    expect(() => parseSession({ state: "unknown" })).toThrow();
  });
});
