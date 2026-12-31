#!/usr/bin/env node
/**
 * Does signing in to a deployed server work? (#75)
 *
 *   node scripts/oauth-canary.mjs https://mcp.digitalsamba.com
 *
 * Part 1 needs no account. It walks the public sign-in as an MCP client and a
 * browser would (register, authorize, approve), then returns from Digital
 * Samba with a made-up code. The server exchanges that code using its real
 * client credentials, and Digital Samba's status says what works:
 *
 *   400  credentials accepted, code refused: sign-in works
 *   401  our client credentials are refused: nobody can sign in
 *   5xx  the token endpoint is failing: nobody can sign in
 *
 * Part 2 runs when OAUTH_CANARY_SESSION is set: the access token this server
 * issued to a test account. It calls list-rooms, which proves that a real
 * token still works against /oauth-api/v1. Each use extends the session by 30
 * days, but the Digital Samba token behind it ends a year after sign-in, and
 * then someone has to sign in again.
 *
 * OAUTH_CANARY_CLIENT_ID: reuse this registration (each use renews it) rather
 * than leaving a new one behind, for 60 days, on every run.
 *
 * Node 20+, no dependencies. Exit code 0 = works, 1 = broken, 2 = usage.
 */
import { createHash, randomBytes } from "node:crypto";

const BASE = process.argv[2]?.replace(/\/+$/, "");
if (!BASE) {
  console.error("usage: oauth-canary.mjs <base-url>");
  process.exit(2);
}
// Never contacted: the script reads the redirect instead of following it.
const REDIRECT_URI = "http://127.0.0.1:9/oauth-canary";
const RETRY_DELAY_MS = Number(process.env.OAUTH_CANARY_RETRY_MS ?? 20_000);

const request = (url, init = {}) =>
  fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(35_000),
    ...init,
  }).catch((err) => {
    throw new Error(
      `No answer from ${new URL(url).host} (${err.cause?.code ?? err.name}).`,
    );
  });
const form = (fields, cookie) => ({
  method: "POST",
  headers: {
    "Content-Type": "application/x-www-form-urlencoded",
    Cookie: cookie,
  },
  body: new URLSearchParams(fields),
});
const cookies = (res) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

async function register() {
  const res = await request(`${BASE}/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Sign-in check",
      redirect_uris: [REDIRECT_URI],
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  if (res.status !== 201) {
    throw new Error(`Client registration answered ${res.status}, not 201.`);
  }
  return (await res.json()).client_id;
}

function authorize(clientId) {
  const challenge = createHash("sha256")
    .update(randomBytes(32).toString("base64url"))
    .digest("base64url");
  return request(
    `${BASE}/oauth/authorize?${new URLSearchParams({
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      response_type: "code",
      code_challenge: challenge,
      code_challenge_method: "S256",
    })}`,
    { headers: { Accept: "application/json, text/html;q=0.5" } },
  );
}

async function checkSignIn() {
  const saved = process.env.OAUTH_CANARY_CLIENT_ID;
  let consent = await authorize(saved || (await register()));
  if (saved && consent.status === 400) {
    console.log("note OAUTH_CANARY_CLIENT_ID is unknown here; registering");
    consent = await authorize(await register());
  }
  const consentId = (await consent.text()).match(
    /name="consent_id" value="([^"]+)"/,
  )?.[1];
  if (consent.status !== 200 || !consentId) {
    throw new Error(`The approval page answered ${consent.status}.`);
  }

  const approved = await request(
    `${BASE}/oauth/authorize`,
    form({ consent_id: consentId, decision: "approve" }, cookies(consent)),
  );
  const location = approved.headers.get("location");
  if (approved.status !== 303 || !location) {
    throw new Error(`Approving answered ${approved.status}, not 303.`);
  }

  // Where the user would log in. A redirect to a login page is fine.
  const login = await request(location);
  if (login.status >= 400) {
    throw new Error(`Digital Samba's sign-in page answered ${login.status}.`);
  }
  console.log(`ok   Digital Samba's sign-in page -> ${login.status}`);

  const state = new URL(location).searchParams.get("state") ?? "";
  const back = await request(
    `${BASE}/oauth/callback?${new URLSearchParams({ code: "oauth-canary-invalid-code", state })}`,
    { headers: { Cookie: cookies(approved) } },
  );
  const result = back.headers.get("location");
  const detail = result
    ? (new URL(result).searchParams.get("error_description") ?? "no error")
    : `status ${back.status}, no redirect`;
  // TokenExchangeError's message (src/oauth.ts)
  const status = detail.match(/^Token exchange failed: (\d+)$/)?.[1];
  if (status === "401") {
    throw new Error(
      "Digital Samba refuses this server's client credentials (401), so nobody can sign in.",
    );
  }
  if (status !== "400") {
    throw new Error(
      `Exchanging a code with Digital Samba fails, so nobody can sign in: ${detail}. Expected 400 for an invalid code.`,
    );
  }
  console.log(
    "ok   token endpoint accepts our credentials (400 for a bad code)",
  );
}

async function checkSession(token) {
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  const send = async (message) => {
    const res = await request(`${BASE}/mcp?read_only=true`, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", ...message }),
    });
    if (res.status === 401) {
      throw new Error("The test account's session has ended. Sign in again.");
    }
    if (!res.ok) throw new Error(`${message.method} answered ${res.status}.`);
    const text = await res.text();
    const id = res.headers.get("mcp-session-id");
    if (id) headers["mcp-session-id"] = id;
    if (message.id === undefined) return undefined;
    const data = text.startsWith("{")
      ? [text]
      : [...text.matchAll(/^data: (.+)$/gm)].map((m) => m[1]);
    return data.map((d) => JSON.parse(d)).find((m) => m.id === message.id);
  };

  await send({
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "oauth-canary", version: "1" },
    },
  });
  try {
    await send({ method: "notifications/initialized" });
    const reply = await send({
      id: 2,
      method: "tools/call",
      params: { name: "list-rooms", arguments: { limit: 1 } },
    });
    // Not the reply's text: this log is public.
    if (!reply?.result || reply.result.isError) {
      throw new Error("list-rooms fails for a signed-in account.");
    }
  } finally {
    await request(`${BASE}/mcp`, { method: "DELETE", headers }).catch(() => {});
  }
  console.log("ok   list-rooms works for a signed-in account");
}

/** One retry, so a restart or a network blip is not reported as an outage. */
async function check(run) {
  try {
    await run();
  } catch (first) {
    console.log(`retry ${first.message}`);
    await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    try {
      await run();
    } catch (err) {
      console.log(`FAIL ${err.message}`);
      process.exitCode = 1;
    }
  }
}

const session = process.env.OAUTH_CANARY_SESSION;
if (!session) console.log("skip signed-in check: no OAUTH_CANARY_SESSION");
await Promise.all([
  check(checkSignIn),
  session && check(() => checkSession(session)),
]);
