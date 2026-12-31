/**
 * HTTP Transport for Digital Samba MCP Server
 *
 * Implements StreamableHTTPServerTransport for remote MCP connections.
 * Supports session management and Bearer token authentication.
 */

import express, { Request, Response, NextFunction } from "express";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";

import {
  createServer,
  VERSION,
  VERSION_INFO,
  GIT_COMMIT,
  COMMITS_AHEAD,
  getDisplayVersion,
  isDevBuild,
} from "../server.js";
import logger from "../logger.js";
import apiKeyContext from "../auth.js";
import { SessionRegistry } from "../session-registry.js";
import { registerAuthorizeRoutes } from "./oauth-routes.js";
import { rateLimit } from "../rate-limit.js";
import { isPublicRequest } from "./public-paths.js";
import { escapeHtml } from "../oauth-consent.js";
import {
  wwwAuthenticate,
  protectedResourceMetadata,
  PROTECTED_RESOURCE_METADATA_PATH,
} from "./oauth-discovery.js";
import { resolveApiUrls, apiHost } from "../api-urls.js";
import { getStoreStatus } from "../session-store.js";
import { healthProblems } from "../health.js";
import { callerId, clientLabel, logSessionStart } from "../usage-log.js";
import {
  parseToolAccess,
  TOOL_GROUPS,
  ToolAccess,
  ToolAccessError,
} from "../tool-access.js";
import {
  loadOAuthConfig,
  getAuthorizationServerMetadata,
  getAccessTokenFromSession,
  getActiveSessionCount,
  // DCR functions
  registerClient,
  validateClientMetadata,
  revokeToken,
  exchangeAuthorizationCode,
  clientIdFromBasicAuth,
  getRegisteredClientCount,
  isOAuthSessionId,
  touchSession,
} from "../oauth.js";

export interface HttpTransportConfig {
  /** Port to listen on (default: 3000) */
  port?: number;
  /** Host to bind to (default: 0.0.0.0) */
  host?: string;
  /** Enable CORS (default: true) */
  cors?: boolean;
  /** Require authentication (default: true in production) */
  requireAuth?: boolean;
}

// 0 disables the idle sweep entirely.
const SESSION_IDLE_TIMEOUT_MS = Number(
  process.env.SESSION_IDLE_TIMEOUT_MS ?? 30 * 60 * 1000,
);
const SESSION_SWEEP_INTERVAL_MS = Number(
  process.env.SESSION_SWEEP_INTERVAL_MS ?? 5 * 60 * 1000,
);

// 0 disables the cap.
const MAX_HTTP_SESSIONS = Number(process.env.MAX_HTTP_SESSIONS ?? 1000);

// Active transport sessions, with idle tracking (see session-registry.ts).
const transports = new SessionRegistry<StreamableHTTPServerTransport>({
  idleTimeoutMs: SESSION_IDLE_TIMEOUT_MS,
  maxSessions: MAX_HTTP_SESSIONS,
});

/**
 * Authentication middleware
 * Validates Bearer token and extracts API key
 * Supports both direct API keys and OAuth session tokens
 */
/**
 * @param oauthIssuer OAuth issuer URL, used to give 401s an absolute
 *   resource_metadata link (RFC 9728); undefined when OAuth is not configured.
 */
function authMiddleware(requireAuth: boolean, oauthIssuer?: string) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    // Skip auth for health check, server info (GET only), favicon, and OAuth endpoints
    // POST/DELETE to "/" is the MCP endpoint and requires auth
    if (isPublicRequest(req.path, req.method, req.headers.accept)) {
      next();
      return;
    }

    const authHeader = req.headers.authorization;

    if (!authHeader && requireAuth) {
      // Include WWW-Authenticate header for OAuth discovery
      res.setHeader("WWW-Authenticate", wwwAuthenticate(oauthIssuer, req.path));
      res.status(401).json({
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message: "Authentication required. Provide Bearer token.",
        },
        id: null,
      });
      return;
    }

    if (authHeader) {
      const [scheme, token] = authHeader.split(" ");
      if (scheme?.toLowerCase() !== "bearer" || !token) {
        res.status(401).json({
          jsonrpc: "2.0",
          error: {
            code: -32001,
            message: "Invalid authorization header. Use: Bearer <api-key>",
          },
          id: null,
        });
        return;
      }

      // Check if this is an OAuth session token
      // Support both prefixed (oauth:xxx) and direct session IDs (from Claude Desktop DCR flow)
      let sessionId: string | null = null;
      if (token.startsWith("oauth:")) {
        sessionId = token.substring(6);
      } else if (isOAuthSessionId(token)) {
        // Shaped like a session ID we issued, so treat it as one even when the
        // session is gone. Falling through to the developer-key branch here
        // would send a dead session ID to the API as if it were a key: the
        // client gets a confusing "Unauthenticated" from the API instead of a
        // 401, never learns to re-authenticate, and can never recover.
        sessionId = token;
      }

      if (sessionId) {
        const accessToken = await getAccessTokenFromSession(sessionId);

        if (!accessToken) {
          // Point the client at the OAuth metadata so it can re-authorize
          // itself rather than needing the connector removed and re-added.
          res.setHeader(
            "WWW-Authenticate",
            wwwAuthenticate(oauthIssuer, req.path, {
              code: "invalid_token",
              description: "The OAuth session has expired",
            }),
          );
          res.status(401).json({
            jsonrpc: "2.0",
            error: {
              code: -32001,
              message:
                "Invalid or expired OAuth session. Please re-authenticate.",
            },
            id: null,
          });
          return;
        }

        // Slide the session's expiry forward so an actively used connection
        // never has to re-authorise. Best-effort: a failed extension must not
        // fail the request the user actually made.
        void touchSession(sessionId).catch((err: any) =>
          logger.warn(`Could not extend session expiry: ${err?.message}`),
        );

        // Use the OAuth access token directly with /oauth-api/v1/* endpoints
        (req as any).apiKey = accessToken;
        (req as any).isOAuthSession = true; // Flag to use OAuth API URL
        (req as any).oauthSessionId = sessionId;
        logger.debug(
          `OAuth session authenticated: ${sessionId.substring(0, 8)}...`,
        );
      } else {
        // Direct API key (legacy mode) - uses /api/v1/*
        (req as any).apiKey = token;
        (req as any).isOAuthSession = false;
      }
    }

    next();
  };
}

/**
 * CORS middleware
 */
function corsMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.header(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, mcp-session-id",
  );

  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }

  next();
}

/**
 * Start the HTTP transport server
 */
export async function startHttpServer(
  config: HttpTransportConfig = {},
): Promise<void> {
  const port = config.port || parseInt(process.env.PORT || "3000", 10);
  const host = config.host || process.env.HOST || "0.0.0.0";
  const cors = config.cors ?? true;
  const requireAuth =
    config.requireAuth ?? process.env.NODE_ENV === "production";

  // Resolved once at startup, logged, and shown in /health (see api-urls.ts).
  const apiUrls = resolveApiUrls();
  logger.info(
    `API: developer keys -> ${apiUrls.keyApiUrl} (${apiUrls.keySource}); OAuth -> ${apiUrls.oauthApiUrl}`,
  );
  for (const warning of apiUrls.warnings) {
    logger.warn(`API URL configuration: ${warning}`);
  }

  // Loaded before the routes so /health can report whether it is configured.
  const oauthConfig = loadOAuthConfig();

  const app = express();

  // Behind nginx-proxy, which appends the peer address to X-Forwarded-For.
  // Trusting only private and loopback hops makes req.ip the real client
  // address there, while a client connecting directly cannot spoof it.
  app.set("trust proxy", "loopback, linklocal, uniquelocal");

  // Middleware
  app.use(express.json());
  app.use(express.urlencoded({ extended: true })); // For OAuth token endpoint (form data)
  if (cors) {
    app.use(corsMiddleware);
  }
  app.use(authMiddleware(requireAuth, oauthConfig?.issuer));

  // The two store counts scan Redis, and /health is public and polled by
  // the deploy workflows, so they are cached rather than run per request.
  const STORE_COUNTS_TTL_MS = 60 * 1000;
  let storeCounts: {
    at: number;
    oauthSessions: number;
    registeredClients: number;
  } | null = null;
  let storeCountsPending: Promise<void> | null = null;
  let storeCountsFailed = false;

  async function refreshStoreCounts(): Promise<void> {
    const [oauthSessions, registeredClients] = await Promise.all([
      getActiveSessionCount(),
      getRegisteredClientCount(),
    ]);
    storeCounts = { at: Date.now(), oauthSessions, registeredClients };
    storeCountsFailed = false;
  }

  // Health check endpoint
  app.get("/health", async (_req, res) => {
    if (!storeCounts || Date.now() - storeCounts.at > STORE_COUNTS_TTL_MS) {
      // One refresh at a time, however many requests arrive together.
      storeCountsPending ??= refreshStoreCounts().finally(() => {
        storeCountsPending = null;
      });
      try {
        await storeCountsPending;
      } catch (err: any) {
        storeCountsFailed = true;
        logger.warn(`Health: store counts unavailable: ${err?.message}`);
      }
    }
    const store = getStoreStatus();
    const problems = healthProblems({
      oauthConfigured: !!oauthConfig,
      store,
      storeCountsFailed,
      apiUrlWarnings: apiUrls.warnings,
    });
    res.json({
      status: problems.length > 0 ? "degraded" : "ok",
      problems,
      version: VERSION,
      commit: GIT_COMMIT,
      transport: "http",
      apiHost: apiHost(apiUrls.keyApiUrl),
      oauthApiHost: apiHost(apiUrls.oauthApiUrl),
      activeSessions: transports.size,
      streamingSessions: transports.streamingCount,
      sweptSessions: transports.sweptCount,
      evictedSessions: transports.evictedCount,
      oauthSessions: storeCounts?.oauthSessions ?? null,
      registeredClients: storeCounts?.registeredClients ?? null,
      // Non-secret configuration, so a misconfigured host is visible from
      // outside without shell access.
      config: {
        oauth: !!oauthConfig,
        sessionStore: store.backend,
        sessionStoreConnected: store.connected,
        apiKeySource: apiUrls.keySource,
      },
    });
  });

  // Favicon endpoint - serve the Digital Samba embedded icon
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = dirname(__filename);
  let faviconSvg: string;
  try {
    faviconSvg = readFileSync(
      join(__dirname, "../assets/favicon.svg"),
      "utf-8",
    );
  } catch {
    faviconSvg = ""; // Fallback if file not found
  }

  app.get("/favicon.svg", (_req, res) => {
    if (faviconSvg) {
      res.type("image/svg+xml").send(faviconSvg);
    } else {
      res.status(404).send("Not found");
    }
  });

  app.get("/favicon.ico", (_req, res) => {
    // Redirect to SVG - browsers handle this fine
    res.redirect("/favicon.svg");
  });

  // OpenAI domain verification
  app.get("/.well-known/openai-apps-challenge", (_req, res) => {
    res.type("text/plain").send("hevvpZcBGrNfzsXv4xcA9B84z9RLpRUs2JHpXzXsiWw");
  });

  // OAuth endpoints (only if configured)
  if (oauthConfig) {
    // RFC 8414 - OAuth Authorization Server Metadata
    app.get("/.well-known/oauth-authorization-server", (_req, res) => {
      res.json(getAuthorizationServerMetadata(oauthConfig));
    });

    // RFC 9728 - OAuth Protected Resource Metadata, one document per MCP
    // endpoint: "/" (the URL customers are given) and "/mcp".
    app.get(PROTECTED_RESOURCE_METADATA_PATH, (_req, res) => {
      res.json(protectedResourceMetadata(oauthConfig.issuer, ""));
    });
    app.get(`${PROTECTED_RESOURCE_METADATA_PATH}/mcp`, (_req, res) => {
      res.json(protectedResourceMetadata(oauthConfig.issuer, "/mcp"));
    });

    // =========================================================================
    // Dynamic Client Registration (DCR) - RFC 7591
    // Claude Desktop registers itself as an OAuth client
    // =========================================================================
    // Server-to-server: claude.ai registers from a few shared IPs, so this
    // only stops floods. Each registration is stored for 30 days.
    const registerLimit = rateLimit({
      name: "oauth-register",
      windowMs: 10 * 60 * 1000,
      max: 100,
    });
    const tokenLimit = rateLimit({
      name: "oauth-token",
      windowMs: 10 * 60 * 1000,
      max: 300,
    });

    app.post("/oauth/register", registerLimit, async (req, res) => {
      const metadata = validateClientMetadata(req.body);
      if (metadata.ok === false) {
        res.status(400).json({
          error: metadata.error,
          error_description: metadata.description,
        });
        return;
      }
      const {
        client_name,
        redirect_uris,
        grant_types,
        response_types,
        token_endpoint_auth_method,
      } = metadata.value;

      try {
        const client = await registerClient({
          client_name,
          redirect_uris,
          grant_types,
          response_types,
          token_endpoint_auth_method,
        });

        logger.info(`DCR: Client registered - ${client.client_name}`);

        // Return client credentials per RFC 7591
        res.status(201).json({
          client_id: client.client_id,
          client_secret: client.client_secret,
          client_name: client.client_name,
          redirect_uris: client.redirect_uris,
          grant_types: client.grant_types,
          response_types: client.response_types,
          token_endpoint_auth_method: client.token_endpoint_auth_method,
        });
      } catch (err: any) {
        logger.error(`DCR error: ${err.message}`);
        res.status(500).json({
          error: "server_error",
          error_description: err.message,
        });
      }
    });

    // Authorize (with consent) and callback: see oauth-routes.ts
    registerAuthorizeRoutes(app, oauthConfig);

    // =========================================================================
    // OAuth token endpoint - Exchange authorization code for access token
    // Claude calls this after receiving the code at its callback
    // =========================================================================
    app.post("/oauth/token", tokenLimit, async (req, res) => {
      const { grant_type, code, redirect_uri, code_verifier } = req.body;
      // client_secret_basic clients send the client ID in the header only
      const client_id =
        req.body.client_id || clientIdFromBasicAuth(req.headers.authorization);

      if (grant_type !== "authorization_code") {
        res.status(400).json({
          error: "unsupported_grant_type",
          error_description: "Only authorization_code grant is supported",
        });
        return;
      }

      if (!code || !client_id || !redirect_uri) {
        res.status(400).json({
          error: "invalid_request",
          error_description:
            "Missing required parameters: code, client_id, redirect_uri",
        });
        return;
      }

      const tokens = await exchangeAuthorizationCode(
        code as string,
        client_id as string,
        redirect_uri as string,
        code_verifier as string | undefined,
      );

      if (!tokens) {
        res.status(400).json({
          error: "invalid_grant",
          error_description:
            "Invalid, expired, or already-used authorization code",
        });
        return;
      }

      logger.info(
        `OAuth: Token issued for client ${(client_id as string).substring(0, 8)}...`,
      );

      // Return tokens per OAuth 2.0 spec
      res.json(tokens);
    });

    // RFC 7009 token revocation. Ends the MCP session; always 200, so it
    // cannot be used to probe whether a token exists.
    app.post("/oauth/revoke", tokenLimit, async (req, res) => {
      try {
        await revokeToken(req.body?.token);
      } catch (err: any) {
        logger.error(`OAuth revoke error: ${err?.message}`);
        res.status(503).json({ error: "temporarily_unavailable" });
        return;
      }
      res.status(200).end();
    });

    logger.info("OAuth endpoints enabled (with DCR and consent)");
  }

  // MCP handler function (shared between /mcp and / routes)
  const handleMcpPost = async (req: Request, res: Response) => {
    const mcpSessionId = req.headers["mcp-session-id"] as string | undefined;
    const authHeader = req.headers.authorization;

    logger.info(
      `MCP POST: path=${req.path}, mcp-session-id=${mcpSessionId?.substring(0, 8) || "none"}, auth=${authHeader ? "present" : "missing"}`,
    );

    let transport: StreamableHTTPServerTransport;

    try {
      if (mcpSessionId && transports.has(mcpSessionId)) {
        // Reuse existing session
        transport = transports.get(mcpSessionId)!;
        transports.touch(mcpSessionId);
        logger.debug(`Reusing session: ${mcpSessionId}`);
      } else if (!mcpSessionId && isInitializeRequest(req.body)) {
        // New session initialization
        logger.info("Initializing new MCP session");

        // Fixed for the life of the session, like the rest of its config
        let access: ToolAccess;
        try {
          access = parseToolAccess(
            new URL(req.originalUrl, "http://localhost").searchParams,
          );
        } catch (error) {
          if (!(error instanceof ToolAccessError)) throw error;
          res.status(400).json({
            jsonrpc: "2.0",
            error: { code: -32602, message: error.message },
            id: (req.body as { id?: unknown }).id ?? null,
          });
          return;
        }

        if (!(await transports.makeRoom())) {
          res.setHeader("Retry-After", "30");
          res.status(503).json({
            jsonrpc: "2.0",
            error: {
              code: -32000,
              message: "Server is at capacity. Try again shortly.",
            },
            id: null,
          });
          return;
        }

        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (id) => {
            transports.add(id, transport);
            logger.info(`Session initialized: ${id}`);
            const key = (req as any).apiKey as string | undefined;
            logSessionStart({
              session: id,
              auth: !key
                ? "none"
                : (req as any).isOAuthSession
                  ? "oauth"
                  : "key",
              caller: callerId(key),
              client: clientLabel(req.body?.params?.clientInfo),
              ...(access.readOnly && { read_only: true as const }),
              ...(access.groups && { groups: access.groups }),
            });
          },
          onsessionclosed: (id) => {
            transports.remove(id);
            logger.info(`Session closed: ${id}`);
          },
        });

        transport.onclose = () => {
          if (transport.sessionId) {
            transports.remove(transport.sessionId);
            logger.debug(
              `Transport closed, session cleaned up: ${transport.sessionId}`,
            );
          }
        };

        // Create server with API key from auth header if present
        const apiKey = (req as any).apiKey;
        const isOAuthSession = (req as any).isOAuthSession;

        // OAuth sessions use /oauth-api/v1/*, direct API keys use /api/v1/*
        const apiUrl = isOAuthSession ? apiUrls.oauthApiUrl : apiUrls.keyApiUrl;

        logger.debug(
          `Creating server with API URL: ${apiUrl} (OAuth: ${isOAuthSession})`,
        );

        const server = createServer({
          apiKey,
          apiUrl,
          access,
        });

        await server.connect(transport);
        logger.debug("Server connected to transport");
      } else if (mcpSessionId) {
        // Unknown or expired session. The spec requires 404 here: it is the
        // client's cue to re-initialize with a fresh session. Returning 400
        // wedges the client until a human reconnects it, which matters now
        // that idle sessions are swept (see session-registry.ts).
        res.status(404).json({
          jsonrpc: "2.0",
          error: {
            code: -32001,
            message: "Session not found. Session may have expired.",
          },
          id: null,
        });
        return;
      } else {
        // No session ID and not an initialize request
        res.status(400).json({
          jsonrpc: "2.0",
          error: {
            code: -32000,
            message:
              "Invalid request. First request must be an initialize request.",
          },
          id: null,
        });
        return;
      }

      // Run the request in the API key context so tools can access it
      const apiKey = (req as any).apiKey;
      if (apiKey) {
        await apiKeyContext.run(apiKey, async () => {
          await transport.handleRequest(req, res, req.body);
        });
      } else {
        await transport.handleRequest(req, res, req.body);
      }
    } catch (error: any) {
      logger.error(`MCP request error: ${error.message}`, error);
      res.status(500).json({
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: `Internal error: ${error.message}`,
        },
        id: null,
      });
    }
  };

  // MCP GET handler function (for SSE streaming)
  const handleMcpGet = async (req: Request, res: Response) => {
    const sessionId = req.headers["mcp-session-id"] as string;

    if (!sessionId) {
      res.status(400).json({
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message: "Invalid or missing session ID",
        },
        id: null,
      });
      return;
    }

    if (!transports.has(sessionId)) {
      // 404 tells the client to re-initialize rather than treating this as a
      // hard failure - see the POST handler for why this matters.
      res.status(404).json({
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message: "Session not found. Session may have expired.",
        },
        id: null,
      });
      return;
    }

    const transport = transports.get(sessionId)!;

    // An SSE stream can stay open for hours with no other traffic. Count it as
    // in-flight for the whole time it is open so the idle sweep can't evict a
    // session that is actively streaming.
    transports.openStream(sessionId);
    // Start the idle clock from when the stream ends, not when it began.
    res.on("close", () => transports.closeStream(sessionId));

    const apiKey = (req as any).apiKey;
    if (apiKey) {
      await apiKeyContext.run(apiKey, async () => {
        await transport.handleRequest(req, res);
      });
    } else {
      await transport.handleRequest(req, res);
    }
  };

  // MCP DELETE handler function
  const handleMcpDelete = async (req: Request, res: Response) => {
    const sessionId = req.headers["mcp-session-id"] as string;

    if (!sessionId) {
      res.status(400).json({
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message: "Invalid or missing session ID",
        },
        id: null,
      });
      return;
    }

    if (!transports.has(sessionId)) {
      // 404 tells the client to re-initialize rather than treating this as a
      // hard failure - see the POST handler for why this matters.
      res.status(404).json({
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message: "Session not found. Session may have expired.",
        },
        id: null,
      });
      return;
    }

    const transport = transports.get(sessionId)!;
    transports.touch(sessionId);
    const apiKey = (req as any).apiKey;
    if (apiKey) {
      await apiKeyContext.run(apiKey, async () => {
        await transport.handleRequest(req, res);
      });
    } else {
      await transport.handleRequest(req, res);
    }
  };

  // Register MCP handlers on both /mcp and / (root) paths
  // Claude Desktop may POST to root URL when connecting
  app.post("/mcp", handleMcpPost);
  app.get("/mcp", handleMcpGet);
  app.delete("/mcp", handleMcpDelete);

  // Also handle MCP on root path for Claude Desktop compatibility
  app.post("/", handleMcpPost);
  app.get("/", (req, res, _next) => {
    // If Accept header includes event-stream, treat as MCP SSE request
    if (req.headers.accept?.includes("text/event-stream")) {
      return handleMcpGet(req, res);
    }

    const serverInfo = {
      name: "@digitalsamba/embedded-api-mcp-server",
      version: VERSION,
      transport: "StreamableHTTP",
      protocol: "MCP",
      endpoints: {
        mcp: "/mcp",
        health: "/health",
        ...(oauthConfig && {
          oauth_metadata: "/.well-known/oauth-authorization-server",
          oauth_authorize: "/oauth/authorize",
          oauth_register: "/oauth/register",
          oauth_token: "/oauth/token",
        }),
      },
      oauth_enabled: !!oauthConfig,
      ...VERSION_INFO,
    };

    // Return JSON if explicitly requested
    if (req.headers.accept?.includes("application/json")) {
      return res.json(serverInfo);
    }

    // The address customers should connect to: this deployment's own, so dev
    // never hands out production setup commands
    const mcpUrl = escapeHtml(
      `${(oauthConfig?.issuer ?? `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "")}/mcp`,
    );

    // Return branded HTML landing page for browsers
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Digital Samba MCP Server</title>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="icon" type="image/x-icon" href="/favicon.ico">
  <link rel="apple-touch-icon" href="/favicon.svg">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
  <style>
    :root {
      --ds-blue: #3771e0;
      --ds-blue-dark: #264f9c;
      --ds-coral: #f06859;
      --ds-navy: #323e66;
      --ds-text: #222326;
      --ds-gray: #6a6d77;
      --ds-light: #fafafa;
    }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: 'DM Sans', -apple-system, sans-serif;
      background: var(--ds-light);
      min-height: 100vh;
      color: var(--ds-text);
      overflow-x: hidden;
    }
    .hero {
      background: linear-gradient(165deg, var(--ds-navy) 0%, #1a2340 100%);
      padding: 60px 24px 80px;
      position: relative;
      overflow: hidden;
    }
    .hero::before {
      content: '';
      position: absolute;
      top: -50%;
      right: -20%;
      width: 600px;
      height: 600px;
      background: radial-gradient(circle, rgba(55, 113, 224, 0.15) 0%, transparent 70%);
      animation: float 20s ease-in-out infinite;
    }
    .hero::after {
      content: '';
      position: absolute;
      bottom: -30%;
      left: -10%;
      width: 400px;
      height: 400px;
      background: radial-gradient(circle, rgba(240, 104, 89, 0.1) 0%, transparent 70%);
      animation: float 15s ease-in-out infinite reverse;
    }
    @keyframes float {
      0%, 100% { transform: translate(0, 0) scale(1); }
      50% { transform: translate(30px, -20px) scale(1.1); }
    }
    .hero-content {
      max-width: 680px;
      margin: 0 auto;
      position: relative;
      z-index: 1;
    }
    .logo-row {
      display: flex;
      align-items: center;
      gap: 16px;
      margin-bottom: 32px;
    }
    .logo {
      height: 32px;
      width: auto;
    }
    .badge {
      background: rgba(255,255,255,0.1);
      backdrop-filter: blur(10px);
      border: 1px solid rgba(255,255,255,0.15);
      padding: 6px 14px;
      border-radius: 100px;
      font-size: 13px;
      font-weight: 500;
      color: rgba(255,255,255,0.9);
      letter-spacing: 0.02em;
    }
    .hero h1 {
      font-size: clamp(2rem, 5vw, 3rem);
      font-weight: 700;
      color: white;
      line-height: 1.15;
      margin-bottom: 16px;
      letter-spacing: -0.02em;
    }
    .hero h1 span {
      background: linear-gradient(135deg, var(--ds-blue) 0%, #5a9aff 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
    }
    .hero p {
      font-size: 1.125rem;
      color: rgba(255,255,255,0.7);
      line-height: 1.7;
      max-width: 520px;
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: rgba(34, 197, 94, 0.15);
      border: 1px solid rgba(34, 197, 94, 0.3);
      padding: 8px 16px;
      border-radius: 100px;
      margin-top: 24px;
      font-size: 14px;
      color: #4ade80;
      font-weight: 500;
    }
    .status-dot {
      width: 8px;
      height: 8px;
      background: #22c55e;
      border-radius: 50%;
      box-shadow: 0 0 12px rgba(34, 197, 94, 0.6);
      animation: pulse 2s ease-in-out infinite;
    }
    @keyframes pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.6; transform: scale(0.9); }
    }
    .main {
      max-width: 680px;
      margin: -40px auto 0;
      padding: 0 24px 60px;
      position: relative;
      z-index: 2;
    }
    .card {
      background: white;
      border-radius: 16px;
      box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05), 0 20px 40px -8px rgba(50, 62, 102, 0.12);
      overflow: hidden;
      margin-bottom: 24px;
    }
    .card-header {
      padding: 20px 24px;
      border-bottom: 1px solid #eef1f6;
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .card-header h2 {
      font-size: 15px;
      font-weight: 600;
      color: var(--ds-text);
      letter-spacing: -0.01em;
    }
    .card-icon {
      width: 36px;
      height: 36px;
      background: linear-gradient(135deg, var(--ds-blue) 0%, var(--ds-blue-dark) 100%);
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .card-icon svg {
      width: 18px;
      height: 18px;
      stroke: white;
    }
    .card-body {
      padding: 24px;
    }
    .url-box {
      background: var(--ds-navy);
      border-radius: 10px;
      padding: 16px 20px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 14px;
      color: #a8c7fa;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .url-box code {
      overflow-x: auto;
      white-space: nowrap;
    }
    .copy-btn {
      background: rgba(255,255,255,0.1);
      border: none;
      padding: 8px 12px;
      border-radius: 6px;
      color: white;
      cursor: pointer;
      font-size: 12px;
      font-weight: 500;
      font-family: 'DM Sans', sans-serif;
      transition: all 0.2s;
      white-space: nowrap;
    }
    .copy-btn:hover {
      background: rgba(255,255,255,0.2);
    }
    .platforms {
      display: grid;
      gap: 12px;
    }
    .platform-link {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 16px 20px;
      background: var(--ds-light);
      border-radius: 12px;
      text-decoration: none;
      color: var(--ds-text);
      transition: all 0.2s;
      border: 1px solid transparent;
    }
    .platform-link:hover {
      background: white;
      border-color: #e5e8ed;
      transform: translateX(4px);
    }
    .platform-icon {
      width: 40px;
      height: 40px;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .platform-icon svg {
      width: 20px;
      height: 20px;
    }
    .platform-icon.claude { background: linear-gradient(135deg, #d97706 0%, #f59e0b 100%); }
    .platform-icon.claude svg { fill: white; }
    .platform-icon.chatgpt { background: linear-gradient(135deg, #059669 0%, #10b981 100%); }
    .platform-icon.chatgpt svg { fill: white; }
    .platform-icon.other { background: linear-gradient(135deg, var(--ds-gray) 0%, #8b8f99 100%); }
    .platform-icon.other svg { stroke: white; }
    .platform-info h3 {
      font-size: 15px;
      font-weight: 600;
      margin-bottom: 2px;
    }
    .platform-info p {
      font-size: 13px;
      color: var(--ds-gray);
    }
    .platform-arrow {
      margin-left: auto;
      color: var(--ds-gray);
      opacity: 0;
      transform: translateX(-8px);
      transition: all 0.2s;
    }
    .platform-link:hover .platform-arrow {
      opacity: 1;
      transform: translateX(0);
    }
    .accordion {
      border: 1px solid #e5e8ed;
      border-radius: 12px;
      overflow: hidden;
    }
    .accordion-item {
      border-bottom: 1px solid #e5e8ed;
    }
    .accordion-item:last-child {
      border-bottom: none;
    }
    .accordion-header {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 16px 20px;
      background: white;
      cursor: pointer;
      transition: all 0.2s;
      border: none;
      width: 100%;
      text-align: left;
      font-family: inherit;
    }
    .accordion-header:hover {
      background: var(--ds-light);
    }
    .accordion-header[aria-expanded="true"] {
      background: var(--ds-light);
    }
    .accordion-chevron {
      margin-left: auto;
      transition: transform 0.2s;
      color: var(--ds-gray);
    }
    .accordion-header[aria-expanded="true"] .accordion-chevron {
      transform: rotate(180deg);
    }
    .accordion-content {
      display: none;
      padding: 0 20px 20px;
      background: var(--ds-light);
    }
    .accordion-content.open {
      display: block;
    }
    .setup-code {
      background: var(--ds-navy);
      border-radius: 8px;
      padding: 14px 16px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 13px;
      color: #a8c7fa;
      overflow-x: auto;
      margin: 12px 0;
      position: relative;
    }
    .setup-code code {
      white-space: pre;
    }
    .setup-code.wrap {
      padding-right: 72px;
    }
    .setup-code.wrap code {
      white-space: normal;
      overflow-wrap: anywhere;
    }
    .setup-note a {
      color: var(--ds-blue);
    }
    .setup-code .copy-code {
      position: absolute;
      top: 8px;
      right: 8px;
      background: rgba(255,255,255,0.1);
      border: none;
      padding: 4px 8px;
      border-radius: 4px;
      color: white;
      cursor: pointer;
      font-size: 11px;
      font-family: 'DM Sans', sans-serif;
    }
    .setup-code .copy-code:hover {
      background: rgba(255,255,255,0.2);
    }
    .setup-step {
      font-size: 14px;
      color: var(--ds-text);
      margin: 8px 0;
      line-height: 1.6;
    }
    .setup-step strong {
      color: var(--ds-navy);
    }
    .setup-note {
      font-size: 13px;
      color: var(--ds-gray);
      margin-top: 8px;
      padding-left: 12px;
      border-left: 2px solid #e5e8ed;
    }
    .quick-links {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .quick-link {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 10px 16px;
      background: var(--ds-light);
      border-radius: 8px;
      text-decoration: none;
      color: var(--ds-text);
      font-size: 14px;
      font-weight: 500;
      transition: all 0.2s;
      border: 1px solid transparent;
    }
    .quick-link:hover {
      background: white;
      border-color: #e5e8ed;
      color: var(--ds-blue);
    }
    .quick-link.primary {
      background: var(--ds-blue);
      color: white;
    }
    .quick-link.primary:hover {
      background: var(--ds-blue-dark);
      border-color: transparent;
      color: white;
    }
    .footer {
      text-align: center;
      padding: 24px;
      color: var(--ds-gray);
      font-size: 13px;
    }
    .footer a {
      color: var(--ds-blue);
      text-decoration: none;
    }
    .version-tag {
      font-family: 'JetBrains Mono', monospace;
      font-size: 12px;
      background: rgba(55, 113, 224, 0.1);
      color: var(--ds-blue);
      padding: 4px 10px;
      border-radius: 6px;
      margin-left: auto;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .dev-badge {
      background: var(--ds-coral);
      color: white;
      font-size: 10px;
      font-weight: 600;
      padding: 2px 6px;
      border-radius: 4px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .commits-ahead {
      color: var(--ds-gray);
      font-size: 11px;
      font-weight: 400;
    }
  </style>
</head>
<body>
  <div class="hero">
    <div class="hero-content">
      <div class="logo-row">
        <img src="https://dashboard.digitalsamba.com/logo-light.svg" alt="Digital Samba" class="logo">
        <span class="badge">MCP Server</span>
      </div>
      <h1>Manage your video platform<br>with <span>natural language</span></h1>
      <p>Connect your Digital Samba account to AI assistants like Claude and ChatGPT. Create rooms, manage recordings, and control your video infrastructure, just by asking.</p>
      <div class="status-pill">
        <span class="status-dot"></span>
        Server operational
      </div>
    </div>
  </div>

  <div class="main">
    <div class="card">
      <div class="card-header">
        <div class="card-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/></svg></div>
        <h2>Quick Connect</h2>
        <span class="version-tag">${isDevBuild() ? '<span class="dev-badge">Dev</span>' : ""}v${getDisplayVersion()}${COMMITS_AHEAD > 0 ? ` <span class="commits-ahead">+${COMMITS_AHEAD} commits</span>` : ""}</span>
      </div>
      <div class="card-body">
        <div class="url-box">
          <code id="serverUrl">${mcpUrl}</code>
          <button class="copy-btn" onclick="navigator.clipboard.writeText(document.getElementById('serverUrl').textContent);this.textContent='Copied!';setTimeout(()=>this.textContent='Copy',2000)">Copy</button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z"/><path d="m2 22 3-3"/><path d="M7.5 13.5 10 11"/><path d="M10.5 16.5 13 14"/><path d="m18 3-4 4h6l-4 4"/></svg></div>
        <h2>Setup Guides</h2>
      </div>
      <div class="card-body" style="padding: 0;">
        <div class="accordion">
          <div class="accordion-item">
            <button class="accordion-header" aria-expanded="false" onclick="toggleAccordion(this)">
              <div class="platform-icon claude"><svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M17.3041 3.541h-3.6718l6.696 16.918H24Zm-10.6082 0L0 20.459h3.7442l1.3693-3.5527h7.0052l1.3693 3.5528h3.7442L10.5363 3.5409Zm-.3712 10.2232 2.2914-5.9456 2.2914 5.9456Z"/></svg></div>
              <div class="platform-info">
                <h3>Claude Code</h3>
                <p>Terminal-based AI coding assistant</p>
              </div>
              <svg class="accordion-chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <div class="accordion-content">
              <p class="setup-step">Run this command in your terminal:</p>
              <div class="setup-code">
                <code>claude mcp add --transport http digitalsamba ${mcpUrl}</code>
                <button class="copy-code" onclick="copyCode(this)">Copy</button>
              </div>
              <p class="setup-step">Then use the <strong>/mcp</strong> command in Claude Code to authenticate.</p>
            </div>
          </div>
          <div class="accordion-item">
            <button class="accordion-header" aria-expanded="false" onclick="toggleAccordion(this)">
              <div class="platform-icon claude"><svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M17.3041 3.541h-3.6718l6.696 16.918H24Zm-10.6082 0L0 20.459h3.7442l1.3693-3.5527h7.0052l1.3693 3.5528h3.7442L10.5363 3.5409Zm-.3712 10.2232 2.2914-5.9456 2.2914 5.9456Z"/></svg></div>
              <div class="platform-info">
                <h3>Claude</h3>
                <p>claude.ai and Claude Desktop</p>
              </div>
              <svg class="accordion-chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <div class="accordion-content">
              <p class="setup-step">Open <strong>Customize &gt; Connectors</strong>, click <strong>+ Add</strong>, then <strong>Add custom connector</strong>. Enter this URL and click <strong>Continue</strong>:</p>
              <div class="setup-code">
                <code>${mcpUrl}</code>
                <button class="copy-code" onclick="copyCode(this)">Copy</button>
              </div>
              <p class="setup-step">Leave the sign-in method as <strong>OAuth</strong> and click <strong>Add</strong>. Then click <strong>Connect</strong> and log in to Digital Samba.</p>
              <p class="setup-step">To use it in a chat, click <strong>+</strong> in the message box, choose <strong>Connectors</strong> and switch Digital Samba on.</p>
              <p class="setup-note">
                <strong>Team and Enterprise plans:</strong><br>
                An owner adds the connector under Organization settings &gt; Connectors (Add, then Custom, then Web).<br>
                Each member then clicks Connect under Customize &gt; Connectors.
              </p>
            </div>
          </div>
          <div class="accordion-item">
            <button class="accordion-header" aria-expanded="false" onclick="toggleAccordion(this)">
              <div class="platform-icon chatgpt"><svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"/></svg></div>
              <div class="platform-info">
                <h3>ChatGPT</h3>
                <p>Business, Enterprise and Edu, on the web</p>
              </div>
              <svg class="accordion-chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <div class="accordion-content">
              <p class="setup-step">Open <strong>Plugins</strong>, click the plus button, then <strong>Add custom MCP server</strong>. Enter a name and, under <strong>Connection</strong>, this URL:</p>
              <div class="setup-code">
                <code>${mcpUrl}</code>
                <button class="copy-code" onclick="copyCode(this)">Copy</button>
              </div>
              <p class="setup-step">Choose <strong>OAuth</strong> as the authentication, tick <strong>I understand and want to continue</strong> and click <strong>Create as a plugin</strong>. Log in to Digital Samba, then install the plugin.</p>
              <p class="setup-step">To use it in a chat, type <strong>@</strong> in the message box and select the plugin.</p>
              <p class="setup-step"><strong>Desktop app:</strong> open <strong>Settings &gt; Plugins</strong> and go to the MCP tab. Add an MCP server, select <strong>Streamable HTTP</strong>, enter a name and the URL above, and save. Then click <strong>Authenticate</strong> next to the server and log in to Digital Samba.</p>
              <p class="setup-note">
                <strong>Availability:</strong><br>
                Your workspace must allow creating plugins with MCP servers. On Business, only admins and owners can create them.
              </p>
            </div>
          </div>
          <div class="accordion-item">
            <button class="accordion-header" aria-expanded="false" onclick="toggleAccordion(this)">
              <div class="platform-icon chatgpt"><svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"/></svg></div>
              <div class="platform-info">
                <h3>Codex</h3>
                <p>OpenAI's coding agent</p>
              </div>
              <svg class="accordion-chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <div class="accordion-content">
              <p class="setup-step">Run this command in your terminal:</p>
              <div class="setup-code">
                <code>codex mcp add digitalsamba --url ${mcpUrl}</code>
                <button class="copy-code" onclick="copyCode(this)">Copy</button>
              </div>
              <p class="setup-step">Then log in to Digital Samba:</p>
              <div class="setup-code">
                <code>codex mcp login digitalsamba</code>
                <button class="copy-code" onclick="copyCode(this)">Copy</button>
              </div>
              <p class="setup-step">Use the <strong>/mcp</strong> command in Codex to check that the server is connected.</p>
            </div>
          </div>
          <div class="accordion-item">
            <button class="accordion-header" aria-expanded="false" onclick="toggleAccordion(this)">
              <div class="platform-icon other"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z"/></svg></div>
              <div class="platform-info">
                <h3>Other MCP Clients</h3>
                <p>Cursor, Windsurf, and more</p>
              </div>
              <svg class="accordion-chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <div class="accordion-content">
              <p class="setup-step">Use the server URL with any MCP-compatible client:</p>
              <div class="setup-code">
                <code>${mcpUrl}</code>
                <button class="copy-code" onclick="copyCode(this)">Copy</button>
              </div>
              <p class="setup-step">The server supports <strong>Streamable HTTP</strong> transport with <strong>OAuth 2.0</strong> authentication.</p>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z"/></svg></div>
        <h2>Limit the Tools</h2>
      </div>
      <div class="card-body">
        <p class="setup-step">A connection gets every tool by default. Add parameters to the server URL to give your assistant less.</p>
        <p class="setup-step"><strong>Read only:</strong> nothing can be created, changed or deleted.</p>
        <div class="setup-code wrap">
          <code>${mcpUrl}?read_only=true</code>
          <button class="copy-code" onclick="copyCode(this)">Copy</button>
        </div>
        <p class="setup-step"><strong>Call troubleshooting:</strong> read only, with just the session, diagnostics and analytics tools.</p>
        <div class="setup-code wrap">
          <code>${mcpUrl}?read_only=true&amp;groups=sessions,diagnostics,analytics</code>
          <button class="copy-code" onclick="copyCode(this)">Copy</button>
        </div>
        <p class="setup-step"><strong>Groups:</strong> ${TOOL_GROUPS.join(", ")}.</p>
        <p class="setup-note">In a terminal, put quotes around the URL. The limits guard against mistakes by the assistant; they don't reduce the rights of the account you sign in with. <a href="https://github.com/digitalsamba/embedded-api-mcp-server#limiting-tools">More details</a></p>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/></svg></div>
        <h2>Resources</h2>
      </div>
      <div class="card-body">
        <div class="quick-links">
          <a href="https://developer.digitalsamba.com" class="quick-link primary">API Docs</a>
          <a href="https://github.com/digitalsamba/embedded-api-mcp-server" class="quick-link">GitHub</a>
          <a href="/health" class="quick-link">Health Check</a>
          <a href="/.well-known/oauth-authorization-server" class="quick-link">OAuth Info</a>
        </div>
      </div>
    </div>
  </div>

  <div class="footer">
    &copy; ${new Date().getFullYear()} <a href="https://digitalsamba.com">Digital Samba</a> · Model Context Protocol Server
  </div>

  <script>
    function toggleAccordion(button) {
      const content = button.nextElementSibling;
      const isExpanded = button.getAttribute('aria-expanded') === 'true';

      // Close all other accordions
      document.querySelectorAll('.accordion-header').forEach(header => {
        header.setAttribute('aria-expanded', 'false');
        header.nextElementSibling.classList.remove('open');
      });

      // Toggle this one
      if (!isExpanded) {
        button.setAttribute('aria-expanded', 'true');
        content.classList.add('open');
      }
    }

    function copyCode(button) {
      const code = button.previousElementSibling.textContent;
      navigator.clipboard.writeText(code);
      button.textContent = 'Copied!';
      setTimeout(() => button.textContent = 'Copy', 2000);
    }
  </script>
</body>
</html>`;
    res.type("html").send(html);
  });
  app.delete("/", handleMcpDelete);

  // Evict sessions abandoned without a DELETE (most clients never send one).
  const sweepTimer =
    SESSION_IDLE_TIMEOUT_MS > 0
      ? setInterval(() => {
          transports
            .sweep()
            .catch((err) =>
              logger.error(`Idle session sweep failed: ${err?.message}`),
            );
        }, SESSION_SWEEP_INTERVAL_MS)
      : null;
  // Don't hold the event loop open on account of the sweep.
  sweepTimer?.unref();

  // Start listening
  app.listen(port, host, () => {
    logger.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    logger.info(`Digital Samba MCP Server (HTTP)`);
    logger.info(`Version: ${VERSION}`);
    logger.info(`Transport: StreamableHTTP`);
    logger.info(`Listening: http://${host}:${port}`);
    logger.info(`MCP Endpoint: http://${host}:${port}/mcp`);
    logger.info(`Auth: ${requireAuth ? "Required" : "Optional"}`);
    logger.info(
      `Idle session sweep: ${
        SESSION_IDLE_TIMEOUT_MS > 0
          ? `every ${SESSION_SWEEP_INTERVAL_MS / 1000}s, timeout ${SESSION_IDLE_TIMEOUT_MS / 60000}min`
          : "disabled"
      }`,
    );
    logger.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  });

  // Graceful shutdown
  process.on("SIGINT", async () => {
    logger.info("Shutting down HTTP server...");
    if (sweepTimer) clearInterval(sweepTimer);
    for (const [id, transport] of transports.entries()) {
      logger.debug(`Closing session: ${id}`);
      await transport.close();
    }
    process.exit(0);
  });

  process.on("SIGTERM", async () => {
    logger.info("Received SIGTERM, shutting down...");
    if (sweepTimer) clearInterval(sweepTimer);
    for (const transport of transports.values()) {
      await transport.close();
    }
    process.exit(0);
  });
}
