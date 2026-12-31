/**
 * Usage log: one structured line per tool call.
 *
 * The line is `[INFO] tool_call {json}` so a log shipper can split on the
 * prefix and parse the rest. It carries no tool arguments and no results
 * (those can hold participant names, emails, chat text). Who called is a
 * fingerprint, never the credential: the first 12 hex of a SHA-256, so usage
 * can be counted per team without the log holding anything that
 * authenticates. See callerId for what is fingerprinted.
 *
 * Each new MCP session also logs one `[INFO] session_start {json}` line with
 * the same caller and client fields, so sessions that never call a tool can
 * still be attributed.
 */
import { createHash } from "crypto";
import logger from "./logger.js";

export type ToolOutcome =
  | "ok"
  | "tool_error"
  | "invalid_params"
  | "invalid_request"
  | "error";

export interface ToolCallRecord {
  tool: string;
  outcome: ToolOutcome;
  ms: number;
  /** HTTP status from the API when the call failed on an API response. */
  status?: number;
  /** First 8 characters of the MCP session id. */
  session?: string;
  /** Developer-key fingerprint (see keyFingerprint). */
  caller?: string;
  /** MCP client name/version from the initialize handshake. */
  client?: string;
}

const MAX_FIELD = 80;

/** Client-supplied strings: cap length, keep printable ASCII only. */
export function cleanField(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return value.replace(/[^\x20-\x7e]/g, "?").slice(0, MAX_FIELD);
}

export function keyFingerprint(secret: string | undefined): string | undefined {
  if (!secret) return undefined;
  return createHash("sha256").update(secret).digest("hex").slice(0, 12);
}

/**
 * Read the claims of a JWT without verifying it. For logging only: the result
 * must never decide access. Returns undefined for anything that is not a JWT
 * (developer keys are UUIDs).
 */
function jwtClaims(token: string): Record<string, unknown> | undefined {
  const parts = token.split(".");
  if (parts.length !== 3) return undefined;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    return claims && typeof claims === "object" ? claims : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The caller fingerprint for a credential, stable per team where possible.
 *
 * A developer key is fingerprinted as it is (one key, one team). An OAuth
 * access token from Digital Samba is a Passport JWT that changes on every
 * sign-in, but the API binds it to a team with a `team:<public_id>` scope
 * (webapp-api-laravel, Team::oauthScope), so that scope is fingerprinted
 * instead. Tokens without one act for the account's own team: fingerprint
 * `account:<sub>`. Anything else falls back to the credential itself.
 */
export function callerId(credential: string | undefined): string | undefined {
  if (!credential) return undefined;
  const claims = jwtClaims(credential);
  if (claims) {
    const scopes = Array.isArray(claims.scopes) ? claims.scopes : [];
    const team = scopes.find(
      (s): s is string => typeof s === "string" && s.startsWith("team:"),
    );
    if (team) return keyFingerprint(team);
    if (typeof claims.sub === "string" || typeof claims.sub === "number") {
      return keyFingerprint(`account:${claims.sub}`);
    }
  }
  return keyFingerprint(credential);
}

export function clientLabel(
  info: { name?: string; version?: string } | undefined,
): string | undefined {
  if (!info?.name) return undefined;
  return cleanField(info.version ? `${info.name}/${info.version}` : info.name);
}

export function logToolCall(record: ToolCallRecord): void {
  const line: ToolCallRecord = {
    ...record,
    tool: cleanField(record.tool) ?? "",
    session: record.session?.slice(0, 8),
  };
  logger.info(`tool_call ${JSON.stringify(line)}`);
}

export interface SessionStartRecord {
  /** First 8 characters of the MCP session id. */
  session: string;
  /** How the session authenticated. */
  auth: "oauth" | "key" | "none";
  /** Caller fingerprint (see callerId). */
  caller?: string;
  /** MCP client name/version from the initialize request. */
  client?: string;
  /** Set when the connection is read-only (see tool-access.ts). */
  read_only?: true;
  /** Tool groups the connection is limited to, if any. */
  groups?: string[];
}

export function logSessionStart(record: SessionStartRecord): void {
  const line: SessionStartRecord = {
    ...record,
    session: record.session.slice(0, 8),
  };
  logger.info(`session_start ${JSON.stringify(line)}`);
}
