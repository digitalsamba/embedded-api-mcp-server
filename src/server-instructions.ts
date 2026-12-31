/**
 * Server `instructions`, returned from `initialize` (#118).
 *
 * Clients with tool search, such as Claude Code, load only the tool names and
 * this text when a session starts, so it decides whether the model looks for
 * our tools at all. Every line should change what the model does. Leave out
 * anything the tool descriptions already say.
 */

import { groupAllowed, ToolAccess, ToolGroup } from "./tool-access.js";

/** Ours. Claude Code cuts server instructions at 4,096 characters. */
export const MAX_INSTRUCTIONS_LENGTH = 1_800;

/** What each group covers, in the words a user would type. */
const GROUP_TOPICS: Record<ToolGroup, string> = {
  rooms: "rooms, room settings and join links",
  sessions: "live and past meetings (sessions) and who attended",
  recordings: "recordings",
  analytics: "usage statistics and plan minutes",
  account: "usage alert emails and pre-call system checks",
  live: "live call controls (transcription, phone dial-in, streaming)",
  communication: "chat, Q&A, transcripts, AI summaries and shared notes",
  polls: "polls",
  quizzes: "quizzes",
  library: "content libraries and files",
  roles: "roles and permissions",
  webhooks: "webhooks",
  exports: "exports",
  diagnostics: "call problems (no sound or video, bad quality, dropped calls)",
  bans: "banned participants",
};

/**
 * @param toolNames the tools this connection lists. A rule that names a tool is
 * left out when the connection does not have it.
 */
export function buildServerInstructions(
  toolNames: ReadonlySet<string>,
  access: ToolAccess,
): string {
  const has = (...names: string[]) => names.every((n) => toolNames.has(n));
  const topics = (Object.keys(GROUP_TOPICS) as ToolGroup[])
    .filter((group) => groupAllowed(access, group))
    .map((group) => GROUP_TOPICS[group]);

  const rules: string[] = [
    "A room is permanent. A session is one meeting held in a room, and a room can have many.",
  ];

  const lookups = [
    has("list-rooms") && "rooms with list-rooms",
    has("list-sessions", "get-all-room-sessions") &&
      "sessions with list-sessions, or get-all-room-sessions for one room",
    has("list-session-participants") &&
      "participants with list-session-participants",
  ].filter(Boolean);
  if (lookups.length) {
    rules.push(`Never guess an ID. Find ${lookups.join("; ")}.`);
  }
  if (has("list-live-rooms")) {
    rules.push("What is happening right now: list-live-rooms.");
  }
  if (has("generate-token")) {
    rules.push(
      "To invite someone or make a join link for a named user or role: generate-token.",
    );
  }
  if (has("get-session-details")) {
    rules.push(
      "Facts about one session (duration, participant counts, minutes): get-session-details. The session statistics and analytics tools return the same data, so do not call them as well.",
    );
  }
  if (has("investigate-session", "get-participant-diagnostics")) {
    rules.push(
      "Someone had a problem in a call, or what happened in a call: start with investigate-session. It finds the latest finished session itself and returns the facts, the participants and their problems in one call. Then get-participant-diagnostics for the detail on one person.",
    );
  }
  if ([...toolNames].some((name) => name.includes("delete"))) {
    rules.push(
      "Deleting is permanent, and some delete tools clear every session of a room. Tell the user exactly what will be deleted and get their confirmation first.",
    );
  }
  if (access.readOnly || access.groups) {
    const limits = [
      access.readOnly && "is read-only",
      access.groups &&
        `only has these tool groups: ${access.groups.join(", ")}`,
    ].filter(Boolean);
    rules.push(
      `This connection ${limits.join(" and ")}. That is set in the server URL. If the user asks for something it leaves out, tell them so.`,
    );
  }

  return [
    `Use these tools for the user's Digital Samba video calls: ${topics.join("; ")}.`,
    ...rules.map((rule) => `- ${rule}`),
  ].join("\n");
}
