/**
 * Participant ban resources (#82), matching the list-bans and list-room-bans
 * reader tools.
 *
 * - digitalsamba://bans: the team's bans still in effect
 * - digitalsamba://rooms/{roomId}/bans: bans made in a room's sessions
 *
 * Each read returns the first page (up to 100 bans); the tools page further.
 *
 * @module resources/bans
 */

import {
  ErrorCode,
  McpError,
  Resource,
} from "@modelcontextprotocol/sdk/types.js";
import { DigitalSambaApiClient } from "../../digital-samba-api.js";
import { BAN_NOTE } from "../../tools/ban-management/index.js";

export const ROOM_BANS_URI = /^digitalsamba:\/\/rooms\/([^/]+)\/bans$/;

export function registerBanResources(): Resource[] {
  return [
    {
      uri: "digitalsamba://bans",
      name: "participant-bans",
      description: `[Bans] Participants currently banned from the team's rooms (first 100). ${BAN_NOTE}`,
      mimeType: "application/json",
    },
    {
      uri: "digitalsamba://rooms/{roomId}/bans",
      name: "room-bans",
      description:
        "[Bans] Bans still in effect that were made in a room's sessions (first 100). Works for deleted rooms too.",
      mimeType: "application/json",
    },
  ];
}

export async function handleBanResource(
  uri: string,
  apiClient: DigitalSambaApiClient,
): Promise<{ contents: { uri: string; mimeType: string; text: string }[] }> {
  let page;
  if (uri === "digitalsamba://bans") {
    page = await apiClient.listTeamBans();
  } else {
    const match = ROOM_BANS_URI.exec(uri);
    if (!match) {
      throw new McpError(
        ErrorCode.InvalidRequest,
        `Unknown ban resource: ${uri}`,
      );
    }
    page = await apiClient.listRoomBans(decodeURIComponent(match[1]));
  }
  return {
    contents: [
      {
        uri,
        mimeType: "application/json",
        text: JSON.stringify(page, null, 2),
      },
    ],
  };
}
