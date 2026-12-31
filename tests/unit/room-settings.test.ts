/**
 * The room tools declare every setting the API spec has (#110). An undeclared
 * setting is passed on, but a client has no way to know it exists.
 *
 * @group unit
 */
import { readFileSync } from "fs";
import { join } from "path";
import { registerRoomTools } from "../../src/tools/room-management/index.js";
import { normalizeBooleans } from "../../src/utils.js";

const SPEC = readFileSync(
  join(__dirname, "..", "..", "openapi-stored.yaml"),
  "utf8",
).split("\n");

/**
 * Names and types of an operation's request body fields. Line-based, like
 * api-coverage.test.ts: the spec is machine-generated with fixed indentation.
 */
function bodyFields(path: string, method: string): Record<string, string> {
  const start = SPEC.findIndex((l) => l === `  ${path}:` || l === `  '${path}':`);
  const op = SPEC.findIndex((l, i) => i > start && l === `    ${method}:`);
  const body = SPEC.findIndex((l, i) => i > op && l === "      requestBody:");
  const props = SPEC.findIndex(
    (l, i) => i > body && l === "              properties:",
  );
  expect(Math.min(start, op, body, props)).toBeGreaterThan(0);
  const fields: Record<string, string> = {};
  let name = "";
  for (const line of SPEC.slice(props + 1)) {
    if (line.trim() && !line.startsWith(" ".repeat(16))) break;
    const field = line.match(/^ {16}([a-z0-9_]+):$/);
    if (field) name = field[1];
    const type = line.match(/^ {18}type: (\w+)$/);
    if (type) fields[name] = type[1];
  }
  return fields;
}

const tools = registerRoomTools() as any[];
const schema = (name: string) =>
  tools.find((t) => t.name === name).inputSchema.properties;

const cases: [string, Record<string, any>, Record<string, string>, string[]][] = [
  // name is ours: it is stored as the description
  ["create-room", schema("create-room"), bodyFields("/api/v1/rooms", "post"), ["name"]],
  [
    "update-room",
    schema("update-room"),
    bodyFields("/api/v1/rooms/{room}", "patch"),
    ["name", "room_id"],
  ],
  // Kept so that existing calls get an answer; described as having no effect
  [
    "update-default-room-settings",
    schema("update-default-room-settings").settings.properties,
    bodyFields("/api/v1", "patch"),
    ["max_broadcasters", "max_participants"],
  ],
];

describe.each(cases)("%s", (_name, declared, spec, ours) => {
  it("declares exactly the settings in the spec", () => {
    expect(Object.keys(spec).length).toBeGreaterThan(100);
    expect(Object.keys(declared).sort()).toEqual(
      [...Object.keys(spec), ...ours].sort(),
    );
  });

  it("declares the spec's types", () => {
    const same = (a: string) =>
      a === "integer" ? "number" : a === "datetime" ? "string" : a;
    for (const [key, type] of Object.entries(spec)) {
      expect([key, same(declared[key].type)]).toEqual([key, same(type)]);
    }
  });

  it("converts every boolean setting an assistant sends as 1 or a string", () => {
    for (const [key, s] of Object.entries(declared)) {
      if (s.type !== "boolean") continue;
      expect(normalizeBooleans({ [key]: 1 })).toEqual({ [key]: true });
      expect(normalizeBooleans({ [key]: "false" })).toEqual({ [key]: false });
    }
  });
});

it("update-room warns that breakouts replaces the list", () => {
  expect(schema("update-room").breakouts.description).toMatch(/left out is deleted/);
  expect(schema("update-room").breakouts.items.properties).toHaveProperty("id");
});
