import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { AgentError, callAgent, createAgentServer } from "@/lib/agents/server";
import { looksLikeToken } from "@/lib/agents/tokens";

// MCP endpoint for agents (Claude, Cursor, ChatGPT...). Stateless JSON mode:
// each POST builds a server bound to the caller's personal key.
//   Authorization: Bearer hbm_...

const MAX_BODY = 256 * 1024;

function error(status: number, message: string, headers: Record<string, string> = {}) {
  return Response.json({ jsonrpc: "2.0", error: { code: -32001, message }, id: null }, { status, headers });
}

const unauthorized = (message: string) => error(401, message, { "WWW-Authenticate": 'Bearer realm="herbarium"' });

/** Reads the body once, refusing it as soon as it passes MAX_BODY. */
async function readBody(request: Request): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export async function POST(request: Request) {
  const token = (request.headers.get("authorization") ?? "").match(/^Bearer\s+(\S+)$/i)?.[1] ?? "";
  if (!looksLikeToken(token)) {
    return unauthorized("Missing Herbarium key. Send Authorization: Bearer hbm_… (create one in Profile → Agents).");
  }

  const text = await readBody(request);
  if (text === null) return error(413, "Request too large.");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null }, { status: 400 });
  }

  // Check the key when the client connects, so a wrong key fails at setup
  // rather than on the first tool call.
  const messages = Array.isArray(body) ? body : [body];
  if (messages.some((m) => (m as { method?: string } | null)?.method === "initialize")) {
    try {
      await callAgent(token, "whoami");
    } catch (e) {
      if (e instanceof AgentError && ["invalid_token", "expired_token"].includes(e.code)) return unauthorized(e.message);
      if (e instanceof AgentError && e.code === "rate_limited") return error(429, e.message, { "Retry-After": "60" });
      return error(503, "Herbarium is unavailable. Try again shortly.");
    }
  }

  const server = createAgentServer(token);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request, { parsedBody: body });
}

// No sessions and no server-sent stream: only POST is served.
function notAllowed() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}

export { notAllowed as GET, notAllowed as DELETE };
