/**
 * Call Diagnostics Tools
 *
 * Triage "I couldn't hear / see / connect" complaints from the participant's
 * own data: their client-side logs and their WebRTC statistics dump
 * (rtcstats). Both are the same data a team can already download from the
 * dashboard; these tools fetch them through the API and return a short
 * summary instead of the raw files.
 *
 * @module tools/diagnostics-tools
 */

import { Tool } from "@modelcontextprotocol/sdk/types.js";
import { DigitalSambaApiClient } from "../../digital-samba-api.js";
import {
  ClientLogSummary,
  summarizeClientLogs,
} from "../../diagnostics/client-log-summary.js";
import { parseDump } from "../../diagnostics/rtcstats-decoder.js";
import {
  RtcstatsSummary,
  summarizeDump,
} from "../../diagnostics/rtcstats-summary.js";
import logger from "../../logger.js";
import { getToolAnnotations } from "../../tool-annotations.js";
import type { Participant } from "../../types/participant.js";

/**
 * Session variant: participants examined per call, and fetched in parallel.
 * Each participant costs two requests (logs + rtcstats) against the API's
 * diagnostics throttle, 30 per minute per team by default. 12 participants
 * (24 requests) fit inside one minute's budget with room for a follow-up
 * get-participant-diagnostics; larger sessions are walked with offset.
 */
const SESSION_BATCH_SIZE = 12;
const SESSION_CONCURRENCY = 4;

/** Findings that say "nothing wrong" rather than name a problem. */
const NO_PROBLEM = /^No (problems found|known problem patterns)/;

/** The finding for a log that exists but is empty. */
const NO_LOGS = /^No client logs were received/;

export const DIAGNOSTICS_TOOL_NAMES = [
  "get-participant-diagnostics",
  "get-session-diagnostics",
  "investigate-session",
] as const;

export function registerDiagnosticsTools(): Tool[] {
  return [
    {
      name: "get-participant-diagnostics",
      description:
        '[Diagnostics] Diagnose one participant\'s call problems from their client logs and WebRTC stats. Use when users say: "couldn\'t hear", "no audio", "camera not working", "video froze", "couldn\'t connect", "bad quality", "why did they drop", "troubleshoot participant". Requires participantId (from list-session-participants). Returns findings in plain language (camera/microphone permission errors, never connected, TURN relay / UDP blocked, poor sending or receiving quality with time spent bad, CPU vs bandwidth limits, freezes, page asleep) plus the detail behind them. WebRTC stats exist only after the participant has left and are kept for 30 days.',
      annotations: getToolAnnotations(
        "get-participant-diagnostics",
        "Get Participant Diagnostics",
      ),
      inputSchema: {
        type: "object",
        properties: {
          participantId: {
            type: "string",
            description: "Participant ID (required)",
          },
          includeDetail: {
            type: "boolean",
            description:
              "Include the full structured detail (connections, quality, log milestones). Default true.",
          },
        },
        required: ["participantId"],
      },
    },
    {
      name: "get-session-diagnostics",
      description: `[Diagnostics] Diagnose call problems for every participant of a session. Use when users say: "what went wrong in this session", "who had problems in the meeting", "session quality issues", "troubleshoot session". Requires sessionId. Returns per participant the main findings from their client logs and WebRTC stats; follow up on one participant with get-participant-diagnostics. Checks ${SESSION_BATCH_SIZE} participants per call because the diagnostics endpoints are rate limited; when nextOffset is returned, call again with that offset (after retryAfterSeconds, if given) for the rest.`,
      annotations: getToolAnnotations(
        "get-session-diagnostics",
        "Get Session Diagnostics",
      ),
      inputSchema: {
        type: "object",
        properties: {
          sessionId: {
            type: "string",
            description: "Session ID (required)",
          },
          offset: {
            type: "integer",
            minimum: 0,
            description: `Skip this many participants (the nextOffset of the previous call). Default 0. Each call checks up to ${SESSION_BATCH_SIZE}.`,
          },
        },
        required: ["sessionId"],
      },
    },
    {
      name: "investigate-session",
      description: `[Diagnostics] Find out what happened in a call: one read of the session's facts, who was in it, and each participant's call problems. Start here when users say: "someone couldn't hear", "no sound in yesterday's call", "what went wrong in the last meeting", "why did they drop out". Give sessionId if you know it. Otherwise it takes the latest finished session, of one room if roomId is given, and lists other recent ones so you can check it is the right call. Set participant to look at one person only. Replaces separate calls to list-sessions, get-session-details, list-session-participants and get-session-diagnostics. For the full detail on one person, follow up with get-participant-diagnostics. Checks up to ${SESSION_BATCH_SIZE} participants per call; when nextOffset is returned, call again with the same sessionId and that offset.`,
      annotations: getToolAnnotations(
        "investigate-session",
        "Investigate Session",
      ),
      inputSchema: {
        type: "object",
        properties: {
          sessionId: {
            type: "string",
            description:
              "Session ID. Leave out to use the latest finished session.",
          },
          roomId: {
            type: "string",
            description:
              "Room ID or friendly URL: use the latest finished session of this room. Ignored when sessionId is given.",
          },
          participant: {
            type: "string",
            description:
              "Only this person: participant ID, external ID, or part of their name.",
          },
          offset: {
            type: "integer",
            minimum: 0,
            description:
              "Skip this many participants (the nextOffset of the previous call). Default 0.",
          },
        },
        required: [],
      },
    },
  ];
}

interface ParticipantDiagnostics {
  participantId: string;
  findings: string[];
  /** True when the stats or logs name at least one problem. Unset: not checked. */
  problems?: boolean;
  /** Set when the API throttled us: the data was not checked, it is not a finding. */
  rateLimited?: { retryAfterSeconds?: number };
  rtcstats?: RtcstatsSummary;
  rtcstatsUnavailable?: string;
  logs?: ClientLogSummary;
  logsUnavailable?: string;
}

function rateLimitOf(
  error: unknown,
): { retryAfterSeconds?: number } | undefined {
  if ((error as { statusCode?: number })?.statusCode !== 429) return undefined;
  const message = error instanceof Error ? error.message : String(error);
  const seconds = Number(message.match(/try again in (\d+) second/i)?.[1]);
  return Number.isFinite(seconds) ? { retryAfterSeconds: seconds } : {};
}

function unavailableReason(error: unknown, what: "rtcstats" | "logs"): string {
  const status = (error as { statusCode?: number })?.statusCode;
  if (status === 404) {
    return what === "rtcstats"
      ? "No WebRTC stats for this participant yet. Stats become available once the whole session has ended, about 5-8 minutes after the last participant leaves (straight away if the host ends the session). If the session is still running or only just finished, try again in a few minutes. Otherwise the participant never got as far as connecting, or the stats are older than 30 days."
      : "No client logs for this participant.";
  }
  return `Could not fetch ${what}: ${error instanceof Error ? error.message : String(error)}`;
}

export async function diagnoseParticipant(
  apiClient: DigitalSambaApiClient,
  participantId: string,
): Promise<ParticipantDiagnostics> {
  const result: ParticipantDiagnostics = {
    participantId,
    findings: [],
  };

  const [dump, logs] = await Promise.allSettled([
    apiClient.getParticipantRtcstats(participantId),
    apiClient.getParticipantLogs(participantId),
  ]);

  // Throttled: nothing was checked, so say that and nothing else.
  const limited = [dump, logs]
    .map((r) => (r.status === "rejected" ? rateLimitOf(r.reason) : undefined))
    .find(Boolean);
  if (limited) {
    result.rateLimited = limited;
    result.findings.push(
      "Not checked: the API's diagnostics rate limit was reached." +
        (limited.retryAfterSeconds !== undefined
          ? ` Try again in ${limited.retryAfterSeconds} seconds.`
          : ""),
    );
    return result;
  }

  if (dump.status === "fulfilled") {
    try {
      result.rtcstats = summarizeDump(parseDump(dump.value));
    } catch (error) {
      result.rtcstatsUnavailable = `The WebRTC stats could not be read (${error instanceof Error ? error.message : String(error)}).`;
    }
  } else {
    result.rtcstatsUnavailable = unavailableReason(dump.reason, "rtcstats");
  }

  if (logs.status === "fulfilled") {
    result.logs = summarizeClientLogs(logs.value);
  } else {
    result.logsUnavailable = unavailableReason(logs.reason, "logs");
  }

  // Stats findings first: they are measured, the log ones are what the client said.
  const ok = (f: string) => !NO_PROBLEM.test(f);
  result.findings = [
    ...(result.rtcstats?.findings.filter(ok) ?? []),
    ...(result.logs?.findings.filter(ok) ?? []),
  ];
  // An empty log is only a problem when there are no stats either: then nothing
  // shows that this participant ever got into the call.
  result.problems = result.findings.some(
    (f) => !(NO_LOGS.test(f) && result.rtcstats),
  );
  if (result.rtcstatsUnavailable)
    result.findings.push(result.rtcstatsUnavailable);
  if (result.logsUnavailable) result.findings.push(result.logsUnavailable);
  if (!result.findings.length) {
    result.findings.push(
      "No problems found in the client logs or WebRTC stats.",
    );
  }
  return result;
}

async function mapLimited<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    },
  );
  await Promise.all(workers);
  return out;
}

const text = (value: unknown) => ({
  content: [
    {
      type: "text",
      text: typeof value === "string" ? value : JSON.stringify(value, null, 2),
    },
  ],
});

/**
 * Check a batch of participants, and say where to resume when the batch is not
 * the end or the API throttled us.
 */
async function checkParticipants(
  apiClient: DigitalSambaApiClient,
  participants: Participant[],
  offset: number,
  total: number,
) {
  // Once the throttle answers 429, every further request in this call
  // would too: stop asking and hand back where to resume.
  let throttled: { retryAfterSeconds?: number } | undefined;
  const rows = await mapLimited(
    participants,
    SESSION_CONCURRENCY,
    async (p) => {
      const base = {
        participantId: p.id,
        name: p.name,
        role: p.role,
        joined: p.join_time,
        left: p.leave_time,
      };
      if (throttled) return { ...base, checked: false as const };
      const d = await diagnoseParticipant(apiClient, p.id);
      if (d.rateLimited) {
        throttled ??= d.rateLimited;
        return { ...base, checked: false as const };
      }
      return {
        ...base,
        checked: true as const,
        problems: d.problems,
        device: d.rtcstats
          ? [d.rtcstats.device.browser, d.rtcstats.device.os]
              .filter(Boolean)
              .join(" / ")
          : undefined,
        findings: d.findings,
      };
    },
  );

  const checked = rows.filter((r) => r.checked);
  const notChecked = rows.length - checked.length;
  // Resume at the first participant not checked, else after this batch.
  const firstSkipped = rows.findIndex((r) => !r.checked);
  const resumeAt = offset + (firstSkipped === -1 ? rows.length : firstSkipped);

  return {
    checked: checked.length,
    withProblems: checked.filter((r) => r.checked && r.problems).length,
    ...(notChecked
      ? {
          notChecked,
          note: "Some participants were not checked because the API's diagnostics rate limit was reached. They are listed with checked: false; that says nothing about their call.",
        }
      : {}),
    ...(resumeAt < total ? { nextOffset: resumeAt } : {}),
    ...(throttled?.retryAfterSeconds !== undefined
      ? { retryAfterSeconds: throttled.retryAfterSeconds }
      : {}),
    results: rows,
  };
}

/** The API's page size limit. */
const PAGE_SIZE = 100;
/** Stop looking for a name after this many participants. */
const MAX_SEARCHED = 1000;

/** Participants matching an ID, an external ID or part of a name. */
async function findParticipants(
  apiClient: DigitalSambaApiClient,
  sessionId: string,
  wanted: string,
): Promise<{ matches: Participant[]; searched: number; total: number }> {
  const needle = wanted.trim().toLowerCase();
  const matches: Participant[] = [];
  let searched = 0;
  let total = 0;
  do {
    const page = await apiClient.listSessionParticipants(sessionId, {
      limit: PAGE_SIZE,
      offset: searched,
    });
    const data: Participant[] = Array.isArray(page?.data) ? page.data : [];
    if (!data.length) break;
    searched += data.length;
    total = Number((page as any).total_count ?? searched);
    matches.push(
      ...data.filter(
        (p) =>
          p.id.toLowerCase() === needle ||
          p.external_id?.toLowerCase() === needle ||
          p.name?.toLowerCase().includes(needle),
      ),
    );
  } while (searched < total && searched < MAX_SEARCHED);
  return { matches, searched, total: Math.max(total, searched) };
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

async function investigateSession(
  args: any,
  apiClient: DigitalSambaApiClient,
): Promise<any> {
  const offset =
    Number.isInteger(args.offset) && args.offset > 0 ? args.offset : 0;
  const wanted =
    typeof args.participant === "string" ? args.participant.trim() : "";

  // 1. Which session
  let sessionId: string = args.sessionId;
  let choice: Record<string, unknown> = {};
  if (!sessionId) {
    const recent = await apiClient.listSessions({
      limit: 6,
      live: false,
      ...(args.roomId ? { room_id: args.roomId } : {}),
    });
    const [latest, ...others] = Array.isArray(recent?.data) ? recent.data : [];
    if (!latest) {
      return text(
        `No finished sessions found${args.roomId ? ` for room ${args.roomId}` : ""}. If the call is still running, find it with list-live-rooms or list-sessions and pass its sessionId.`,
      );
    }
    sessionId = latest.id;
    choice = {
      chosenBecause: `Latest finished session${args.roomId ? " of this room" : " of the team"}. Check with the user that it is the call they mean.`,
      otherRecentSessions: others.map((s) => ({
        sessionId: s.id,
        room: s.description || s.friendly_url || s.room_id,
        start: s.start_time,
        end: s.end_time,
        mostAtOnce: s.participants_max,
      })),
    };
  }

  // 2. The facts and the participants. One failing must not hide the other.
  const people = async () => {
    if (wanted) {
      const found = await findParticipants(apiClient, sessionId, wanted);
      return {
        total: found.matches.length,
        batch: found.matches.slice(offset, offset + SESSION_BATCH_SIZE),
        recorded: found.total,
        searched: found.searched,
      };
    }
    const list = await apiClient.listSessionParticipants(sessionId, {
      limit: SESSION_BATCH_SIZE,
      offset,
    });
    const batch: Participant[] = Array.isArray(list?.data) ? list.data : [];
    const total = Number((list as any)?.total_count ?? offset + batch.length);
    return { total, batch, recorded: total, searched: total };
  };
  const [stats, roster] = await Promise.allSettled([
    apiClient.getSessionStatistics(sessionId),
    people(),
  ]);
  if (stats.status === "rejected" && roster.status === "rejected") {
    throw stats.reason;
  }

  const notes: string[] = [];
  const missing: string[] = [];

  let session: Record<string, unknown> = { sessionId };
  if (stats.status === "fulfilled") {
    const s = stats.value;
    const minutes =
      s.session_start_time && s.session_end_time
        ? (Date.parse(s.session_end_time) - Date.parse(s.session_start_time)) /
          60_000
        : undefined;
    session = {
      sessionId,
      room: s.room_description || s.room_friendly_url || s.room_id,
      roomId: s.room_id,
      roomDeleted: s.room_is_deleted,
      live: s.session_live,
      start: s.session_start_time,
      end: s.session_end_time,
      durationMinutes:
        minutes === undefined ? undefined : Math.round(minutes * 10) / 10,
      mostAtOnce: s.max_concurrent_participants ?? undefined,
      distinctBrowsers: s.active_participants,
      participationMinutes: s.participation_minutes,
      // Audio/video sent and received, over all participants
      sentMinutes: s.broadcasted_minutes,
      receivedMinutes: s.subscribed_minutes,
    };
    if (s.session_live) {
      notes.push(
        "The session is still running. WebRTC stats only exist after it has ended, so call quality cannot be judged yet.",
      );
    } else if (s.max_concurrent_participants === 1) {
      notes.push(
        "There was never more than one participant in the call at a time, so nobody could hear or see anyone else.",
      );
    }
    if (
      roster.status === "fulfilled" &&
      s.active_participants !== undefined &&
      s.active_participants !== roster.value.recorded
    ) {
      notes.push(
        `The statistics count ${s.active_participants} distinct browser(s) and the participant list has ${roster.value.recorded} record(s). ${
          roster.value.recorded > s.active_participants
            ? "Someone who joins again from the same browser adds a record, not a browser."
            : "They are counted differently, and the data does not say why there are fewer records."
        }`,
      );
    }
  } else {
    missing.push(`Session facts: ${errorText(stats.reason)}`);
  }

  // 3. Each participant's call
  let participants: Record<string, unknown> | undefined;
  if (roster.status === "fulfilled") {
    const { total, batch, recorded, searched } = roster.value;
    if (wanted && !total) {
      notes.push(
        `Nobody matching "${wanted}" among the ${searched} participant record(s) searched. Names can be missing or deleted: call again without participant to see everyone.`,
      );
    }
    participants = {
      recorded,
      ...(wanted ? { matching: total } : {}),
      ...(await checkParticipants(apiClient, batch, offset, total)),
    };
  } else {
    missing.push(`Participants: ${errorText(roster.reason)}`);
  }

  return text({
    session,
    ...choice,
    ...(notes.length ? { notes } : {}),
    ...(missing.length ? { missing } : {}),
    ...(participants ? { participants } : {}),
  });
}

export async function executeDiagnosticsTool(
  toolName: string,
  args: any,
  apiClient: DigitalSambaApiClient,
): Promise<any> {
  try {
    switch (toolName) {
      case "get-participant-diagnostics": {
        logger.info("Diagnosing participant", {
          participantId: args.participantId,
        });
        const result = await diagnoseParticipant(apiClient, args.participantId);
        if (args.includeDetail === false) {
          return text({
            participantId: result.participantId,
            findings: result.findings,
          });
        }
        return text(result);
      }

      case "get-session-diagnostics": {
        logger.info("Diagnosing session", { sessionId: args.sessionId });
        const offset =
          Number.isInteger(args.offset) && args.offset > 0 ? args.offset : 0;
        const list = await apiClient.listSessionParticipants(args.sessionId, {
          limit: SESSION_BATCH_SIZE,
          offset,
        });
        const participants: Participant[] = Array.isArray(list?.data)
          ? list.data
          : [];
        const total =
          (list as any)?.total_count ?? offset + participants.length;

        return text({
          sessionId: args.sessionId,
          totalParticipants: total,
          ...(await checkParticipants(apiClient, participants, offset, total)),
        });
      }

      case "investigate-session": {
        logger.info("Investigating session", {
          sessionId: args.sessionId,
          roomId: args.roomId,
        });
        return await investigateSession(args, apiClient);
      }

      default:
        throw new Error(`Unknown diagnostics tool: ${toolName}`);
    }
  } catch (error) {
    logger.error(`Error executing diagnostics tool ${toolName}`, {
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      content: [
        {
          type: "text",
          text: `Error: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
      isError: true,
    };
  }
}
