/**
 * Room settings shared by create-room, update-room and
 * update-default-room-settings (#110).
 *
 * Names follow openapi-stored.yaml; tests/unit/room-settings.test.ts fails when
 * the spec has a setting a tool does not declare. Allowed values and limits
 * come from the API's validation rules, which the spec only gives in prose.
 *
 * Every client loads these for each tool, so descriptions say only what the
 * name does not.
 */

type Schema = Record<string, unknown>;

const flag = (description: string): Schema => ({
  type: "boolean",
  description,
});
const oneOf = (values: string[], description: string): Schema => ({
  type: "string",
  enum: values,
  description,
});
const text = (
  description: string,
  minLength?: number,
  maxLength?: number,
): Schema => ({
  type: "string",
  ...(minLength && { minLength }),
  ...(maxLength && { maxLength }),
  description,
});
const list = (description: string): Schema => ({
  type: "array",
  items: { type: "string" },
  description,
});

const LAYOUTS = ["auto", "tiled"];

/** Settings a room has and the team defaults also have. */
const sharedSettings: Record<string, Schema> = {
  // Joining and leaving
  join_screen_enabled: flag(
    "Let users test speakers, camera and microphone before joining",
  ),
  end_session_enabled: flag('Show the "End session" button'),
  leave_session_enabled: flag('Show the "Leave session" button'),
  rejoin_session_enabled: flag('Show a "Rejoin" link after leaving'),
  lobby_message: text("Text shown while waiting in the lobby", 3, 1000),
  lobby_sound_enabled: flag("Play a sound when someone enters the lobby"),
  simple_notifications_enabled: flag("Notify when others join or leave"),
  connection_message_enabled: flag("Show a message on a weak connection"),
  consent_message_enabled: flag("Show a data-processing consent message"),
  consent_message_type: oneOf(["generic", "custom"], "Which consent message"),
  consent_message: text("Consent text, for consent_message_type custom"),
  checkbox_message: text(
    'Text of the "don\'t show this again" checkbox, for consent_message_type custom',
  ),

  // Audio and video
  hd_video_on_join_enabled: flag("Join with HD video; needs more bandwidth"),
  hd_video_quality: oneOf(
    ["720_1.5", "720_2.5", "1080_2.5", "1080_5.5"],
    "HD video resolution and bitrate",
  ),
  audio_quality: oneOf(["32", "64", "128", "256"], "Audio quality in kbps"),
  audio_autogain_enabled: flag("Automatic gain control"),
  audio_noise_suppression_enabled: flag("Reduce background noise"),
  audio_echo_cancellation_enabled: flag("Remove echo"),
  mute_sound_enabled: flag("Let participants mute the room sound locally"),
  virtual_backgrounds_enabled: flag("Virtual backgrounds on desktop"),

  // Layout and tiles
  layout_mode_on_join: oneOf(
    LAYOUTS,
    "Layout on join: auto enlarges the speaker or shared content, tiled is a grid",
  ),
  layout_mode_switch_enabled: flag("Show the layout switcher"),
  pip_enabled: flag("Picture-in-picture"),
  pin_enabled: flag("Let participants pin a tile"),
  full_screen_enabled: flag("Let participants show a tile full screen"),
  minimize_own_tile_enabled: flag("Let participants minimise their own tile"),
  minimize_own_tile_on_join_enabled: flag("Join with own tile minimised"),
  e2ee_badge_enabled: flag("Show the end-to-end encryption badge"),

  // Branding
  html_title: text("Browser tab title when not in an iframe", 3, 255),
  logo_enabled: flag("Show the logo in the room"),
  custom_logo: text(
    "Logo in the room and its recordings: image URL or base64 (PNG or SVG, max 400x80)",
  ),
  application_logo: text(
    "Logo on the join page: image URL or base64 (PNG or SVG, max 400x80)",
  ),

  // Collaboration
  private_group_chat_enabled: flag(
    "Private group chat; also needs private_group_chat_name and private_group_chat_roles",
  ),
  private_group_chat_name: text("Name of the private group chat", 3, 255),
  private_group_chat_roles: list("Role IDs or names in the group chat"),
  raise_hand_enabled: flag("Let participants raise a hand"),
  invite_participants_enabled: flag('Show the "Invite people" button'),
  whiteboard_enabled: flag("Whiteboard"),
  shared_notes_enabled: flag("Shared notes; not available with e2ee_enabled"),
  qa_default_filter: oneOf(
    ["all", "open", "answered"],
    "Filter the Q&A panel opens with",
  ),
  upvote_qa_enabled: flag("Let participants vote for questions"),
  content_library_enabled: flag("Content library panel"),
  default_content_library: oneOf(
    ["room", "personal"],
    "Library tab that opens first",
  ),
  library_id: text("ID of the content library to use"),

  // Recording
  recordings_layout_mode: oneOf(LAYOUTS, "Layout of recordings"),
  recording_logo_enabled: flag("Show the logo in recordings"),
  participant_names_in_recordings_enabled: flag("Show names in recordings"),
  recording_bookmarks_enabled: flag("Allow bookmarks while recording"),
  recording_breakout_autostart_enabled: flag(
    "Record breakout rooms from the first join",
  ),
  recording_consent_message_enabled: flag(
    "Remind whoever starts a recording that consent may be required",
  ),
  captions_in_recordings_enabled: flag("Show subtitles in recordings"),

  // Transcription
  transcription_auto_start_enabled: flag(
    "Start transcription when the first participant joins",
  ),
  captions_enabled: flag(
    "Let participants turn captions on; needs transcription_enabled",
  ),
  captions_language: oneOf(
    "ar ar-EG bg ca da de en es fi fr it nl pt ro sv tr".split(" "),
    "Language spoken in the room, for captions and transcription",
  ),
};

/** Settings only a single room has. */
const roomOnlySettings: Record<string, Schema> = {
  is_audio_only: flag("Audio only: no cameras or virtual backgrounds"),
  broadcaster_tile_visibility: oneOf(
    ["all", "cam_mic", "cam"],
    "Show tiles of all broadcasters, those with camera or microphone on, or only camera",
  ),
  webhooks: list("Webhook IDs to use for this room (default: all)"),

  breakout_free_movement_enabled: flag(
    "Let everyone move between breakout rooms",
  ),
  breakout_timer_enabled: flag("Show a countdown in breakout rooms"),
  breakout_timer_duration: {
    type: "integer",
    minimum: 1,
    maximum: 1440,
    description: "Breakout countdown in minutes; at most session_length",
  },
  breakout_end_on_timer: flag("Close breakout rooms when the timer ends"),

  whip_enabled: flag(
    "Allow video in from tools such as OBS (WHIP); not available with e2ee_enabled",
  ),
  telephony_phone_number: text("Phone or SIP number to dial into", 8, 25),
  telephony_pin_dtmf: text(
    "PIN tones for the phone bridge; W waits 1 s, w waits 0.5 s",
    3,
    25,
  ),

  restream_enabled: flag("Allow live streaming to another platform"),
  restream_type: oneOf(
    ["youtube", "vimeo", "cloudflare", "custom"],
    "Streaming platform",
  ),
  restream_url: text("RTMP(S) server URL, for restream_type custom"),
  restream_key: text(
    "Stream key. A secret: anything given here stays in the conversation, so suggest the dashboard instead",
  ),
  restream_layout_mode: oneOf(LAYOUTS, "Layout of the stream"),
  hide_tiles_in_restream_enabled: flag("Leave participant video out"),
  restream_logo_enabled: flag("Show the logo in the stream"),
  restream_autostart_enabled: flag(
    "Start streaming when the first participant joins; needs restream_type and restream_key",
  ),
  participant_names_in_restream_enabled: flag("Show names in the stream"),
  restream_consent_message_enabled: flag(
    "Remind whoever starts a stream that consent may be required",
  ),
};

const breakouts = (update: boolean): Schema => ({
  type: "array",
  description: update
    ? "Named breakout rooms. This replaces the whole list: a breakout room left out is deleted. Include the id (see get-room-details) of each one to keep"
    : "Named breakout rooms to set up in advance",
  items: {
    type: "object",
    properties: {
      ...(update && { id: { type: "string" } }),
      name: { type: "string", minLength: 3, maxLength: 30 },
    },
    required: ["name"],
  },
});

export const createRoomSettings: Record<string, Schema> = {
  ...sharedSettings,
  ...roomOnlySettings,
  breakouts: breakouts(false),
};

export const updateRoomSettings: Record<string, Schema> = {
  ...sharedSettings,
  ...roomOnlySettings,
  breakouts: breakouts(true),
};

/**
 * Team defaults that update-default-room-settings did not declare. The meaning
 * is the same as for a room, so descriptions are left to create-room.
 */
export const defaultRoomSettings: Record<string, Schema> = {
  ...Object.fromEntries(
    Object.entries(sharedSettings).map(([name, schema]) => {
      const { description, ...rest } = schema;
      void description;
      return [name, rest];
    }),
  ),
  roles: { type: "array", items: { type: "string" } },
  languages: { type: "array", items: { type: "string" } },
  is_locked: { type: "boolean" },
  session_length: { type: "integer", minimum: 1, maximum: 1440 },
  e2ee_enabled: { type: "boolean" },
  local_mute_enabled: { type: "boolean" },
  global_lock_enabled: { type: "boolean" },
  toolbar_lock_icon_enabled: { type: "boolean" },
  recording_autostart_enabled: { type: "boolean" },
  hide_tiles_in_recordings_enabled: { type: "boolean" },
  hide_tiles_in_recordings_roles: {
    type: "array",
    items: { type: "string" },
  },
  domain: { type: "string", description: "Custom domain of the team" },
  favicon: { type: "string", description: "Image URL or base64" },
};
