# Digital Samba Embedded API MCP Server

<div align="center">
  <img src="https://dashboard.digitalsamba.com/logo.svg" alt="Digital Samba Logo" width="200"/>

  **Control your Digital Samba video platform with AI assistants**

  [![Server Status](https://img.shields.io/badge/server-operational-brightgreen)](https://mcp.digitalsamba.com)
  [![MCP Protocol](https://img.shields.io/badge/MCP-Protocol-blue)](https://modelcontextprotocol.io)
  [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](https://opensource.org/licenses/MIT)

  [Quick Start](#quick-start) • [Features](#features) • [Setup Guides](#setup-guides) • [Tools Reference](#available-tools)
</div>

---

## Overview

The Digital Samba Embedded MCP Server lets you manage your video conferencing platform using natural language through AI assistants like Claude and ChatGPT. Create rooms, manage recordings, view analytics, and control live sessions, just by asking.

**Server URL:** `https://mcp.digitalsamba.com/mcp`

### What You Can Do

```
"Create a meeting room for our team standup"
"Show me analytics for yesterday's meetings"
"List all recordings from last week"
"Generate a join link for john@example.com"
"Create a poll asking about meeting preferences"
"Export the chat transcript from today's session"
```

---

## Quick Start

### 1. Have a Digital Samba Account

Sign up at [Digital Samba](https://digitalsamba.com) if you don't have an account. You'll need **Admin** access to your team.

### 2. Connect Your AI Assistant

Add our MCP server to your AI assistant:

| Assistant | Server URL |
|-----------|------------|
| Claude (claude.ai and Claude Desktop) | `https://mcp.digitalsamba.com/mcp` |
| Claude Code | `https://mcp.digitalsamba.com/mcp` |
| ChatGPT | `https://mcp.digitalsamba.com/mcp` |
| Codex | `https://mcp.digitalsamba.com/mcp` |
| Other MCP Clients | `https://mcp.digitalsamba.com/mcp` |

### 3. Authenticate

When you first connect, you'll be redirected to Digital Samba to log in. Once authenticated, you can start using natural language to manage your account.

---

## Setup Guides

### Claude Code

```bash
claude mcp add --transport http digitalsamba https://mcp.digitalsamba.com/mcp
```

Then use the `/mcp` command in Claude Code to authenticate.

### Claude (claude.ai and Claude Desktop)

Add the server as a custom connector. The connector belongs to your Claude account, so adding it once makes it available in both claude.ai and Claude Desktop. There is no config file to edit.

1. Open **Customize > Connectors** ([claude.ai/customize/connectors](https://claude.ai/customize/connectors)).
2. Click **+ Add**, then **Add custom connector**.
3. Enter `https://mcp.digitalsamba.com/mcp` and click **Continue**.
4. Leave the sign-in method as **OAuth** and click **Add**.
5. Click **Connect** and log in to Digital Samba when prompted.

To use it in a chat, click **+** in the message box, choose **Connectors** and switch Digital Samba on.

**Team and Enterprise plans:** an owner adds the connector once under **Organization settings > Connectors** (**Add**, then **Custom**, then **Web**). Each member then opens **Customize > Connectors** and clicks **Connect**.

Custom connectors are available on all Claude plans. Free plans are limited to one custom connector.

### ChatGPT

Custom MCP servers are available on ChatGPT Business, Enterprise and Edu, on the web only. Your workspace must allow you to create plugins with MCP servers. On Business, only admins and owners can create them.

1. Open **Plugins** ([chatgpt.com/plugins](https://chatgpt.com/plugins)).
2. Click the plus button, then **Add custom MCP server**.
3. Enter a name, for example `Digital Samba`.
4. Under **Connection**, enter `https://mcp.digitalsamba.com/mcp`.
5. Choose **OAuth** as the authentication.
6. Tick **I understand and want to continue**, then click **Create as a plugin**.
7. Log in to Digital Samba when prompted, then install the plugin.

To use it in a chat, type `@` in the message box and select the plugin. ChatGPT asks you to confirm before it runs a tool that changes data.

**ChatGPT desktop app:** the steps are different, and the server is shared with Codex on the same computer.

1. Open **Settings > Plugins** and go to the MCP tab.
2. Add an MCP server and select **Streamable HTTP**.
3. Enter a name and the URL `https://mcp.digitalsamba.com/mcp`, then save.
4. Click **Authenticate** next to the server and log in to Digital Samba.

### Codex

```bash
codex mcp add digitalsamba --url https://mcp.digitalsamba.com/mcp
codex mcp login digitalsamba
```

The second command opens your browser to log in to Digital Samba. Use the `/mcp` command in Codex to check that the server is connected.

### Other MCP Clients

Use the server URL `https://mcp.digitalsamba.com/mcp` with any MCP-compatible client.

---

## Features

### Room Management
- Create, update, and delete rooms
- Generate secure access tokens for participants
- Manage default room settings
- Configure room features (chat, Q&A, recordings, etc.)

### Analytics & Reporting
- Team-wide usage statistics
- Room and session analytics
- Participant tracking and engagement metrics
- Custom date range reporting

### Recording Management
- List and search recordings
- Archive and unarchive recordings
- Get download links
- Bulk recording operations
- Recording bookmarks

### Live Session Control
- Monitor active rooms and participants
- Start/stop recordings on demand
- Start/stop live transcription
- End sessions remotely
- Raise/lower participant hands
- Phone participant integration

### Communication Tools
- Create and manage polls
- List and export chat history, Q&A, and transcripts
- Delete session data (GDPR compliance)
- AI-generated session summaries

### Content Library
- Create and organize libraries
- Upload files and documents
- Manage folders and hierarchy
- Create webapps and whiteboards
- Bulk file operations

### Webhooks & Integrations
- Subscribe to platform events
- Configure webhook endpoints
- Manage webhook lifecycle

### Role & Permission Management
- Create custom roles
- Assign granular permissions
- Manage team access levels

---

## Available Tools

The MCP server provides **173 tools** covering the complete Digital Samba API.

### Room Management (13 tools)
| Tool | Description |
|------|-------------|
| `create-room` | Create a new room |
| `update-room` | Update room settings |
| `delete-room` | Delete a room |
| `generate-token` | Generate participant access token |
| `get-default-room-settings` | Get default settings |
| `update-default-room-settings` | Update default settings |
| `list-rooms` | List all rooms |
| `get-room-details` | Get room details |
| `list-live-rooms` | List rooms with active sessions |
| `list-live-participants` | List all live participants |
| `delete-rooms-by-tag` | Bulk delete rooms matching tags |
| `list-room-participants` | List a room's participants across sessions |
| `delete-room-resources` | Delete all session content, keep the room |

### Session Management (11 tools)
| Tool | Description |
|------|-------------|
| `list-sessions` | List all sessions |
| `get-session-details` | Get session details |
| `get-session-summary` | Get session summary |
| `list-session-participants` | List session participants |
| `get-session-statistics` | Session statistics |
| `get-session-statistics-details` | Detailed session stats |
| `list-room-sessions` | Sessions for a specific room |
| `get-all-room-sessions` | All sessions for a room |
| `end-session` | End a live session |
| `hard-delete-session-resources` | Permanently delete data |
| `bulk-delete-session-data` | Bulk delete operations |

### Recording Management (13 tools)
| Tool | Description |
|------|-------------|
| `get-recordings` | List recordings with filters |
| `get-recording` | Get recording details |
| `update-recording` | Update recording metadata |
| `delete-recording` | Delete a recording |
| `get-recording-download-link` | Get download URL |
| `archive-recording` | Archive a recording |
| `unarchive-recording` | Restore archived recording |
| `get-recording-bookmarks` | Get recording bookmarks |
| `add-recording-bookmark` | Add a bookmark to a recording |
| `delete-room-recordings` | Delete every recording of a room |
| `get-recording-captions` | Get WebVTT/SRT captions from stored transcripts |
| `start-recording` | Start recording a session |
| `stop-recording` | Stop recording |

### Live Session Controls (15 tools)
| Tool | Description |
|------|-------------|
| `start-transcription` | Start live transcription |
| `stop-transcription` | Stop transcription |
| `update-participant` | Change a live participant's role |
| `raise-participant-hand` | Raise a participant's hand |
| `lower-participant-hand` | Lower a participant's hand |
| `raise-phone-participant-hand` | Raise phone participant hand |
| `lower-phone-participant-hand` | Lower phone participant hand |
| `mute-phone-participant` | Mute a phone participant |
| `unmute-phone-participant` | Unmute a phone participant |
| `phone-participants-joined` | Register joined phone participants |
| `phone-participants-left` | Register left phone participants |
| `connect-phone` | Connect a phone call to a room |
| `disconnect-phone` | Disconnect a phone call |
| `start-restreamer` | Start restreaming to external service |
| `stop-restreamer` | Stop restreaming |

### Analytics Tools (12 tools)
| Tool | Description |
|------|-------------|
| `get-room-analytics` | Room usage analytics (`currentPeriod` for the billing period) |
| `get-usage-statistics` | Overall usage stats (`currentPeriod` for the billing period) |
| `get-usage-analytics` | Usage analytics over time |
| `get-participant-statistics` | Participant analytics |
| `get-session-analytics` | Session analytics |
| `get-live-analytics` | Live session metrics |
| `get-live-room-analytics` | Live metrics for a room |
| `get-participant-analytics` | Specific participant stats |
| `get-plan-usage` | Participation minutes used vs the plan limit this billing period |
| `get-current-period-statistics` | Live counts plus billing-period totals |
| `get-usage-by-tag` | Usage per room tag (multi-tenant billing) |
| `list-started-sessions` | Sessions started per browser |

### Communication Management (30 tools)
| Tool | Description |
|------|-------------|
| `list-room-transcripts` | List room transcripts |
| `list-session-transcripts` | List session transcripts |
| `export-room-transcripts` | Export room transcripts |
| `delete-session-chats` | Delete session chat |
| `delete-room-chats` | Delete all room chats |
| `delete-session-qa` | Delete session Q&A |
| `delete-room-qa` | Delete all room Q&A |
| `delete-session-transcripts` | Delete session transcripts |
| `delete-room-transcripts` | Delete all room transcripts |
| `delete-session-summaries` | Delete AI summaries |
| `delete-room-summaries` | Delete all room summaries |
| `delete-room-shared-notes` | Delete a room's shared notes |
| `delete-session-recordings` | Delete session recordings |
| `delete-session-resources` | Delete session resources |
| `list-chat-messages` | List a room's chat messages |
| `send-chat-message` | Send a chat message to a room |
| `list-questions` | List a room's questions with votes and answers |
| `create-question` | Create a Q&A question |
| `update-question` | Update a question |
| `delete-question` | Delete a question |
| `dismiss-question` | Dismiss a question |
| `reopen-question` | Reopen a dismissed question |
| `upvote-question` | Upvote a question |
| `remove-question-vote` | Remove a question vote |
| `answer-question` | Post a text answer |
| `update-question-answer` | Update an answer |
| `delete-question-answer` | Delete an answer |
| `start-question-live-answer` | Start a live answer |
| `stop-question-live-answer` | Stop a live answer |
| `cancel-question-live-answer` | Cancel a live answer |

### Poll Management (11 tools)
| Tool | Description |
|------|-------------|
| `create-poll` | Create a new poll |
| `update-poll` | Update poll settings |
| `delete-poll` | Delete a poll |
| `delete-session-polls` | Delete session polls |
| `delete-room-polls` | Delete all room polls |
| `publish-poll-results` | Publish results |
| `list-polls` | List a room's polls |
| `get-poll` | Get one poll with its options |
| `get-poll-results` | Get a poll's results and votes |
| `get-poll-import-template` | Download poll CSV import template |
| `import-polls` | Import polls from CSV |

### Quiz Management (10 tools)
| Tool | Description |
|------|-------------|
| `list-room-quizzes` | List quizzes for a room |
| `create-quiz` | Create a new quiz |
| `get-quiz` | Get quiz details |
| `update-quiz` | Update quiz |
| `delete-quiz` | Delete a quiz |
| `delete-room-quizzes` | Delete all room quizzes |
| `delete-session-quizzes` | Delete session quizzes |
| `get-quiz-results` | Get quiz results |
| `get-quiz-import-template` | Download quiz CSV import template |
| `import-quizzes` | Import quizzes from CSV |

### Content Library (26 tools)
| Tool | Description |
|------|-------------|
| `list-libraries` | List all libraries |
| `search-libraries` | Search libraries |
| `verify-library-id` | Verify a library ID |
| `get-library-details` | Get library details |
| `create-library` | Create a library |
| `update-library` | Update library |
| `delete-library` | Delete a library |
| `get-library-hierarchy` | Get folder structure |
| `list-library-folders` | List folders |
| `get-library-folder-details` | Folder details |
| `create-library-folder` | Create folder |
| `update-library-folder` | Update folder |
| `delete-library-folder` | Delete folder |
| `list-library-files` | List files |
| `get-library-file-details` | File details |
| `create-library-file` | Upload file |
| `update-library-file` | Update file |
| `delete-library-file` | Delete file |
| `get-file-links` | Get viewing links |
| `create-webapp` | Create webapp |
| `create-whiteboard` | Create whiteboard |
| `move-library-file` | Move file |
| `move-library-folder` | Move folder |
| `copy-library-content` | Copy content |
| `bulk-delete-library-files` | Bulk delete |
| `bulk-upload-library-files` | Bulk upload |

### Role & Permission Management (6 tools)
| Tool | Description |
|------|-------------|
| `get-roles` | List all roles |
| `get-role` | Get role details |
| `create-role` | Create custom role |
| `update-role` | Update role |
| `delete-role` | Delete role |
| `get-permissions` | List permissions |

### Webhook Management (6 tools)
| Tool | Description |
|------|-------------|
| `list-webhook-events` | Available events |
| `list-webhooks` | List webhooks |
| `get-webhook` | Webhook details |
| `create-webhook` | Create webhook |
| `update-webhook` | Update webhook |
| `delete-webhook` | Delete webhook |

### Account Administration (5 tools)
| Tool | Description |
|------|-------------|
| `list-alert-recipients` | Extra recipients of usage alert emails |
| `create-alert-recipient` | Add a usage alert recipient |
| `update-alert-recipient` | Change a recipient's email |
| `delete-alert-recipient` | Remove a recipient |
| `get-system-check-results` | Pre-call system check report by support ID |

### Export Tools (9 tools)
| Tool | Description |
|------|-------------|
| `export-chat-messages` | Export chat |
| `export-qa-data` | Export Q&A |
| `export-session-transcripts` | Export transcripts |
| `export-poll-results` | Export polls |
| `export-quiz-results` | Export quiz results |
| `export-shared-notes` | Export a room's shared notes |
| `export-recording-metadata` | Export recording data |
| `export-session-summary` | Export summary |
| `export-session-metadata` | Export metadata |

### Call Diagnostics (3 tools)
| Tool | Description |
|------|-------------|
| `investigate-session` | What happened in a call: session facts, participants and their call problems in one read. Finds the latest finished session when no ID is given |
| `get-participant-diagnostics` | Diagnose one participant's call: media quality from WebRTC stats, plus camera/microphone, permission, autoplay and connection problems from client logs |
| `get-session-diagnostics` | Run the same checks across a session's participants (12 per call, paged with `offset`) |

### Participant Bans (3 tools)
| Tool | Description |
|------|-------------|
| `list-bans` | List the participants currently banned from the team's rooms |
| `list-room-bans` | List the bans still in effect that were made in a room's sessions |
| `remove-ban` | Lift a ban so the participant can join again (confirmed by reading the list back) |

A ban covers every room of the team. Bans are made by a moderator during a live session and cannot be created through the API.

---

## Limiting Tools

By default a connection gets every tool. You can limit it by adding parameters to the server URL, for example to switch off tools you don't use, or to make sure your assistant can't change anything.

| Parameter | Effect |
|-----------|--------|
| `read_only=true` | Only tools that read data. Nothing can be created, changed or deleted |
| `groups=...` | Only the named tool groups, separated by commas |

Look into call problems without being able to change anything:

```
https://mcp.digitalsamba.com/mcp?read_only=true&groups=sessions,diagnostics,analytics
```

In a terminal, put quotes around the URL:

```bash
claude mcp add --transport http digitalsamba "https://mcp.digitalsamba.com/mcp?read_only=true"
```

**Groups:** `rooms`, `sessions`, `recordings`, `live` (live session controls), `analytics`, `communication`, `polls`, `quizzes`, `library`, `roles`, `webhooks`, `account`, `exports`, `diagnostics`, `bans`. They match the sections under [Available Tools](#available-tools), and also limit the matching resources.

- To change the limits, change the URL in your assistant and connect again.
- An unknown group or value is refused, so a typing mistake can't give full access.
- `get-session-summary` and `generate-token` are not available in read-only mode, because the first can start an AI job and the second creates a way into a room.
- The limits guard against mistakes by the assistant. They don't reduce the rights of the account or developer key you connect with.

---

## Troubleshooting

### Authentication Issues
- **"Not authorized" error**: Ensure you have Admin role on your Digital Samba team
- **OAuth redirect fails**: Check your browser allows popups from claude.ai
- **Token expired**: Reconnect - a sign-in lasts 30 days and is extended each time you use it, so you only need to sign in again after 30 days without use

### Common Issues
- **"Room not found"**: Verify the room ID is correct and hasn't been deleted
- **"Rate limit exceeded"**: Wait a few minutes and try again
- **Tools not appearing**: Restart your AI assistant after adding the server

### Getting Help
- Check our [API documentation](https://developer.digitalsamba.com)
- Open an issue on [GitHub](https://github.com/digitalsamba/embedded-api-mcp-server/issues)
- Contact support@digitalsamba.com

---

## Authentication

The MCP server uses **OAuth 2.0** with Digital Samba as the identity provider. When you connect:

1. Your AI assistant redirects you to Digital Samba login
2. You authenticate with your Digital Samba credentials
3. The MCP server receives authorization to act on your behalf
4. All API calls use your account's permissions

**Requirements:**
- You must have **Admin** role on your Digital Samba team
- A sign-in lasts 30 days and is extended with use

---

## For Developers

### Local Development

If you want to run a local instance for development:

```bash
git clone https://github.com/digitalsamba/embedded-api-mcp-server.git
cd embedded-api-mcp-server
npm install
npm run dev -- --developer-key YOUR_DEVELOPER_KEY
```

### Contributing

We welcome contributions! Please see our [Contributing Guide](CONTRIBUTING.md) for details.

### API Reference

- [Digital Samba REST API Documentation](https://developer.digitalsamba.com)
- [OpenAPI Specification](https://developer.digitalsamba.com/rest-api/openapi.yaml)

---

## npm Package (Deprecated)

> **Note:** The npm package `@digitalsamba/embedded-api-mcp-server` is deprecated. Please use the hosted MCP server at `https://mcp.digitalsamba.com` instead. The hosted version provides a better experience with OAuth authentication: no API keys to manage, no installation required.

If you have the npm package installed, it will continue to work but will not receive updates.

---

## Support

- **Documentation:** [developer.digitalsamba.com](https://developer.digitalsamba.com)
- **Issues:** [GitHub Issues](https://github.com/digitalsamba/embedded-api-mcp-server/issues)
- **Email:** support@digitalsamba.com

---

## License

MIT License - see [LICENSE](LICENSE) for details.

---

<div align="center">
  <br>
  <a href="https://digitalsamba.com">
    <img src="https://dashboard.digitalsamba.com/logo.svg" alt="Digital Samba" width="120"/>
  </a>
  <br><br>
  Built with care by the Digital Samba team
</div>
