/**
 * create-room and update-room say which settings the API did not store. The
 * API answers 2xx and drops some of them, for example html_title on a plan
 * without white labelling (seen on dev, 2026-12-31).
 *
 * @group unit
 */
import { describeUnapplied } from "../../src/tools/room-management/unapplied-settings.js";
import { executeRoomTool } from "../../src/tools/room-management/index.js";

jest.mock("../../src/logger.js", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

const declared = new Set([
  "html_title",
  "is_audio_only",
  "restream_key",
  "restream_enabled",
  "custom_logo",
  "private_group_chat_roles",
  "session_length",
  "audio_quality",
  "roles",
]);
const note = (requested: Record<string, unknown>, room: unknown) =>
  describeUnapplied(requested, room, declared);

describe("describeUnapplied", () => {
  it("names a setting that was dropped", () => {
    const text = note(
      { html_title: "My title", restream_enabled: true },
      { html_title: "", restream_enabled: false },
    );
    expect(text).toContain('html_title: requested "My title", now ""');
    expect(text).toContain("restream_enabled: requested true, now false");
    expect(text).toContain("plan");
  });

  it("names a setting that does not exist", () => {
    expect(note({ whiteboards: true }, { id: "r1" })).toContain(
      "Not a room setting, ignored: whiteboards",
    );
  });

  it("is silent when everything was stored", () => {
    expect(note({ html_title: "A", audio_quality: 128 }, { html_title: "A", audio_quality: "128" })).toBeUndefined();
  });

  it.each([
    ["an unset flag returned as null", { is_audio_only: false }, { is_audio_only: null }],
    ["a flag returned as 1", { is_audio_only: true }, { is_audio_only: 1 }],
    ["a logo returned as a link", { custom_logo: "data:x" }, { custom_logo: "https://x/logo.png" }],
    ["a setting the API leaves out", { private_group_chat_roles: ["moderator"] }, {}],
    ["roles returned as objects", { roles: ["moderator"] }, { roles: [{ name: "moderator" }] }],
    ["a reset to the default", { session_length: null }, { session_length: 60 }],
  ])("does not report %s", (_name, requested, room) => {
    expect(note(requested, room)).toBeUndefined();
  });

  it("never repeats the stream key", () => {
    expect(note({ restream_key: "s3cret" }, { restream_key: null })).toBeUndefined();
  });
});

describe("room tools", () => {
  const realFetch = global.fetch;
  const realKey = process.env.DIGITAL_SAMBA_DEVELOPER_KEY;
  beforeEach(() => {
    process.env.DIGITAL_SAMBA_DEVELOPER_KEY = "test-key";
    global.fetch = jest.fn(
      async () =>
        new Response(JSON.stringify({ id: "r1", privacy: "public", html_title: "" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    ) as any;
  });
  afterEach(() => {
    global.fetch = realFetch;
    if (realKey === undefined) delete process.env.DIGITAL_SAMBA_DEVELOPER_KEY;
    else process.env.DIGITAL_SAMBA_DEVELOPER_KEY = realKey;
  });

  it.each([
    ["create-room", {}],
    ["update-room", { room_id: "r1" }],
  ])("%s reports it without failing: the room itself was saved", async (tool, args) => {
    const result = await executeRoomTool(
      tool,
      { ...args, html_title: "My title" },
      { params: {} } as any,
      { apiUrl: "https://api.test.invalid/api/v1" },
    );
    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain("NOT applied as requested");
    expect(result.content[0].text).toContain("html_title");
  });
});
