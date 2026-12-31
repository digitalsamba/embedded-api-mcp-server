/**
 * Per-connection limits on what a client can use: a read-only mode and tool
 * groups, chosen with query parameters on the server URL:
 *
 *   https://host/mcp?read_only=true&groups=sessions,diagnostics
 *
 * Query parameters because the URL is the only thing users can set in most
 * OAuth connectors. They do not affect OAuth discovery, which matches on
 * origin and path.
 *
 * This limits what an assistant can do by mistake. It is not a security
 * boundary: the credential behind the connection keeps its full rights, and
 * whoever configures the client can change the URL.
 */

/** Group names are part of customers' URLs: never rename or remove one. */
export const TOOL_GROUPS = [
  "rooms",
  "sessions",
  "recordings",
  "analytics",
  "account",
  "live",
  "communication",
  "polls",
  "quizzes",
  "library",
  "roles",
  "webhooks",
  "exports",
  "diagnostics",
  "bans",
] as const;

export type ToolGroup = (typeof TOOL_GROUPS)[number];

export interface ToolAccess {
  /** Only tools annotated readOnlyHint. */
  readOnly: boolean;
  /** Only these groups; undefined means all of them. */
  groups?: ToolGroup[];
}

export const FULL_ACCESS: ToolAccess = { readOnly: false };

/** The URL asked for a limit we do not understand. */
export class ToolAccessError extends Error {}

/** All values of a parameter, accepting near-miss spellings such as readOnly. */
function valuesOf(params: URLSearchParams, names: string[]): string[] {
  return [...params]
    .filter(([key]) => names.includes(key.toLowerCase().replace(/[-_]/g, "")))
    .map(([, value]) => value.trim().toLowerCase());
}

/**
 * Read the limits from a request's query string.
 *
 * Throws on a value it does not recognise. Ignoring it would hand full access
 * to someone who asked for less and has no reason to check.
 */
export function parseToolAccess(params: URLSearchParams): ToolAccess {
  const readOnlyValues = valuesOf(params, ["readonly"]);
  for (const value of readOnlyValues) {
    if (!["true", "1", "false", "0"].includes(value)) {
      throw new ToolAccessError(
        `Invalid read_only value in the server URL. Use read_only=true or leave it out.`,
      );
    }
  }
  // Given twice with different values, the stricter one wins
  const readOnly = readOnlyValues.some((v) => v === "true" || v === "1");

  const groupValues = valuesOf(params, ["groups", "group"]);
  if (groupValues.length === 0) return { readOnly };

  const names = groupValues
    .flatMap((value) => value.split(","))
    .map((name) => name.trim())
    .filter(Boolean);
  const valid = names.every((n) =>
    (TOOL_GROUPS as readonly string[]).includes(n),
  );
  if (names.length === 0 || !valid) {
    throw new ToolAccessError(
      `Invalid groups value in the server URL. Use a comma-separated list of: ${TOOL_GROUPS.join(", ")}.`,
    );
  }
  return { readOnly, groups: TOOL_GROUPS.filter((g) => names.includes(g)) };
}

export function groupAllowed(access: ToolAccess, group: ToolGroup): boolean {
  return !access.groups || access.groups.includes(group);
}

/** Why something is unavailable, worded so an assistant can tell the user. */
export function accessDeniedMessage(
  what: string,
  access: ToolAccess,
  group: ToolGroup,
): string {
  const reason = groupAllowed(access, group)
    ? "it is read-only"
    : `it only has these tool groups: ${access.groups!.join(", ")} (this needs "${group}")`;
  return `${what} is not available on this connection: ${reason}. The limit is set in the server URL of the MCP client. Nothing was sent to the API.`;
}
