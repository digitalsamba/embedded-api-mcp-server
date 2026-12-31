# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.11.0] - 2026-12-31

The start page shows what you can ask and what has changed. An hourly check now
tells us if people can no longer sign in. No tools added or removed.

### Added

- The start page shows example questions and a short "What's New" list, kept in
  `src/whats-new.ts`. A test fails when a minor release is missing from it.
- The start page has a description and link preview tags.
- A scheduled check that signing in to production works
  (`scripts/oauth-canary.mjs`). It opens an issue when it fails (#75).

### Changed

- The start page links to the changelog, blog posts and support in place of the
  health check and OAuth metadata.

### Fixed

- A connection in use for a full year is now asked to sign in again. Its
  session used to outlast the Digital Samba token behind it, so every call
  failed instead.
- The start page's status follows `/health`. It always said "Server
  operational" before.

## [1.10.0] - 2026-12-31

Ask what went wrong in a call and get the answer from one tool,
`investigate-session`. Assistants also get short instructions on connecting, so
they find the right tool sooner. No tools removed or renamed.

### Added

- `investigate-session`: what happened in a call, in one read. It returns the
  session's facts, its participants and their call problems, and finds the
  latest finished session when no ID is given. Tool count: **173** (#118).
- The server sends `instructions` when a client connects. Clients that load
  tools on demand use them to decide when to look for ours. They name only the
  tools the connection has, and say so when it is read-only or limited to some
  groups (#118).

### Changed

- Tool descriptions: tools that return the same data now say so
  (`get-session-details`, `get-session-statistics`,
  `get-session-statistics-details` and `get-session-analytics`;
  `get-usage-statistics` and `get-usage-analytics`), and the `- TOOL` label is
  gone (#118).

### Fixed

- `get-participant-diagnostics` no longer returns `problems: false` for a
  participant it could not check because of the API's rate limit.
- `get-session-diagnostics` no longer counts a participant as having a problem
  only because their client log is empty, when their WebRTC stats are fine.
- `get-recordings` no longer claims to filter by date, and
  `get-usage-analytics` no longer claims to return growth rates. Neither they
  nor `get-usage-statistics` send the assistant to a resource, which many
  clients cannot read (#118).

## [1.9.0] - 2026-12-31

Choose in the server URL what an assistant may use: read-only mode and tool
groups. The room tools now cover every setting in the API. No tools added or
removed, and connections without parameters keep every tool.

### Added

- A connection can be limited with parameters on the server URL:
  `read_only=true` leaves only tools that read, and `groups=rooms,sessions`
  leaves only those tool groups and their resources. The default is still every
  tool. The `session_start` log line records the limits (#109).
- The start page shows how to limit the tools.
- `create-room` and `update-room` declare every room setting in the API (75 more
  each), and `update-default-room-settings` every team default (67 more), with
  the allowed values. They were passed on before, but clients could not know
  they existed (#110).
- `list-room-sessions` takes a `live` filter, so the running session's id can be
  found before calling `end-session`.

### Changed

- `search-libraries` and `verify-library-id` are now marked read-only.
- `update-default-room-settings` is now marked destructive: it changes the
  defaults for the whole team, so clients may ask before running it.

### Fixed

- The setup commands on the server's start page show that server's own address.
  The dev server's page used to give out the production one.
- `create-room` and `update-room` list settings the API accepted but did not
  store, such as `html_title` on a plan without white labelling. They used to
  report plain success.
- On/off settings sent as `1` or `"true"` are now converted for every
  `*_enabled` setting. Only a fixed list was covered.
- The CLI no longer overrides `DIGITAL_SAMBA_API_URL` with production when
  `--api-url` is not given.
- README: a sign-in lasts 30 days and is extended with use, not 24 hours.

### Security

- Updated dependencies with known vulnerabilities. `hono` is the only one that
  ships with the server; the others are development tools.

## [1.8.1] - 2026-12-11

The usage log can now say who opens each session and count OAuth users per
team. No tools added or removed, and nothing changes for clients.

### Added

- A `session_start {json}` log line for each new MCP session, with the auth
  type (`oauth`, `key` or `none`), the caller fingerprint and the client
  name/version. The `Session initialized` line is kept (#102, #103).

### Changed

- For OAuth sessions, the `caller` fingerprint in `tool_call` and
  `session_start` lines is now taken from the token's team
  (`team:<public_id>` scope), so one team keeps one caller across sign-ins.
  Developer-key callers are unchanged (#102, #103).

## [1.8.0] - 2026-12-08

Codex and the ChatGPT desktop app can now sign in, and the setup guides match
how each client is connected today. No tools added or removed.

### Fixed

- `/oauth/token` accepts the client ID from an HTTP Basic `Authorization`
  header. Codex and the ChatGPT desktop app authenticate that way and leave
  `client_id` out of the form body, so their sign-in failed at the token
  exchange with `invalid_request` (#99).

### Added

- Setup guides for ChatGPT (web and desktop app) and Codex, in the README and
  on the setup page (#97, #98, #100).

### Changed

- The Claude guide covers claude.ai and Claude Desktop and uses custom
  connectors in place of `claude_desktop_config.json` (#97).
- The server URL is shown with its `/mcp` path in the README's Server URL line,
  the Quick Start table and the setup page's Quick Connect box (#97).
- The ChatGPT guide on the setup page uses the OpenAI logo (#98).

## [1.7.1] - 2026-12-07

Wording only; no behaviour change.

### Changed

- Em dashes replaced with plain punctuation in the landing page, README, tool
  descriptions (`publish-poll-results`, `copy-library-content`) and tool result
  messages (write read-back confirmations, `update-role`'s not-applied note).
  The diagnostics log patterns keep theirs, as they must match the webapp's log
  lines verbatim (#95).

## [1.7.0] - 2026-12-07

Participant ban management, on top of the ban endpoints in the 2026-12-04
API release.

### Added

- **Participant bans** (#82):
  - `list-bans`: participants currently banned from the team's rooms.
  - `list-room-bans`: bans still in effect that were made in a room's sessions
    (works for deleted rooms too).
  - `remove-ban` (destructive): lifts a ban; confirmed by reading the team ban
    list back.
  - Reader resources `digitalsamba://bans` and
    `digitalsamba://rooms/{roomId}/bans`.

  Tool count: **172** (was 169). Resources: **41** (was 39). No tool or
  resource was removed or renamed.

## [1.6.1] - 2026-12-07

Clearer OAuth sign-in for accounts that are not team owners, following the
2026-12-04 API release that lets team admins connect (#63).

Tool count: **169** and resources: **39** (both unchanged).

### Changed

- The consent page explains which team a connection acts for: the team the
  account owns; if it owns none, the team open in the Digital Samba dashboard
  at sign-in, as long as the account is an admin of it (#89, #90).
- The message an agent sees when a connection's access is refused (401) now
  says the connection acts for one team, lists the likely causes (removed from
  the team, role lowered below admin, team suspended, access revoked) and how
  to fix it (#89).

### Fixed

- An account that signs in but may not connect (a member without the admin
  role, or an account with no team) now gets a page that says why and what to
  do, including Digital Samba's own reason. Before, the sign-in failed with a
  generic `server_error` sent back to the MCP client (#89).

## [1.6.0] - 2026-12-06

Call diagnostics, on top of the diagnostics endpoints published in the
2026-12-04 API release.

Tool count: **169** (was 167). Resources: **39** (unchanged). No tool or
resource was removed or renamed.

### Added

- **`get-participant-diagnostics`**: fetches a participant's WebRTC stats
  dump and client logs and summarises media quality (loss, jitter, RTT, relay
  path, stalls). It also names known client-side problems: camera/microphone
  errors (including a refused camera/microphone request), hung permission
  prompts, autoplay blocks, audio attached but not playing, output-device
  mismatch and the client's own weak-connection warning (#76, #79).
- **`get-session-diagnostics`**: the same checks across a session's
  participants. To stay within the API's 30/min diagnostics rate limit it
  checks 12 participants per call, pages with `offset`/`nextOffset`, and
  stops at the first 429 (`checked: false` with `retryAfterSeconds`) (#76).
- **Usage logging**: one `tool_call` info line per tool call (tool, outcome,
  duration, API status, short session id, developer-key fingerprint, MCP
  client name). It never logs tool arguments or results (#78).
- API requests send `User-Agent: ds-mcp-server/<version>` (#78).

### Fixed

- A WebRTC stats 404 is now explained correctly: the API serves the stats only
  once the session has been archived, about 5–8 minutes after the last
  participant leaves (or straight away if the host ends the session). Before
  this, an agent asking right after a call could report that the participant
  never connected (#81).
- OAuth discovery follows RFC 9728 more strictly: `resource_metadata` in the
  401's `WWW-Authenticate` is an absolute URL, and
  `/.well-known/oauth-protected-resource/mcp` serves metadata for the `/mcp`
  endpoint. Clients connecting at `/` are unaffected (#80).

### Changed

- `openapi-stored.yaml` refreshed from the 2026-12-04 published spec. The
  three new participant-ban operations are tracked in #82 (#83).
- Dependencies: cross-spawn 7.1.2 (#84); dev-only overrides glob ^14.0.6 and
  minimatch 11.0.10 (#87). `npm audit` reports 0.
- CI: the post-deploy check also verifies the OAuth protected-resource
  metadata, and a manual `smoke.yml` workflow runs `npm run smoke` against
  dev (#74).

## [1.5.0] - 2026-11-22

Completes API coverage (#26): every operation in the published OpenAPI spec
now has a tool, a resource or a documented exclusion in `api-coverage.json`.

Tool count: **167** (was 145). Resources: **39** (was 37). No tool or
resource was removed or renamed.

(1.2.0 to 1.4.0 are described in their GitHub Releases only.)

### Fixed

- **`delete-room` and `delete-rooms-by-tag` deleted room content when
  `delete_resources` was the string `"false"`.** `delete_resources`,
  `delete_history` and `delete_library` were not converted to booleans, and the
  API reads them by PHP truthiness. They are now normalised like every other
  boolean (#70).
- `send-chat-message` works with the re-released chat endpoint: `participant`
  is required (the API already refused calls without it), `breakoutId` is
  accepted, and delivery is confirmed through `list-chat-messages` (#65, #67).
- `create-room` / `update-room`: the API has no room name, so `name` was
  silently dropped. It is now stored as the description when none is given,
  and is no longer required (#64).
- The `getRecordingBookmarks` type matches the API (`bookmark`, `time`,
  `session_id`, `participant_id`) (#70).

### Added

- **Chat and Q&A reads**: `list-chat-messages`, `list-questions` (#67)
- **Polls and quizzes**: `get-poll`, `get-poll-results`,
  `export-quiz-results`; resource `digitalsamba://exports/quizzes/{roomId}`
  (#68)
- **Shared notes**: `export-shared-notes`, `delete-room-shared-notes`;
  resource `digitalsamba://exports/shared-notes/{roomId}` (#69)
- **Rooms, participants and recordings**: `list-room-participants`,
  `delete-room-resources`, `delete-room-recordings`, `update-participant`
  (change a live participant's role), `add-recording-bookmark` (#70)
- **Recordings**: `get-recording-captions` (#66)
- **Statistics and usage**: `get-plan-usage` (minutes used against the plan
  limit), `get-current-period-statistics`, `get-usage-by-tag` (multi-tenant
  billing), `list-started-sessions`; `currentPeriod` option on
  `get-usage-statistics`, `get-usage-analytics` and `get-room-analytics`
  (#71)
- **Account administration**: `list-alert-recipients`,
  `create-alert-recipient`, `update-alert-recipient`,
  `delete-alert-recipient`, `get-system-check-results` (#72)
- `always_show_names_on_tiles_enabled` on `create-room`, `update-room` and
  `update-default-room-settings` (#66)

Every new write tool confirms its effect by reading the state back rather than
trusting the API's 2xx.

## [1.1.0] - 2026-08-12

First production release since the July 2026 revival. Production had been
serving a January build; this brings it to the current tree.

Tool count: **144** (was 123). No tool names, schemas or resource URIs changed.

### Added

- **Q&A management (13 tools)**: `create-question`, `update-question`,
  `delete-question`, `answer-question`, `update-question-answer`,
  `delete-question-answer`, `upvote-question`, `remove-question-vote`,
  `dismiss-question`, `reopen-question`, `start-question-live-answer`,
  `stop-question-live-answer`, `cancel-question-live-answer`
- **Poll and quiz bulk import (4 tools)**: `get-poll-import-template`,
  `import-polls`, `get-quiz-import-template`, `import-quizzes`
- **Phone participant audio (2 tools)**: `mute-phone-participant`,
  `unmute-phone-participant`
- **Chat (1 tool)**: `send-chat-message`
- **Room management (1 tool)**: `delete-rooms-by-tag`
- `/health` reports `streamingSessions` and cumulative `sweptSessions`
- `SESSION_IDLE_TIMEOUT_MS` (default 30min, `0` disables) and
  `SESSION_SWEEP_INTERVAL_MS` (default 5min)
- `LOG_LEVEL` accepted alongside `DS_LOG_LEVEL`

### Fixed
- **HTTP session leak**: transport sessions were only removed on an explicit
  `DELETE /mcp` or `transport.close()`. Most MCP clients send neither, so every
  abandoned session stayed in memory along with its `Server` instance
  (449 leaked on dev, none ever released). Added `SessionRegistry` with
  last-seen tracking and a periodic idle sweep. Sessions holding an open SSE
  stream are never swept, and entries are removed before `close()` so a
  throwing close cannot re-leak them.
- **Unknown session IDs now return 404, not 400**: the MCP Streamable HTTP spec
  uses 404 as the client's cue to re-initialize. Returning 400 left clients
  wedged after any server restart, unable to recover on their own.
- **Expired OAuth sessions now return 401 instead of silently degrading**:
  `authMiddleware` used to fall through to the legacy developer-key branch and
  pass the dead session ID to the API as if it were a key, so the client saw
  the API's `Unauthenticated` rather than a 401. It never learned to
  re-authorise, and reconnecting did not help - the connector had to be removed
  and re-added. Now returns 401 with `WWW-Authenticate`. Legacy developer keys
  (UUIDs) are distinguished from session IDs (64 hex chars) and are unaffected.
- **Session expiry no longer forces daily re-authentication**: sessions expired
  after 24h even though the Digital Samba access token behind them is valid for
  365 days, so our own TTL was what logged users out. `TTL.SESSION` is now
  30 days and slides forward on each authenticated request, making it an
  inactivity window rather than a hard cap.

### Changed
- `@modelcontextprotocol/sdk` upgraded from ^1.25.1 to ^1.30.0
- All runtime dependency advisories resolved; `npm audit --omit=dev` reports
  no vulnerabilities
- Test suite grown from 431 to 556 tests; lint and format checks enforced in CI
- Deploys are pull-based via the internal registry; `/health` exposes the git
  commit so a deploy can be verified by exact commit

## [0.1.0] - 2025-06-13

### Added
- GitHub Actions CI/CD pipeline with automated testing and production release workflow
- Coverage badge integration with multiple options (static, Codecov, dynamic)
- CHANGELOG.md for version tracking
- Hybrid approach implementation: Added 32+ reader tools that mirror resources for AI assistant compatibility
  - Room reader tools: list-rooms, get-room-details, list-live-rooms, list-live-participants
  - Session reader tools: list-sessions, get-session-details, list-session-participants, list-room-sessions
  - Analytics reader tools: get-usage-analytics, get-live-analytics, get-live-room-analytics, get-session-analytics, get-participant-analytics
  - Content library reader tools: list-libraries, search-libraries, verify-library-id, get-library-details, get-library-hierarchy, list-library-folders, get-library-folder-details, list-library-files, get-library-file-details
  - Export reader tools: export-chat-messages, export-qa-data, export-session-transcripts, export-poll-results, export-recording-metadata, export-session-summary, export-session-metadata
- Unit tests for library management and export tools
- Documentation explaining the resources vs tools limitation in AI assistants
- Enhanced library search capabilities with dedicated search-libraries and verify-library-id tools

### Changed
- **BREAKING**: Environment variable renamed from DIGITAL_SAMBA_API_KEY to DIGITAL_SAMBA_DEVELOPER_KEY
- Updated Jest configuration to include json-summary coverage reporter
- Improved documentation structure - moved internal docs to .ai_dev directory
- Updated tool count to 102 tools and 38 resources (from 70 tools and 28 resources)
- Added note about hybrid approach for AI assistant compatibility
- Default log level changed from 'info' to 'warn' for cleaner operation
- Reorganized TypeScript types into domain-specific files for better maintainability
- Reduced package size through dependency cleanup and dead code removal

### Fixed
- Privacy field now correctly defaults to 'public' when creating rooms
- Default room settings tools (get-default-room-settings, update-default-room-settings) now work correctly
- Room name and topic parameters fixed - 'name' is now correctly used throughout
- Get all room sessions tool now properly filters by room ID
- Generate token tool uses correct roomId parameter
- Export tool routing conflicts resolved for export-qa-data and export-session-transcripts
- Critical bug fixed where recording tools were not passing API key to client
- Fixed camelCase to snake_case parameter conversion for API compatibility
- Session-specific chat and Q&A deletion endpoints now use correct API routes
- CI workflow now uses correct test:ci script and environment variable

### Removed
- Non-existent API features (meeting scheduling) that were documented but not in official API
- Unused dependencies: @types/express, express, esbuild
- Dead code: RedisCache, createCacheMiddleware, unused npm scripts
- Co-author attribution from future commits

## [0.1.0-beta.1] - 2025-06-01

### Added
- Complete MCP server implementation for Digital Samba Embedded API
- Support for 28 read-only resources via digitalsamba:// URIs
- Implementation of 70 tools covering all API functionality
- Comprehensive test suite with unit, integration, and E2E tests
- Simple memory-based caching system
- Environment-based authentication
- Lightweight architecture optimized for MCP protocol

### Features
- **Room Management**: Create, update, delete rooms and generate access tokens
- **Session Management**: Control active sessions, view summaries and statistics
- **Recording Management**: List, delete, archive recordings and get download links
- **Analytics**: Team, room, session, and participant analytics
- **Live Session Controls**: Transcription, phone participants, chat, Q&A
- **Content Library**: File and folder management with bulk operations
- **Poll Management**: Create and manage polls during sessions
- **Role & Permission System**: Custom roles with granular permissions
- **Webhook Management**: Event subscriptions and endpoint configuration

### Technical Details
- Built specifically for stdio-based MCP protocol
- No HTTP transport (MCP uses stdio only)
- Minimal dependencies for lightweight deployment
- TypeScript with full type definitions
- Modular architecture with clear separation of resources and tools

## [0.0.1-alpha] - 2025-05-25

### Added
- Initial project structure
- Basic API client implementation
- Core MCP server setup

---

[Unreleased]: https://github.com/digitalsamba/embedded-api-mcp-server/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/digitalsamba/embedded-api-mcp-server/compare/v0.1.0-beta.1...v0.1.0
[0.1.0-beta.1]: https://github.com/digitalsamba/embedded-api-mcp-server/compare/v0.0.1-alpha...v0.1.0-beta.1
[0.0.1-alpha]: https://github.com/digitalsamba/embedded-api-mcp-server/releases/tag/v0.0.1-alpha