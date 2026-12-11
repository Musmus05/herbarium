import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { AgentError, callAgent, createAgentServer } from "@/lib/agents/server";
import { looksLikeToken } from "@/lib/agents/tokens";

// MCP endpoint for agents (Claude, Cursor, ChatGPT...). Stateless: each HTTP
// request builds a server bound to the caller's personal key.
//   Authorization: Bearer hbm_...

function unauthorized(message: string) {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32001, message }, id: null },
    { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="herbarium"' } },
  );
}

async function handle(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.match(/^Bearer\s+(\S+)$/i)?.[1] ?? "";
  if (!looksLikeToken(token)) {
    return unauthorized("Missing Herbarium key. Send Authorization: Bearer hbm_… (create one in Profile → Agents).");
  }

  // Check the key when the client connects, so a wrong key fails at setup
  // rather than on the first tool call.
  if (request.method === "POST") {
    const body = await request.clone().json().catch(() => null);
    const messages = Array.isArray(body) ? body : [body];
    if (messages.some((m) => m?.method === "initialize")) {
      try {
        await callAgent(token, "whoami");
      } catch (e) {
        if (e instanceof AgentError && ["invalid_token", "expired_token"].includes(e.code)) {
          return unauthorized(e.message);
        }
      }
    }
  }

  const server = createAgentServer(token);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: 256 * 1024,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}

export { handle as GET, handle as POST, handle as DELETE };
