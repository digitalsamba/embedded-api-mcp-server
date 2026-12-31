/**
 * Room Management Tools Module
 *
 * This module provides room management tools for the Digital Samba MCP Server.
 * It implements tools for creating, updating, deleting rooms and generating tokens.
 *
 * @module tools/room-management
 */

import { Tool } from "@modelcontextprotocol/sdk/types.js";
// import { z } from 'zod'; // Removed: unused
import {
  DigitalSambaApiClient,
  RoomCreateSettings,
} from "../../digital-samba-api.js";
// Removed enhanced client import - using standard client
import { getApiKeyFromRequest } from "../../auth.js";
import logger from "../../logger.js";
import { compareApplied, verifiedWrite } from "../verified-write.js";
import { normalizeBooleans } from "../../utils.js";
import { getToolAnnotations } from "../../tool-annotations.js";
import {
  createRoomSettings,
  defaultRoomSettings,
  updateRoomSettings,
} from "./room-settings.js";
import { describeUnapplied } from "./unapplied-settings.js";

/**
 * The API has no room name field, so a `name` sent to it is silently dropped (#37). Its own `topic`
 * alias is stored as `description`; do the same with `name` when no description is given.
 * Removes `name` from `settings` and returns a note for the tool result, if one is needed.
 */
export function applyRoomName(
  settings: Record<string, unknown>,
): string | undefined {
  const { name } = settings;
  delete settings.name;

  if (typeof name !== "string" || name.trim() === "") {
    return undefined;
  }

  const { description } = settings;
  if (
    description === undefined ||
    description === null ||
    (typeof description === "string" && description.trim() === "")
  ) {
    settings.description = name;
    return `The API has no room name field, so "${name}" was saved as the room's description.`;
  }

  return `The API has no room name field and a description was also given, so the name "${name}" was not saved.`;
}

/**
 * Register all room management tools
 *
 * @returns Array of MCP Tool definitions
 */
export function registerRoomTools(): Tool[] {
  return [
    {
      name: "create-room",
      description:
        '[Room Management] Create a new room with specified settings. Use when users say: "create a room", "set up a meeting space", "make a new video room", "create a conference room", "set up a virtual meeting room", "create room with toolbar on right". Returns the created room object with ID, join URL, and all settings.',
      annotations: getToolAnnotations("create-room", "Create Room"),
      inputSchema: {
        type: "object",
        properties: {
          name: {
            type: "string",
            minLength: 3,
            maxLength: 100,
            description:
              "Room name. The API has no room name field, so this is stored as the room's description unless a description is also given.",
          },
          description: {
            type: "string",
            maxLength: 500,
            description: "Room description",
          },
          friendly_url: {
            type: "string",
            minLength: 3,
            maxLength: 32,
            description: "Friendly URL for the room",
          },
          privacy: {
            type: "string",
            enum: ["public", "private"],
            default: "public",
            description: "Room privacy setting",
          },
          external_id: {
            type: "string",
            description: "External identifier for the room",
          },
          tags: {
            type: "array",
            items: { type: "string" },
            description:
              "Room tags. These are the only way to make a room targetable by delete-rooms-by-tag; tags cannot be added later, as the update-room endpoint does not accept them.",
          },
          max_participants: {
            type: "number",
            minimum: 2,
            maximum: 2000,
            description: "Maximum number of participants",
          },
          max_broadcasters: {
            type: "number",
            description: "Maximum number of broadcasters",
          },
          is_locked: {
            type: "boolean",
            description: "Whether the room is locked",
          },
          roles: {
            type: "array",
            items: { type: "string" },
            description: "Available roles in the room",
          },
          default_role: {
            type: "string",
            description: "Default role for participants",
          },

          // UI Settings
          topbar_enabled: {
            type: "boolean",
            description: "Show/hide the top bar",
          },
          toolbar_enabled: {
            type: "boolean",
            description: "Show/hide the toolbar",
          },
          toolbar_position: {
            type: "string",
            enum: ["left", "right", "bottom"],
            description: "Position of the toolbar",
          },
          toolbar_color: {
            type: "string",
            description: "Toolbar background color (hex)",
          },
          primary_color: {
            type: "string",
            description: "Primary theme color (hex)",
          },
          background_color: {
            type: "string",
            description: "Room background color (hex)",
          },
          palette_mode: {
            type: "string",
            enum: ["light", "dark"],
            description: "Color theme mode",
          },
          language: {
            type: "string",
            description: "Default UI language (e.g., 'en', 'es-ES', 'de-DE')",
          },
          languages: {
            type: "array",
            items: {
              type: "string",
              enum: [
                "ar-SA",
                "bg-BG",
                "ca-ES",
                "da-DK",
                "de-DE",
                "en",
                "es-ES",
                "fi-FI",
                "fr-FR",
                "it-IT",
                "nb-NO",
                "nl-NL",
                "pt-PT",
                "ro-RO",
                "sv-SE",
                "tr-TR",
                "zh-CN",
                "zh-TW",
              ],
            },
            description:
              "Available languages for participants to choose from. Valid values: ar-SA, bg-BG, ca-ES, da-DK, de-DE, en, es-ES, fi-FI, fr-FR, it-IT, nb-NO, nl-NL, pt-PT, ro-RO, sv-SE, tr-TR, zh-CN, zh-TW",
          },
          language_selection_enabled: {
            type: "boolean",
            description: "Allow users to change language",
          },

          // Meeting features
          audio_on_join_enabled: {
            type: "boolean",
            description: "Auto-enable audio when joining",
          },
          video_on_join_enabled: {
            type: "boolean",
            description: "Auto-enable video when joining",
          },
          screenshare_enabled: {
            type: "boolean",
            description: "Allow screen sharing",
          },
          participants_list_enabled: {
            type: "boolean",
            description: "Show participants list",
          },
          chat_enabled: {
            type: "boolean",
            description: "Enable chat functionality",
          },
          private_chat_enabled: {
            type: "boolean",
            description: "Allow private messages",
          },
          recordings_enabled: {
            type: "boolean",
            description: "Allow recording sessions (enables the record button)",
          },
          recording_autostart_enabled: {
            type: "boolean",
            description:
              "Automatically start recording when the first participant joins",
          },
          polls_enabled: {
            type: "boolean",
            description: "Enable polls functionality",
          },
          qa_enabled: {
            type: "boolean",
            description: "Enable Q&A functionality",
          },
          transcription_enabled: {
            type: "boolean",
            description: "Enable transcription functionality",
          },
          transcription_store_enabled: {
            type: "boolean",
            description: "Store transcripts and summaries",
          },
          auto_pip_enabled: {
            type: "boolean",
            description:
              "Open Picture-in-Picture automatically when participants switch away from the tab or app",
          },
          video_tile_layout_mode: {
            type: "string",
            enum: ["top", "bottom"],
            description:
              "Where participant name and status icons appear on each video tile",
          },
          always_show_names_on_tiles_enabled: {
            type: "boolean",
            description:
              "Always show participant names on their video tiles, not only on hover",
          },
          room_reactions_enabled: {
            type: "boolean",
            description: "Allow participants to use emoji reactions",
          },
          connection_quality_indicator_enabled: {
            type: "boolean",
            description:
              "Show participants their local connection quality indicator",
          },
          video_fit_mode_enabled: {
            type: "boolean",
            description: "Display video streams in full without cropping",
          },
          pin_panels_enabled: {
            type: "boolean",
            description:
              "Allow roles with the permission to force pin content for everyone",
          },
          breakout_return_to_main_room_enabled: {
            type: "boolean",
            description:
              "Allow users to return to the main room from breakout rooms",
          },
          chat_persistence_enabled: {
            type: "boolean",
            description: "Retain and reload public chat across sessions",
          },
          chat_reactions_enabled: {
            type: "boolean",
            description: "Allow reacting to chat messages with emojis",
          },
          chat_reactions_extended_enabled: {
            type: "boolean",
            description: "Enable the expanded emoji set for chat reactions",
          },
          virtual_backgrounds_v2_enabled: {
            type: "boolean",
            description: "Use the new virtual background engine",
          },
          invite_participants_advanced_enabled: {
            type: "boolean",
            description: "Show the 'Invite people' UI by default",
          },
          watermark_enabled: {
            type: "boolean",
            description: "Show a repeated text watermark across the screen",
          },
          watermark_text: {
            type: "string",
            minLength: 3,
            maxLength: 50,
            description:
              "Watermark text, 3-50 characters (letters, numbers, spaces, dashes and underscores)",
          },
          local_mute_enabled: {
            type: "boolean",
            description:
              "Allow participants to mute other participants locally (on their own device only)",
          },
          global_lock_enabled: {
            type: "boolean",
            description: "Enable the room lock control",
          },
          toolbar_lock_icon_enabled: {
            type: "boolean",
            description: "Show the lock icon in the toolbar",
          },
          hide_tiles_in_recordings_enabled: {
            type: "boolean",
            description:
              "Hide the video tiles of some roles in recordings (see hide_tiles_in_recordings_roles)",
          },
          hide_tiles_in_recordings_roles: {
            type: "array",
            items: { type: "string" },
            description:
              "Role names whose video tiles are hidden in recordings (used with hide_tiles_in_recordings_enabled)",
          },
          telephony_enabled: {
            type: "boolean",
            description:
              "Enable phone dial-in for the room (requires telephony on the account's plan)",
          },
          e2ee_enabled: {
            type: "boolean",
            description:
              "Enable end-to-end encryption (depends on the account's plan). While it is on, polls, Q&A, shared notes, transcription and captions, telephony and WHIP are unavailable, chat cannot be sent through the API and chat export is off. Recording and restreaming still work (E2EE is suspended while recording).",
          },
          breakout_rooms_enabled: {
            type: "boolean",
            description: "Enable breakout rooms",
          },
          session_length: {
            type: "integer",
            minimum: 1,
            maximum: 1440,
            description:
              "Maximum session length in minutes (1-1440); null for no limit",
          },
          expires_at: {
            type: "string",
            description:
              "When the room expires, as an ISO 8601 date-time in the future; null for never",
          },
          ...createRoomSettings,
        },
      },
    },
    {
      name: "update-room",
      description:
        '[Room Management] Update an existing room\'s settings. Use when users say: "change room settings", "update the room", "modify room configuration", "edit room details", "change max participants", "rename the room", "change toolbar position", "update room colors", "change room layout". Requires room_id. Returns the updated room object.',
      annotations: getToolAnnotations("update-room", "Update Room Settings"),
      inputSchema: {
        type: "object",
        properties: {
          room_id: {
            type: "string",
            description: "Room ID (required)",
          },
          external_id: {
            type: "string",
            description: "External identifier for the room",
          },
          name: {
            type: "string",
            minLength: 3,
            maxLength: 100,
            description:
              "New room name. The API has no room name field, so this is stored as the room's description unless a description is also given.",
          },
          description: {
            type: "string",
            maxLength: 500,
            description: "Room description",
          },
          friendly_url: {
            type: "string",
            minLength: 3,
            maxLength: 32,
            description: "Friendly URL for the room",
          },
          privacy: {
            type: "string",
            enum: ["public", "private"],
            description: "Room privacy setting",
          },
          max_participants: {
            type: "number",
            minimum: 2,
            maximum: 2000,
            description: "Maximum number of participants",
          },
          max_broadcasters: {
            type: "number",
            description: "Maximum number of broadcasters",
          },
          is_locked: {
            type: "boolean",
            description: "Whether the room is locked",
          },
          roles: {
            type: "array",
            items: { type: "string" },
            description: "Available roles in the room",
          },
          default_role: {
            type: "string",
            description: "Default role for participants",
          },

          // UI Settings
          topbar_enabled: {
            type: "boolean",
            description: "Show/hide the top bar",
          },
          toolbar_enabled: {
            type: "boolean",
            description: "Show/hide the toolbar",
          },
          toolbar_position: {
            type: "string",
            enum: ["left", "right", "bottom"],
            description: "Position of the toolbar",
          },
          toolbar_color: {
            type: "string",
            description: "Toolbar background color (hex)",
          },
          primary_color: {
            type: "string",
            description: "Primary theme color (hex)",
          },
          background_color: {
            type: "string",
            description: "Room background color (hex)",
          },
          palette_mode: {
            type: "string",
            enum: ["light", "dark"],
            description: "Color theme mode",
          },
          language: {
            type: "string",
            description: "Default UI language (e.g., 'en', 'es-ES', 'de-DE')",
          },
          languages: {
            type: "array",
            items: {
              type: "string",
              enum: [
                "ar-SA",
                "bg-BG",
                "ca-ES",
                "da-DK",
                "de-DE",
                "en",
                "es-ES",
                "fi-FI",
                "fr-FR",
                "it-IT",
                "nb-NO",
                "nl-NL",
                "pt-PT",
                "ro-RO",
                "sv-SE",
                "tr-TR",
                "zh-CN",
                "zh-TW",
              ],
            },
            description:
              "Available languages for participants to choose from. Valid values: ar-SA, bg-BG, ca-ES, da-DK, de-DE, en, es-ES, fi-FI, fr-FR, it-IT, nb-NO, nl-NL, pt-PT, ro-RO, sv-SE, tr-TR, zh-CN, zh-TW",
          },
          language_selection_enabled: {
            type: "boolean",
            description: "Allow users to change language",
          },

          // Meeting features
          audio_on_join_enabled: {
            type: "boolean",
            description: "Auto-enable audio when joining",
          },
          video_on_join_enabled: {
            type: "boolean",
            description: "Auto-enable video when joining",
          },
          screenshare_enabled: {
            type: "boolean",
            description: "Allow screen sharing",
          },
          participants_list_enabled: {
            type: "boolean",
            description: "Show participants list",
          },
          chat_enabled: {
            type: "boolean",
            description: "Enable chat functionality",
          },
          private_chat_enabled: {
            type: "boolean",
            description: "Allow private messages",
          },
          recordings_enabled: {
            type: "boolean",
            description: "Allow recording sessions (enables the record button)",
          },
          recording_autostart_enabled: {
            type: "boolean",
            description:
              "Automatically start recording when the first participant joins",
          },
          polls_enabled: {
            type: "boolean",
            description: "Enable polls functionality",
          },
          qa_enabled: {
            type: "boolean",
            description: "Enable Q&A functionality",
          },
          transcription_enabled: {
            type: "boolean",
            description: "Enable transcription functionality",
          },
          transcription_store_enabled: {
            type: "boolean",
            description: "Store transcripts and summaries",
          },
          auto_pip_enabled: {
            type: "boolean",
            description:
              "Open Picture-in-Picture automatically when participants switch away from the tab or app",
          },
          video_tile_layout_mode: {
            type: "string",
            enum: ["top", "bottom"],
            description:
              "Where participant name and status icons appear on each video tile",
          },
          always_show_names_on_tiles_enabled: {
            type: "boolean",
            description:
              "Always show participant names on their video tiles, not only on hover",
          },
          room_reactions_enabled: {
            type: "boolean",
            description: "Allow participants to use emoji reactions",
          },
          connection_quality_indicator_enabled: {
            type: "boolean",
            description:
              "Show participants their local connection quality indicator",
          },
          video_fit_mode_enabled: {
            type: "boolean",
            description: "Display video streams in full without cropping",
          },
          pin_panels_enabled: {
            type: "boolean",
            description:
              "Allow roles with the permission to force pin content for everyone",
          },
          breakout_return_to_main_room_enabled: {
            type: "boolean",
            description:
              "Allow users to return to the main room from breakout rooms",
          },
          chat_persistence_enabled: {
            type: "boolean",
            description: "Retain and reload public chat across sessions",
          },
          chat_reactions_enabled: {
            type: "boolean",
            description: "Allow reacting to chat messages with emojis",
          },
          chat_reactions_extended_enabled: {
            type: "boolean",
            description: "Enable the expanded emoji set for chat reactions",
          },
          virtual_backgrounds_v2_enabled: {
            type: "boolean",
            description: "Use the new virtual background engine",
          },
          invite_participants_advanced_enabled: {
            type: "boolean",
            description: "Show the 'Invite people' UI by default",
          },
          watermark_enabled: {
            type: "boolean",
            description: "Show a repeated text watermark across the screen",
          },
          watermark_text: {
            type: "string",
            minLength: 3,
            maxLength: 50,
            description:
              "Watermark text, 3-50 characters (letters, numbers, spaces, dashes and underscores)",
          },
          local_mute_enabled: {
            type: "boolean",
            description:
              "Allow participants to mute other participants locally (on their own device only)",
          },
          global_lock_enabled: {
            type: "boolean",
            description: "Enable the room lock control",
          },
          toolbar_lock_icon_enabled: {
            type: "boolean",
            description: "Show the lock icon in the toolbar",
          },
          hide_tiles_in_recordings_enabled: {
            type: "boolean",
            description:
              "Hide the video tiles of some roles in recordings (see hide_tiles_in_recordings_roles)",
          },
          hide_tiles_in_recordings_roles: {
            type: "array",
            items: { type: "string" },
            description:
              "Role names whose video tiles are hidden in recordings (used with hide_tiles_in_recordings_enabled)",
          },
          telephony_enabled: {
            type: "boolean",
            description:
              "Enable phone dial-in for the room (requires telephony on the account's plan)",
          },
          e2ee_enabled: {
            type: "boolean",
            description:
              "Enable end-to-end encryption (depends on the account's plan). While it is on, polls, Q&A, shared notes, transcription and captions, telephony and WHIP are unavailable, chat cannot be sent through the API and chat export is off. Recording and restreaming still work (E2EE is suspended while recording).",
          },
          breakout_rooms_enabled: {
            type: "boolean",
            description: "Enable breakout rooms",
          },
          session_length: {
            type: "integer",
            minimum: 1,
            maximum: 1440,
            description:
              "Maximum session length in minutes (1-1440); null for no limit",
          },
          expires_at: {
            type: "string",
            description:
              "When the room expires, as an ISO 8601 date-time in the future; null for never",
          },
          ...updateRoomSettings,
        },
        required: ["room_id"],
      },
    },
    {
      name: "delete-room",
      description:
        '[Room Management] Permanently delete a room. Use when users say: "delete the room", "remove this room", "delete meeting room", "remove conference room", "permanently delete room". Requires room_id. This action cannot be undone.',
      annotations: getToolAnnotations("delete-room", "Delete Room"),
      inputSchema: {
        type: "object",
        properties: {
          room_id: {
            type: "string",
            description: "Room ID (required)",
          },
          delete_resources: {
            type: "boolean",
            description:
              "Also delete all session content (chats, Q&A, transcripts, recordings) for the room. Defaults to false.",
          },
          delete_history: {
            type: "boolean",
            description:
              "Also anonymise participant PII for all archived participants of the room. Defaults to false.",
          },
          delete_library: {
            type: "boolean",
            description:
              "Also delete the room's content library. Defaults to false.",
          },
        },
        required: ["room_id"],
      },
    },
    {
      name: "delete-rooms-by-tag",
      description:
        '[Room Management] Delete ALL rooms matching one or more tags. Use when users say: "delete rooms by tag", "bulk delete rooms", "remove all rooms tagged X". Requires tags (tag name or array of tag names that exist for the team). Optionally deletes session content, participant history, and content libraries. This action cannot be undone.',
      annotations: getToolAnnotations(
        "delete-rooms-by-tag",
        "Delete Rooms by Tag",
      ),
      inputSchema: {
        type: "object",
        properties: {
          tags: {
            type: "array",
            items: { type: "string" },
            minItems: 1,
            description:
              "Tag names to match. All rooms with these tags are deleted. Tags must exist for the team.",
          },
          delete_resources: {
            type: "boolean",
            description:
              "Also delete all session content for matching rooms. Defaults to false.",
          },
          delete_history: {
            type: "boolean",
            description:
              "Also anonymise participant PII for matching rooms. Defaults to false.",
          },
          delete_library: {
            type: "boolean",
            description:
              "Also delete the content library for matching rooms. Defaults to false.",
          },
        },
        required: ["tags"],
      },
    },
    {
      name: "generate-token",
      description:
        '[Room Management] Generate an access token for users to join a room. Use when users say: "create a join link", "generate access token", "create invite link", "get room access", "invite someone to room", "create moderator link". Requires room_id. Returns a token with join URL. IMPORTANT: Always use unique external_id values for each user to support single-session enforcement if enabled on the account.',
      annotations: getToolAnnotations(
        "generate-token",
        "Generate Access Token",
      ),
      inputSchema: {
        type: "object",
        properties: {
          room_id: {
            type: "string",
            description: "Room ID (required)",
          },
          user_name: {
            type: "string",
            minLength: 1,
            maxLength: 100,
            description: "User name for the token",
          },
          role: {
            type: "string",
            description: "User role (e.g., moderator, participant)",
          },
          external_id: {
            type: "string",
            description:
              "External user ID - Use this to enforce single session per user. When the account has 'single session per external ID' enabled, users with the same external ID will be disconnected from other sessions when joining",
          },
          initials: {
            type: "string",
            description: "User initials to display (e.g., 'JD' for John Doe)",
          },
          avatar: {
            type: "string",
            description: "Avatar URL for the user",
          },
          breakout_id: {
            type: "string",
            description: "Breakout room ID to join directly",
          },
          not_before: {
            type: "string",
            description:
              "Token not valid before this date/time (ISO 8601 format)",
          },
          expiration: {
            type: "number",
            description: "Token expiration time in minutes from creation",
          },
        },
        required: ["room_id"],
      },
    },
    {
      name: "get-default-room-settings",
      description:
        '[Room Management] Get the default settings that are automatically applied to all new rooms. Use when users say: "show default room settings", "what are the default settings", "get room defaults", "show room template settings". Returns all default configuration options.',
      annotations: getToolAnnotations(
        "get-default-room-settings",
        "Get Default Room Settings",
      ),
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "update-default-room-settings",
      description:
        '[Room Management] Update the default settings template for all future rooms. Use when users say: "change default room settings", "update room defaults", "modify default configuration", "set default language", "change default room template". Requires settings object; settings mean the same as in create-room. Affects only new rooms created after this change.',
      annotations: getToolAnnotations(
        "update-default-room-settings",
        "Update Default Room Settings",
      ),
      inputSchema: {
        type: "object",
        properties: {
          settings: {
            type: "object",
            description: "Settings object with configuration options",
            properties: {
              language: { type: "string" },
              language_selection_enabled: { type: "boolean" },
              topbar_enabled: { type: "boolean" },
              toolbar_enabled: { type: "boolean" },
              toolbar_position: {
                type: "string",
                enum: ["left", "right", "bottom"],
              },
              toolbar_color: { type: "string" },
              primary_color: { type: "string" },
              background_color: { type: "string" },
              palette_mode: {
                type: "string",
                enum: ["light", "dark"],
              },
              audio_on_join_enabled: { type: "boolean" },
              video_on_join_enabled: { type: "boolean" },
              screenshare_enabled: { type: "boolean" },
              participants_list_enabled: { type: "boolean" },
              chat_enabled: { type: "boolean" },
              private_chat_enabled: { type: "boolean" },
              recordings_enabled: { type: "boolean" },
              polls_enabled: { type: "boolean" },
              qa_enabled: { type: "boolean" },
              transcription_enabled: { type: "boolean" },
              transcription_store_enabled: { type: "boolean" },
              auto_pip_enabled: { type: "boolean" },
              video_tile_layout_mode: {
                type: "string",
                enum: ["top", "bottom"],
              },
              always_show_names_on_tiles_enabled: { type: "boolean" },
              room_reactions_enabled: { type: "boolean" },
              connection_quality_indicator_enabled: { type: "boolean" },
              video_fit_mode_enabled: { type: "boolean" },
              pin_panels_enabled: { type: "boolean" },
              chat_persistence_enabled: { type: "boolean" },
              chat_reactions_enabled: { type: "boolean" },
              chat_reactions_extended_enabled: { type: "boolean" },
              virtual_backgrounds_v2_enabled: { type: "boolean" },
              invite_participants_advanced_enabled: { type: "boolean" },
              watermark_enabled: { type: "boolean" },
              watermark_text: {
                type: "string",
                minLength: 3,
                maxLength: 50,
              },
              max_participants: {
                type: "number",
                description:
                  "Has no effect: not a team default setting (set it per room with create-room / update-room)",
              },
              max_broadcasters: {
                type: "number",
                description:
                  "Has no effect: not a team default setting (set it per room with create-room / update-room)",
              },
              default_role: { type: "string" },
              ...defaultRoomSettings,
            },
          },
        },
        required: ["settings"],
      },
    },
    // Reader tools for room resources (hybrid approach for Claude Desktop compatibility)
    {
      name: "list-rooms",
      description:
        '[Room Management - TOOL] List all rooms in your account. Use when users say: "show rooms", "list rooms", "show all rooms", "get rooms", "display rooms", "view rooms", "list meeting rooms", "get room list", "what rooms exist", "room directory", "all rooms", "my rooms". This TOOL provides the same data as the digitalsamba://rooms resource but is accessible to AI assistants. Returns array of room objects with IDs, names, settings, and join URLs.',
      annotations: getToolAnnotations("list-rooms", "List All Rooms"),
      inputSchema: {
        type: "object",
        properties: {
          limit: {
            type: "number",
            description: "Maximum number of rooms to return",
          },
          offset: {
            type: "number",
            description: "Number of rooms to skip for pagination",
          },
        },
      },
    },
    {
      name: "get-room-details",
      description:
        '[Room Management - TOOL] Get complete details for a specific room. Use when users say: "show room details", "get room info", "room configuration", "room settings", "what are room parameters", "describe room". Requires room_id. This TOOL provides the same data as the digitalsamba://rooms/{room_id} resource. Returns full room object with all settings, max participants, features, and URLs.',
      annotations: getToolAnnotations("get-room-details", "Get Room Details"),
      inputSchema: {
        type: "object",
        properties: {
          room_id: {
            type: "string",
            description: "Room ID (required)",
          },
        },
        required: ["room_id"],
      },
    },
    {
      name: "list-live-rooms",
      description:
        '[Room Management - TOOL] List all rooms currently with active participants. Use when users say: "show live rooms", "active meetings", "rooms with participants", "current sessions", "who is online", "active rooms", "ongoing meetings". This TOOL provides the same data as the digitalsamba://rooms/live resource. Returns rooms with participant counts and session duration.',
      annotations: getToolAnnotations("list-live-rooms", "List Live Rooms"),
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "list-room-participants",
      description:
        '[Room Management] List the participants of a room across all its sessions, past and live. Use when users say: "who attended this room", "participants of the room", "attendance for room", "who joined the meeting room last week". Requires room_id. Filter by session_id, live (only those in the room now), date_start/date_end (YYYY-MM-DD). Paginated: limit (max 500), offset, order by join time.',
      annotations: getToolAnnotations(
        "list-room-participants",
        "List Room Participants",
      ),
      inputSchema: {
        type: "object",
        properties: {
          room_id: { type: "string", description: "The ID of the room" },
          session_id: {
            type: "string",
            description: "Only participants of this session",
          },
          live: {
            type: "boolean",
            description:
              "true: only participants in the room now; false: only past ones",
          },
          date_start: {
            type: "string",
            description: "Joined on or after this date (YYYY-MM-DD)",
          },
          date_end: {
            type: "string",
            description: "Joined on or before this date (YYYY-MM-DD)",
          },
          limit: {
            type: "number",
            description: "Maximum number to return (default and max 500)",
          },
          offset: { type: "number", description: "Number to skip" },
          order: {
            type: "string",
            enum: ["asc", "desc"],
            description: "Order by join time (default desc)",
          },
        },
        required: ["room_id"],
      },
    },
    {
      name: "delete-room-resources",
      description:
        '[Room Management] Permanently delete all content from every session of a room while keeping the room: recordings, chat, transcripts and their summaries, Q&A, polls and quizzes (the polls and quizzes themselves, not only their results), restreams, shared files, breakout rooms, banned participants and the shared notes. Use when users say: "clear everything from this room", "wipe the room content but keep the room", "delete all room data". Requires room_id. Optional delete_history anonymises archived participants; delete_library also deletes the room\'s content library. Refused while the room has a live session. Cannot be undone.',
      annotations: getToolAnnotations(
        "delete-room-resources",
        "Delete Room Resources",
      ),
      inputSchema: {
        type: "object",
        properties: {
          room_id: { type: "string", description: "The ID of the room" },
          delete_history: {
            type: "boolean",
            description:
              "Also anonymise the personal data of all archived participants of the room (default false)",
          },
          delete_library: {
            type: "boolean",
            description:
              "Also delete the room's content library and the personal libraries of its participants (default false)",
          },
        },
        required: ["room_id"],
      },
    },
    {
      name: "list-live-participants",
      description:
        '[Room Management - TOOL] List all rooms with detailed participant information. Use when users say: "show who is in meetings", "list participants in all rooms", "active participants", "who is in which room", "all attendees". This TOOL provides the same data as the digitalsamba://rooms/live/participants resource. Returns rooms with full participant details including names and join times.',
      annotations: getToolAnnotations(
        "list-live-participants",
        "List Live Participants",
      ),
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
  ];
}

function declaredSettings(toolName: string): Set<string> {
  const tool = registerRoomTools().find((t) => t.name === toolName);
  return new Set(Object.keys(tool?.inputSchema.properties ?? {}));
}

/**
 * Execute a room management tool
 *
 * This function handles the execution of room-related tools such as creating,
 * updating, deleting rooms, and generating access tokens. It manages API client
 * creation and error handling for all room operations.
 *
 * @param {string} toolName - Name of the tool to execute
 * @param {any} args - Tool arguments specific to each tool
 * @param {any} request - MCP request object containing session context
 * @param {Object} options - Execution options
 * @param {string} options.apiUrl - Digital Samba API base URL
 * @param {any} [options.apiCache] - Cache instance for API responses
 * @param {boolean} [options.enableConnectionManagement] - Enable connection pooling
 * @param {boolean} [options.enableTokenManagement] - Enable automatic token refresh
 * @param {boolean} [options.enableResourceOptimization] - Enable resource optimization
 * @param {number} [options.connectionPoolSize] - Size of connection pool
 * @returns {Promise<Object>} Tool execution result with content array
 *
 * @example
 * // Create a room
 * const result = await executeRoomTool('create-room', {
 *   name: 'Team Meeting',
 *   privacy: 'private',
 *   max_participants: 50
 * }, request, { apiUrl: 'https://api.digitalsamba.com/api/v1' });
 *
 * @example
 * // Generate access token
 * const result = await executeRoomTool('generate-token', {
 *   room_id: 'room-123',
 *   user_name: 'John Doe',
 *   role: 'moderator'
 * }, request, { apiUrl: 'https://api.digitalsamba.com/api/v1' });
 *
 * @since 1.0.0
 */
export async function executeRoomTool(
  toolName: string,
  args: any,
  request: any,
  options: {
    apiUrl: string;
    apiCache?: any;
    enableConnectionManagement?: boolean;
    enableTokenManagement?: boolean;
    enableResourceOptimization?: boolean;
    connectionPoolSize?: number;
  },
): Promise<any> {
  const { apiUrl, apiCache } = options;

  // Get API key from session context
  const apiKey = getApiKeyFromRequest(request);
  if (!apiKey) {
    return {
      content: [
        {
          type: "text",
          text: "No API key found. Please include an Authorization header with a Bearer token.",
        },
      ],
      isError: true,
    };
  }

  // Create API client with the provided key
  logger.debug("Creating API client with key", {
    apiKeyLength: apiKey ? apiKey.length : 0,
    apiUrl,
  });

  // Use standard API client
  const client = new DigitalSambaApiClient(apiKey, apiUrl, apiCache);

  switch (toolName) {
    case "create-room": {
      const { room_id, ...settings } = args; // Extract all settings except room_id
      void room_id; // room_id is ignored in room creation since it's generated by the API

      logger.info("Creating room", {
        roomName: settings.name,
        privacy: settings.privacy,
      });

      try {
        const nameNote = applyRoomName(settings);

        // Ensure privacy field has a default value
        if (!settings.privacy) {
          settings.privacy = "public";
        }

        // Normalize boolean values (Claude sometimes sends 0/1 instead of true/false)
        const normalizedSettings = normalizeBooleans(settings);

        // Create room with all provided settings (args already in snake_case)
        const room = await client.createRoom(
          normalizedSettings as RoomCreateSettings,
        );
        logger.info("Room created successfully", { roomId: room.id });

        return {
          content: [
            {
              type: "text",
              text: [
                `Room created successfully!`,
                nameNote,
                describeUnapplied(
                  normalizedSettings,
                  room,
                  declaredSettings("create-room"),
                ),
                JSON.stringify(room, null, 2),
              ]
                .filter(Boolean)
                .join("\n\n"),
            },
          ],
        };
      } catch (error) {
        logger.error("Error creating room", {
          error: error instanceof Error ? error.message : String(error),
        });

        return {
          content: [
            {
              type: "text",
              text: `Error creating room: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }

    case "update-room": {
      const { room_id, ...settings } = args; // Extract room_id and all other settings

      if (!room_id) {
        return {
          content: [{ type: "text", text: "Room ID is required." }],
          isError: true,
        };
      }

      logger.info("Updating room", {
        roomId: room_id,
        settings: Object.keys(settings), // Log which settings are being updated
      });

      try {
        const nameNote = applyRoomName(settings);

        // Normalize boolean values (Claude sometimes sends 0/1 instead of true/false)
        const normalizedSettings = normalizeBooleans(settings);

        // Update room with all provided settings (args already in snake_case)
        const room = await client.updateRoom(
          room_id,
          normalizedSettings as Partial<RoomCreateSettings>,
        );
        logger.info("Room updated successfully", { roomId: room.id });

        return {
          content: [
            {
              type: "text",
              text: [
                `Room updated successfully!`,
                nameNote,
                describeUnapplied(
                  normalizedSettings,
                  room,
                  declaredSettings("update-room"),
                ),
                JSON.stringify(room, null, 2),
              ]
                .filter(Boolean)
                .join("\n\n"),
            },
          ],
        };
      } catch (error) {
        logger.error("Error updating room", {
          roomId: room_id,
          error: error instanceof Error ? error.message : String(error),
        });

        return {
          content: [
            {
              type: "text",
              text: `Error updating room: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }

    case "delete-room": {
      const { room_id, delete_resources, delete_history, delete_library } =
        args;

      if (!room_id) {
        return {
          content: [{ type: "text", text: "Room ID is required." }],
          isError: true,
        };
      }

      logger.info("Deleting room", { roomId: room_id });

      try {
        const options = normalizeBooleans({
          delete_resources,
          delete_history,
          delete_library,
        });
        const hasOptions = Object.values(options).some((v) => v !== undefined);
        await client.deleteRoom(room_id, hasOptions ? options : undefined);
        logger.info("Room deleted successfully", { roomId: room_id });

        return {
          content: [
            {
              type: "text",
              text: `Room ${room_id} deleted successfully!`,
            },
          ],
        };
      } catch (error) {
        logger.error("Error deleting room", {
          roomId: room_id,
          error: error instanceof Error ? error.message : String(error),
        });

        return {
          content: [
            {
              type: "text",
              text: `Error deleting room: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }

    case "delete-rooms-by-tag": {
      const { tags, delete_resources, delete_history, delete_library } = args;

      if (!tags || (Array.isArray(tags) && tags.length === 0)) {
        return {
          content: [{ type: "text", text: "At least one tag is required." }],
          isError: true,
        };
      }

      logger.info("Deleting rooms by tag", { tags });

      try {
        const options = normalizeBooleans({
          delete_resources,
          delete_history,
          delete_library,
        });
        await client.deleteRoomsByTag({ tags, ...options });
        logger.info("Room deletion by tag accepted", { tags });

        // The endpoint answers 202 with an empty body: the deletion is
        // asynchronous and the API reports no count. Claiming rooms were
        // deleted would be a guess, and an unmatched tag is indistinguishable
        // from a matched one, which matters a great deal for a bulk delete.
        const label = Array.isArray(tags) ? tags.join(", ") : tags;
        return {
          content: [
            {
              type: "text",
              text:
                `The API accepted a request to delete all rooms tagged: ${label}. ` +
                `Deletion is asynchronous and the API returns no count, so this ` +
                `does not confirm that any room matched or was deleted. ` +
                `Use list-rooms to check the result.`,
            },
          ],
        };
      } catch (error) {
        logger.error("Error deleting rooms by tag", {
          tags,
          error: error instanceof Error ? error.message : String(error),
        });

        return {
          content: [
            {
              type: "text",
              text: `Error deleting rooms by tag: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }

    case "generate-token": {
      const {
        room_id,
        user_name,
        role,
        external_id,
        initials,
        avatar,
        breakout_id,
        not_before,
        expiration,
      } = args;

      // Validate required fields
      if (!room_id) {
        throw new Error("room_id is required");
      }

      logger.info("Generating room token", {
        roomId: room_id,
        userName: user_name,
        role,
      });

      try {
        // Generate token options
        const tokenOptions = {
          u: user_name || undefined,
          role: role || undefined,
          ud: external_id || undefined,
          initials: initials || undefined,
          avatar: avatar || undefined,
          breakoutId: breakout_id || undefined,
          nbf: not_before || undefined,
          exp: expiration || undefined,
        };

        // Generate token - simplified version for MCP
        let token;
        if (request.sessionId) {
          // Use standard token generation
          token = await client.generateRoomToken(room_id, tokenOptions);
          logger.info("Generated token", {
            roomId: room_id,
            expiresAt: token.expiresAt,
          });
        } else {
          // Standard token generation
          token = await client.generateRoomToken(room_id, tokenOptions);
        }
        logger.info("Token generated successfully", { roomId: room_id });

        return {
          content: [
            {
              type: "text",
              text: `Token generated successfully!\n\n${JSON.stringify(token, null, 2)}`,
            },
          ],
        };
      } catch (error) {
        logger.error("Error generating token", {
          roomId: room_id,
          error: error instanceof Error ? error.message : String(error),
        });

        return {
          content: [
            {
              type: "text",
              text: `Error generating token: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }

    case "get-default-room-settings": {
      logger.info("Getting default room settings");

      try {
        const settings = await client.getDefaultRoomSettings();

        return {
          content: [
            {
              type: "text",
              text: `Default room settings retrieved successfully:\n\n${JSON.stringify(settings, null, 2)}`,
            },
          ],
        };
      } catch (error) {
        logger.error("Error getting default room settings", {
          error: error instanceof Error ? error.message : error,
        });

        return {
          content: [
            {
              type: "text",
              text: `Error getting default room settings: ${error instanceof Error ? error.message : "Unknown error"}`,
            },
          ],
          isError: true,
        };
      }
    }

    case "update-default-room-settings": {
      const { settings } = args;

      logger.info("Updating default room settings", {
        settingsKeys: Object.keys(settings || {}),
      });

      try {
        // Normalize boolean values (Claude sometimes sends 0/1 instead of true/false)
        const normalizedSettings = normalizeBooleans(settings || {});

        // Settings already in snake_case from schema
        const updatedSettings =
          await client.updateDefaultRoomSettings(normalizedSettings);

        // The endpoint validates only the team settings it knows and drops
        // the rest (max_participants and max_broadcasters, for example, are
        // room-level only) while returning 200. The response is the full
        // settings object, so check each requested key against it.
        const { applied, ignored, differs } = compareApplied(
          normalizedSettings,
          updatedSettings,
        );
        const lines = [
          applied.length
            ? `Applied: ${applied.join(", ")}`
            : "Nothing was applied.",
        ];
        if (ignored.length) {
          lines.push(
            `NOT applied, not a team default setting: ${ignored.join(", ")}`,
          );
        }
        for (const d of differs) {
          lines.push(
            `Stored value differs for ${d.key}: requested ${JSON.stringify(d.requested)}, now ${JSON.stringify(d.stored)}`,
          );
        }

        return {
          content: [
            {
              type: "text",
              text: `${lines.join("\n")}\n\nDefault room settings now:\n\n${JSON.stringify(updatedSettings, null, 2)}`,
            },
          ],
          ...(ignored.length ? { isError: true } : {}),
        };
      } catch (error) {
        logger.error("Error updating default room settings", {
          error: error instanceof Error ? error.message : error,
        });

        return {
          content: [
            {
              type: "text",
              text: `Error updating default room settings: ${error instanceof Error ? error.message : "Unknown error"}`,
            },
          ],
          isError: true,
        };
      }
    }

    // Reader tools for resources (hybrid approach)
    case "list-rooms": {
      logger.info("Listing rooms");

      try {
        const { limit, offset } = args;
        const rooms = await client.listRooms({ limit, offset });
        logger.info("Fetched rooms successfully", { count: rooms.data.length });

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(rooms, null, 2),
            },
          ],
        };
      } catch (error) {
        logger.error("Error listing rooms", {
          error: error instanceof Error ? error.message : String(error),
        });

        return {
          content: [
            {
              type: "text",
              text: `Error listing rooms: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }

    case "get-room-details": {
      const { room_id } = args;

      if (!room_id) {
        return {
          content: [{ type: "text", text: "Room ID is required." }],
          isError: true,
        };
      }

      logger.info("Getting room details", { roomId: room_id });

      try {
        const room = await client.getRoom(room_id);
        logger.info("Fetched room details successfully", { roomId: room_id });

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(room, null, 2),
            },
          ],
        };
      } catch (error) {
        logger.error("Error getting room details", {
          roomId: room_id,
          error: error instanceof Error ? error.message : String(error),
        });

        return {
          content: [
            {
              type: "text",
              text: `Error getting room details: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }

    case "list-live-rooms": {
      logger.info("Listing live rooms");

      try {
        const liveRooms = await client.getLiveRooms();
        logger.info("Fetched live rooms successfully", {
          count: liveRooms.data.length,
        });

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(liveRooms, null, 2),
            },
          ],
        };
      } catch (error) {
        logger.error("Error listing live rooms", {
          error: error instanceof Error ? error.message : String(error),
        });

        return {
          content: [
            {
              type: "text",
              text: `Error listing live rooms: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }

    case "list-room-participants": {
      const {
        room_id,
        session_id,
        live,
        date_start,
        date_end,
        limit,
        offset,
        order,
      } = args;
      try {
        const liveFlag = normalizeBooleans({ live }).live;
        const page = await client.listRoomParticipants(room_id, {
          ...(session_id && { session_id }),
          ...(liveFlag !== undefined && { live: liveFlag }),
          ...(date_start && { date_start }),
          ...(date_end && { date_end }),
          ...(limit !== undefined && { limit }),
          ...(offset !== undefined && { offset }),
          ...(order && { order }),
        });
        const rows = page?.data ?? [];
        const total = page?.total_count ?? rows.length;
        return {
          content: [
            {
              type: "text",
              text:
                rows.length === 0
                  ? `No participants found in room ${room_id} for these filters.`
                  : `Showing ${rows.length} of ${total} participant(s) in room ${room_id}:\n\n` +
                    JSON.stringify(page, null, 2),
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error("Error listing room participants", {
          roomId: room_id,
          error: message,
        });
        return {
          content: [
            {
              type: "text",
              text: `Error listing room participants: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }

    case "delete-room-resources": {
      const { room_id, delete_history, delete_library } = args;
      const flags = normalizeBooleans({ delete_history, delete_library });
      const hasFlags = Object.values(flags).some((v) => v !== undefined);
      logger.info("Deleting room resources", { roomId: room_id, ...flags });

      return verifiedWrite({
        required: { room_id: room_id?.trim?.() },
        describe: `the content of room ${room_id}`,
        verb: "Deleted",
        errorLabel: "deleting room resources",
        action: () =>
          client.deleteRoomResources(room_id, hasFlags ? flags : undefined),
        verify: async () => {
          // The resources flags do not cover recordings, so count those too.
          const [resources, recordings] = await Promise.all([
            client.getRoomResources(room_id),
            client.listRecordings({ room_id, limit: 1 }),
          ]);
          const left = Object.entries(resources ?? {})
            .filter(([key, value]) => key.startsWith("has_") && value === true)
            .map(([key]) => key.slice(4));
          const recordingCount = Number(recordings?.total_count ?? 0);
          if (recordingCount > 0) left.push(`${recordingCount} recording(s)`);
          return {
            landed: left.length === 0,
            evidence:
              left.length === 0
                ? "the room now reports no recordings, transcripts, chat, Q&A, polls, quizzes or shared notes"
                : `the room still reports: ${left.join(", ")}`,
          };
        },
      });
    }

    case "list-live-participants": {
      logger.info("Listing live participants across all rooms");

      try {
        const liveRooms = await client.getLiveRoomsWithParticipants();
        logger.info("Fetched live participants successfully", {
          count: liveRooms.data.length,
        });

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(liveRooms, null, 2),
            },
          ],
        };
      } catch (error) {
        logger.error("Error listing live participants", {
          error: error instanceof Error ? error.message : String(error),
        });

        return {
          content: [
            {
              type: "text",
              text: `Error listing live participants: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }

    default:
      throw new Error(`Unknown room tool: ${toolName}`);
  }
}
