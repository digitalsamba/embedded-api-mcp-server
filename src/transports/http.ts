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
import { renderStartPage } from "../start-page.js";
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

  // What /health reports and the start page's status pill shows
  async function currentHealthProblems() {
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
    return healthProblems({
      oauthConfigured: !!oauthConfig,
      store: getStoreStatus(),
      storeCountsFailed,
      apiUrlWarnings: apiUrls.warnings,
    });
  }

  // Health check endpoint
  app.get("/health", async (_req, res) => {
    const problems = await currentHealthProblems();
    const store = getStoreStatus();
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
  app.get("/", async (req, res) => {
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
    const mcpUrl = `${(oauthConfig?.issuer ?? `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "")}/mcp`;

    const problems = await currentHealthProblems();
    res.type("html").send(
      renderStartPage({
        mcpUrl,
        version: {
          display: getDisplayVersion(),
          dev: isDevBuild(),
          commitsAhead: COMMITS_AHEAD,
        },
        healthy: problems.length === 0,
      }),
    );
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
