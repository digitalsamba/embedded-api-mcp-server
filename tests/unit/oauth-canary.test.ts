import { readFileSync } from "node:fs";
import { TokenExchangeError } from "../../src/oauth.js";

describe("scripts/oauth-canary.mjs", () => {
  it("still recognises the server's token exchange error", () => {
    const script = readFileSync("scripts/oauth-canary.mjs", "utf-8");
    const pattern = script.match(/detail\.match\(\/(.+)\/\)/)?.[1];
    expect(pattern).toBeDefined();
    const message = new TokenExchangeError(400, "invalid_grant").message;
    expect(message.match(new RegExp(pattern!))?.[1]).toBe("400");
  });
});
