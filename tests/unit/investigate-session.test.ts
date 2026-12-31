/**
 * investigate-session: one read of a session's facts, participants and their
 * call problems (#118). All data here is synthetic.
 *
 * @group unit
 */

import { executeDiagnosticsTool, registerDiagnosticsTools } from "../../src/tools/diagnostics-tools";
import { ApiResponseError } from "../../src/errors";

const failure = (statusCode: number, message: string) =>
  new ApiResponseError(`Digital Samba API error (${statusCode}): ${message}`, {
    statusCode,
    apiErrorMessage: message,
  });

const stats = (over = {}) => ({
  room_id: "r1",
  room_description: "Synthetic room",
  room_is_deleted: false,
  session_id: "s1",
  session_live: false,
  session_start_time: "2026-01-01T10:00:00Z",
  session_end_time: "2026-01-01T10:30:30Z",
  participation_minutes: 60,
  broadcasted_minutes: 58,
  subscribed_minutes: 0,
  active_participants: 2,
  max_concurrent_participants: 2,
  ...over,
});

const people = (n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${from + i}`, name: `Synthetic ${from + i}`, external_id: `ext-${from + i}` }));

const client = (over: Record<string, jest.Mock> = {}) =>
  ({
    listSessions: jest.fn().mockResolvedValue({
      data: [
        { id: "s1", description: "Synthetic room", participants_max: 2 },
        { id: "s0", friendly_url: "Older", participants_max: 5 },
      ],
    }),
    getSessionStatistics: jest.fn().mockResolvedValue(stats()),
    listSessionParticipants: jest.fn().mockResolvedValue({ total_count: 2, data: people(2) }),
    getParticipantRtcstats: jest.fn().mockRejectedValue(failure(404, "Not found")),
    getParticipantLogs: jest
      .fn()
      .mockResolvedValue([{ timestamp: "2026-01-01T10:00:00Z", level: "warn", message: "Synthetic warning" }]),
    ...over,
  }) as any;

const run = async (args: object, api: any) => {
  const res = await executeDiagnosticsTool("investigate-session", args, api);
  const text: string = res.content[0].text;
  return { res, text, body: text.startsWith("{") ? JSON.parse(text) : undefined };
};

describe("investigate-session", () => {
  it("is read-only and needs no arguments", () => {
    const tool = registerDiagnosticsTools().find((t) => t.name === "investigate-session")!;
    expect(tool.annotations?.readOnlyHint).toBe(true);
    expect(tool.inputSchema.required).toEqual([]);
  });

  it("returns the facts and every participant of the given session", async () => {
    const api = client();
    const { body } = await run({ sessionId: "s1" }, api);
    expect(api.listSessions).not.toHaveBeenCalled();
    expect(body.session).toMatchObject({ sessionId: "s1", room: "Synthetic room", durationMinutes: 30.5, mostAtOnce: 2, sentMinutes: 58, receivedMinutes: 0 });
    expect(body.participants).toMatchObject({ recorded: 2, checked: 2, withProblems: 0 });
    expect(body.participants.results.map((r: any) => r.participantId)).toEqual(["p0", "p1"]);
    expect(body.chosenBecause).toBeUndefined();
    expect(body.notes).toBeUndefined();
    expect(body.missing).toBeUndefined();
  });

  it("takes the latest finished session, says so, and lists the others", async () => {
    const api = client();
    const { body } = await run({ roomId: "r1" }, api);
    expect(api.listSessions).toHaveBeenCalledWith({ limit: 6, live: false, room_id: "r1" });
    expect(api.getSessionStatistics).toHaveBeenCalledWith("s1");
    expect(body.chosenBecause).toMatch(/of this room/);
    expect(body.otherRecentSessions).toEqual([{ sessionId: "s0", room: "Older", mostAtOnce: 5 }]);
  });

  it("explains when there is no finished session", async () => {
    const api = client({ listSessions: jest.fn().mockResolvedValue({ data: [] }) });
    const { text } = await run({}, api);
    expect(text).toMatch(/No finished sessions found/);
    expect(api.getSessionStatistics).not.toHaveBeenCalled();
  });

  it("points out that someone was alone, and that the counts differ", async () => {
    const api = client({
      getSessionStatistics: jest.fn().mockResolvedValue(stats({ max_concurrent_participants: 1 })),
      listSessionParticipants: jest.fn().mockResolvedValue({ total_count: 1, data: people(1) }),
    });
    const { body } = await run({ sessionId: "s1" }, api);
    expect(body.notes[0]).toMatch(/never more than one participant/);
    expect(body.notes[1]).toMatch(/2 distinct browser\(s\).*1 record\(s\).*does not say why/);
  });

  it("says that a running session has no quality data yet", async () => {
    const api = client({
      getSessionStatistics: jest
        .fn()
        .mockResolvedValue(stats({ session_live: true, session_end_time: null, max_concurrent_participants: null })),
    });
    const { body } = await run({ sessionId: "s1" }, api);
    expect(body.notes).toEqual([expect.stringMatching(/still running/)]);
    expect(body.session.durationMinutes).toBeUndefined();
  });

  it("finds one person by name, external ID or ID, past the first page", async () => {
    const page = jest.fn().mockImplementation((_id: string, { limit, offset }: any) =>
      Promise.resolve({ total_count: 130, data: people(Math.min(limit, 130 - offset), offset) }),
    );
    for (const participant of ["synthetic 129", "EXT-129", "p129"]) {
      const api = client({ listSessionParticipants: page });
      const { body } = await run({ sessionId: "s1", participant }, api);
      expect(body.participants).toMatchObject({ recorded: 130, matching: 1, checked: 1 });
      expect(body.participants.results[0].participantId).toBe("p129");
      expect(api.getParticipantLogs).toHaveBeenCalledTimes(1);
    }
  });

  it("says when nobody matches, without checking anyone", async () => {
    const api = client();
    const { body } = await run({ sessionId: "s1", participant: "nobody" }, api);
    expect(body.notes.join()).toMatch(/Nobody matching "nobody" among the 2/);
    expect(body.participants).toMatchObject({ matching: 0, checked: 0 });
    expect(api.getParticipantLogs).not.toHaveBeenCalled();
  });

  it("walks a large session with offset", async () => {
    const api = client({
      getSessionStatistics: jest.fn().mockResolvedValue(stats({ active_participants: 30 })),
      listSessionParticipants: jest.fn().mockResolvedValue({ total_count: 30, data: people(12, 12) }),
    });
    const { body } = await run({ sessionId: "s1", offset: 12 }, api);
    expect(api.listSessionParticipants).toHaveBeenCalledWith("s1", { limit: 12, offset: 12 });
    expect(body.participants.nextOffset).toBe(24);
  });

  it("returns what it has when one part fails", async () => {
    const noStats = await run(
      { sessionId: "s1" },
      client({ getSessionStatistics: jest.fn().mockRejectedValue(failure(500, "Synthetic outage")) }),
    );
    expect(noStats.body.missing).toEqual([expect.stringMatching(/^Session facts: .*Synthetic outage/)]);
    expect(noStats.body.participants.checked).toBe(2);

    const noPeople = await run(
      { sessionId: "s1" },
      client({ listSessionParticipants: jest.fn().mockRejectedValue(failure(500, "Synthetic outage")) }),
    );
    expect(noPeople.body.missing).toEqual([expect.stringMatching(/^Participants: .*Synthetic outage/)]);
    expect(noPeople.body.session.durationMinutes).toBe(30.5);
    expect(noPeople.body.participants).toBeUndefined();
  });

  it("is an error when the session cannot be read at all", async () => {
    const gone = jest.fn().mockRejectedValue(failure(404, "Not found"));
    const { res, text } = await run({ sessionId: "nope" }, client({ getSessionStatistics: gone, listSessionParticipants: gone }));
    expect(res.isError).toBe(true);
    expect(text).toMatch(/404/);
  });
});
