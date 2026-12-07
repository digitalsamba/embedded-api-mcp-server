/**
 * #82: participant ban tools and resources.
 *
 * Runs through the real API client with fetch mocked, so methods, paths and
 * query strings are the ones the API receives. remove-ban must be confirmed
 * by reading the team ban list back.
 *
 * @group unit
 */
import {
  BAN_TOOL_NAMES,
  banListParams,
  executeBanTool,
  registerBanTools,
} from "../../src/tools/ban-management/index.js";
import {
  handleBanResource,
  registerBanResources,
} from "../../src/resources/bans/index.js";
import { DigitalSambaApiClient } from "../../src/digital-samba-api.js";

jest.mock("../../src/logger.js", () => ({
  __esModule: true,
  default: {
    debug: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
  },
}));

const API = "https://api.test.invalid/api/v1";
type Reply = { status: number; body?: unknown };

const john = {
  id: "0f1c3a5e-2b7d-4c3e-9a51-7d2b8e6f4a10",
  name: "John Smith",
  external_id: "#123",
  room_id: "16719c1b-cc82-4dfe-9f6f-40d9093fa695",
  session_id: "a853d608-e6cf-48eb-a3c9-7d089bbc09b0",
  created_at: "2026-11-20T14:05:12Z",
  expires_at: "2026-11-27T14:05:12Z",
};
const guest = {
  ...john,
  id: "6b8e2d41-93a7-4f0c-b2e5-1c9d7a3f8e22",
  name: "Guest 4",
  external_id: null,
  expires_at: null,
};

describe("ban tools", () => {
  const realFetch = global.fetch;
  let calls: string[];
  let replies: Reply[];
  let client: DigitalSambaApiClient;

  beforeEach(() => {
    calls = [];
    replies = [];
    global.fetch = jest.fn(async (input: any, init: any = {}) => {
      const url = new URL(typeof input === "string" ? input : input.url);
      const method = init.method ?? "GET";
      calls.push(
        `${method} ${url.pathname.replace("/api/v1", "")}${url.search}`,
      );
      const reply = replies.shift() ?? { status: 200, body: {} };
      const text = reply.body === undefined ? "" : JSON.stringify(reply.body);
      return {
        ok: reply.status < 400,
        status: reply.status,
        statusText: String(reply.status),
        headers: new Headers({ "content-type": "application/json" }),
        text: async () => text,
        json: async () => reply.body,
      } as any;
    }) as any;
    client = new DigitalSambaApiClient("key", API);
  });

  afterAll(() => {
    global.fetch = realFetch;
  });

  const run = (tool: string, args: Record<string, unknown> = {}) =>
    executeBanTool(tool, args, client);
  const list = (...rows: object[]) => ({
    status: 200,
    body: { total_count: rows.length, data: rows },
  });

  it("registers three tools; only remove-ban is destructive", () => {
    const tools = registerBanTools();
    expect(tools.map((t) => t.name)).toEqual([...BAN_TOOL_NAMES]);
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(byName["list-bans"].annotations?.readOnlyHint).toBe(true);
    expect(byName["list-room-bans"].annotations?.readOnlyHint).toBe(true);
    expect(byName["remove-ban"].annotations?.readOnlyHint).toBe(false);
    expect(byName["remove-ban"].annotations?.destructiveHint).toBe(true);
    expect(byName["list-room-bans"].inputSchema.required).toEqual(["room_id"]);
    expect(byName["remove-ban"].inputSchema.required).toEqual(["ban_id"]);
  });

  describe("banListParams", () => {
    it("caps limit at 100 and drops invalid values", () => {
      expect(banListParams({ limit: 500, offset: 20, order: "asc" })).toEqual({
        limit: 100,
        offset: 20,
        order: "asc",
      });
      expect(banListParams({ limit: -1, offset: "x", order: "up" })).toEqual(
        {},
      );
    });
  });

  describe("list-bans", () => {
    it("lists the team's bans and explains their scope", async () => {
      replies = [list(john, guest)];
      const result = await run("list-bans");
      expect(calls).toEqual(["GET /bans"]);
      const out = result.content[0].text;
      expect(out).toContain("2 ban(s) in effect for the team");
      expect(out).toContain("1 of those shown are permanent");
      expect(out).toContain("whole team");
      expect(out).toContain("John Smith");
    });

    it("passes pagination through and says when there are more", async () => {
      replies = [{ status: 200, body: { total_count: 5, data: [john] } }];
      const result = await run("list-bans", {
        limit: 1,
        offset: 2,
        order: "asc",
      });
      expect(calls).toEqual(["GET /bans?limit=1&offset=2&order=asc"]);
      expect(result.content[0].text).toContain("Showing 1 from offset 2");
    });

    it("says when there are none", async () => {
      replies = [list()];
      const result = await run("list-bans");
      expect(result.content[0].text).toBe("No bans in effect for the team.");
    });
  });

  describe("list-room-bans", () => {
    it("lists a room's bans by ID or friendly URL", async () => {
      replies = [list(john)];
      const result = await run("list-room-bans", { room_id: " my room " });
      expect(calls).toEqual(["GET /rooms/my%20room/bans"]);
      expect(result.content[0].text).toContain(
        "1 ban(s) in effect from sessions of room my room",
      );
    });

    it("requires room_id without calling the API", async () => {
      const result = await run("list-room-bans", {});
      expect(result.isError).toBe(true);
      expect(calls).toEqual([]);
    });

    it("explains an unknown room", async () => {
      replies = [{ status: 404, body: { message: "Not found" } }];
      const result = await run("list-room-bans", { room_id: "nope" });
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("no room nope on this team");
    });
  });

  describe("remove-ban", () => {
    it("deletes the ban and confirms it is gone from the list", async () => {
      replies = [list(john, guest), { status: 204 }, list(guest)];
      const result = await run("remove-ban", { ban_id: john.id });
      expect(calls).toEqual([
        "GET /bans?limit=100&offset=0",
        `DELETE /bans/${john.id}`,
        "GET /bans?limit=100&offset=0",
      ]);
      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain(
        "on John Smith (external ID #123); confirmed gone",
      );
    });

    it("fails when the read-back still shows the ban", async () => {
      replies = [list(john), { status: 204 }, list(john)];
      const result = await run("remove-ban", { ban_id: john.id });
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("still in the ban list");
    });

    it("pages through the team list to find the ban", async () => {
      const filler = Array.from({ length: 100 }, (_, i) => ({
        ...guest,
        id: `filler-${i}`,
      }));
      replies = [
        { status: 200, body: { total_count: 101, data: filler } },
        { status: 200, body: { total_count: 101, data: [john] } },
        { status: 204 },
        { status: 200, body: { total_count: 100, data: filler } },
      ];
      const result = await run("remove-ban", { ban_id: john.id });
      expect(calls).toEqual([
        "GET /bans?limit=100&offset=0",
        "GET /bans?limit=100&offset=100",
        `DELETE /bans/${john.id}`,
        "GET /bans?limit=100&offset=0",
      ]);
      expect(result.content[0].text).toContain("on John Smith");
    });

    it("explains a ban that is not this team's or already lifted", async () => {
      replies = [list(), { status: 404, body: { message: "Not found" } }];
      const result = await run("remove-ban", { ban_id: "gone" });
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("no ban gone on this team");
    });

    it("requires ban_id without calling the API", async () => {
      const result = await run("remove-ban", { ban_id: " " });
      expect(result.isError).toBe(true);
      expect(calls).toEqual([]);
    });
  });

  describe("resources", () => {
    it("advertises the team and room ban resources", () => {
      expect(registerBanResources().map((r) => r.uri)).toEqual([
        "digitalsamba://bans",
        "digitalsamba://rooms/{roomId}/bans",
      ]);
    });

    it("reads the team and room lists", async () => {
      replies = [list(john), list(guest)];
      const team = await handleBanResource("digitalsamba://bans", client);
      const room = await handleBanResource(
        "digitalsamba://rooms/r-1/bans",
        client,
      );
      expect(calls).toEqual(["GET /bans", "GET /rooms/r-1/bans"]);
      expect(JSON.parse(team.contents[0].text).data[0].id).toBe(john.id);
      expect(room.contents[0].uri).toBe("digitalsamba://rooms/r-1/bans");
    });
  });
});
