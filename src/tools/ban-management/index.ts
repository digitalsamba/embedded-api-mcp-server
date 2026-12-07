/**
 * Participant ban tools (#82).
 *
 * - list-bans: GET /bans
 * - list-room-bans: GET /rooms/{room}/bans
 * - remove-ban: DELETE /bans/{ban}
 *
 * A ban covers the whole team: a banned participant cannot join any of the
 * team's rooms until the ban expires or is removed. Bans are made by a
 * moderator inside a live session; the API cannot create them. Only bans
 * still in effect are listed. Removing a ban is confirmed by reading the team
 * list back, since a 2xx alone has misled this server before.
 *
 * @module tools/ban-management
 */

import { Tool } from "@modelcontextprotocol/sdk/types.js";
import {
  BanListParams,
  DigitalSambaApiClient,
  ParticipantBan,
} from "../../digital-samba-api.js";
import logger from "../../logger.js";
import { getToolAnnotations } from "../../tool-annotations.js";

export const BAN_TOOL_NAMES = [
  "list-bans",
  "list-room-bans",
  "remove-ban",
] as const;

export const BAN_NOTE =
  "A ban covers the whole team: the participant (matched by their browser, or by external ID when one was set) cannot join any of the team's rooms until it expires or is removed. expires_at null means permanent. Bans are made by a moderator during a live session; they cannot be created through the API.";

/** Pages read when looking a ban up in the team list (100 per page). */
const MAX_LOOKUP_PAGES = 20;

const paginationProperties = {
  limit: {
    type: "number",
    description: "Maximum bans to return (1-100, default 100)",
  },
  offset: { type: "number", description: "Number of bans to skip" },
  order: {
    type: "string",
    enum: ["asc", "desc"],
    description: "Order by creation time (default desc, newest first)",
  },
};

export function registerBanTools(): Tool[] {
  return [
    {
      name: "list-bans",
      description: `[Bans] List the participants currently banned from the team's rooms. Use when users say: "who is banned", "list bans", "banned participants", "why can't this person join", "is John banned". ${BAN_NOTE} Returns id, name, external_id, room_id and session_id where the ban was made, created_at and expires_at. Paginated: limit (max 100), offset, order.`,
      annotations: getToolAnnotations("list-bans", "List Bans"),
      inputSchema: { type: "object", properties: { ...paginationProperties } },
    },
    {
      name: "list-room-bans",
      description: `[Bans] List the bans still in effect that were made in a room's sessions. Use when users say: "who was banned in this room", "bans from room X". Works for deleted rooms too. The ban itself still covers every room of the team. Requires room_id (room ID or friendly URL). Paginated: limit (max 100), offset, order.`,
      annotations: getToolAnnotations("list-room-bans", "List Room Bans"),
      inputSchema: {
        type: "object",
        properties: {
          room_id: {
            type: "string",
            description: "Room ID (UUID) or friendly URL",
          },
          ...paginationProperties,
        },
        required: ["room_id"],
      },
    },
    {
      name: "remove-ban",
      description:
        '[Bans] Lift a participant ban so they can join the team\'s rooms again. Use when users say: "unban", "remove the ban", "let them back in", "lift the ban on". Get ban_id from list-bans or list-room-bans. A lifted ban cannot be restored through the API; a moderator would have to ban the participant again in a live session. Confirmed by reading the ban list back.',
      annotations: getToolAnnotations("remove-ban", "Remove Ban"),
      inputSchema: {
        type: "object",
        properties: {
          ban_id: {
            type: "string",
            description: "Ban ID (UUID) from list-bans or list-room-bans",
          },
        },
        required: ["ban_id"],
      },
    },
  ];
}

const text = (t: string) => ({ content: [{ type: "text", text: t }] });
const fail = (t: string) => ({ ...text(t), isError: true });
const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Pagination arguments as the API takes them; invalid values are dropped. */
export function banListParams(args: any): BanListParams {
  const params: BanListParams = {};
  const limit = Number(args?.limit);
  if (Number.isFinite(limit) && limit > 0) {
    params.limit = Math.min(Math.floor(limit), 100);
  }
  const offset = Number(args?.offset);
  if (Number.isFinite(offset) && offset > 0) {
    params.offset = Math.floor(offset);
  }
  if (args?.order === "asc" || args?.order === "desc") {
    params.order = args.order;
  }
  return params;
}

/** One-line summary of a ban list page, then the rows as JSON. */
export function describeBans(
  scope: string,
  page: { total_count?: number; data?: ParticipantBan[] },
  offset = 0,
): string {
  const rows = page.data ?? [];
  const total = page.total_count ?? rows.length;
  if (total === 0) {
    return `No bans in effect ${scope}.`;
  }
  const permanent = rows.filter((b) => !b.expires_at).length;
  const shown =
    rows.length < total
      ? ` Showing ${rows.length} from offset ${offset}; use offset to page.`
      : "";
  return `${total} ban(s) in effect ${scope} (${permanent} of those shown are permanent).${shown} ${BAN_NOTE}\n\n${JSON.stringify(rows, null, 2)}`;
}

/** Find a ban in the team list, reading up to MAX_LOOKUP_PAGES pages. */
async function findBan(
  apiClient: DigitalSambaApiClient,
  banId: string,
): Promise<ParticipantBan | undefined> {
  for (let pageNo = 0; pageNo < MAX_LOOKUP_PAGES; pageNo++) {
    const page = await apiClient.listTeamBans({
      limit: 100,
      offset: pageNo * 100,
    });
    const rows = page.data ?? [];
    const found = rows.find((b) => b.id === banId);
    if (found) return found;
    if (rows.length < 100 || (pageNo + 1) * 100 >= (page.total_count ?? 0)) {
      return undefined;
    }
  }
  return undefined;
}

const who = (ban?: ParticipantBan) =>
  ban
    ? `${ban.name ?? "unnamed participant"}${ban.external_id ? ` (external ID ${ban.external_id})` : ""}`
    : undefined;

export async function executeBanTool(
  toolName: string,
  args: any,
  apiClient: DigitalSambaApiClient,
): Promise<any> {
  try {
    switch (toolName) {
      case "list-bans": {
        const params = banListParams(args);
        const page = await apiClient.listTeamBans(params);
        return text(describeBans("for the team", page, params.offset));
      }

      case "list-room-bans": {
        const roomId = str(args.room_id);
        if (!roomId) return fail("list-room-bans: room_id is required.");
        const params = banListParams(args);
        const page = await apiClient.listRoomBans(roomId, params);
        return text(
          describeBans(`from sessions of room ${roomId}`, page, params.offset),
        );
      }

      case "remove-ban": {
        const banId = str(args.ban_id);
        if (!banId) return fail("remove-ban: ban_id is required.");
        const before = await findBan(apiClient, banId);
        await apiClient.removeBan(banId);
        const still = await findBan(apiClient, banId);
        if (still) {
          return fail(
            `remove-ban: the API answered success, but ban ${banId} on ${who(still)} is still in the ban list.`,
          );
        }
        return text(
          `Lifted ban ${banId}${before ? ` on ${who(before)}` : ""}; confirmed gone from the ban list. They can join the team's rooms again.`,
        );
      }

      default:
        return fail(`Unknown ban tool: ${toolName}`);
    }
  } catch (error) {
    logger.error("Ban tool failed", { toolName, error: message(error) });
    const msg = message(error);
    if (/\(404\)/.test(msg)) {
      if (toolName === "remove-ban") {
        return fail(
          `remove-ban: no ban ${str(args?.ban_id)} on this team. It may already have been lifted or have expired. Use list-bans for current IDs.`,
        );
      }
      if (toolName === "list-room-bans") {
        return fail(
          `list-room-bans: no room ${str(args?.room_id)} on this team. Use list-rooms for valid IDs.`,
        );
      }
    }
    return fail(`${toolName} failed: ${msg}`);
  }
}
