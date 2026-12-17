import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { CHANNELS, FOLLOW_UP_DAYS, STATUSES, TYPES, type Application, type Status } from "@/lib/domain";
import { medianDelay, pipelineCounts, responseRate } from "@/lib/stats";
import type { Database, Json } from "@/lib/supabase/types";

// The MCP server agents talk to. Every tool goes through public.agent_call,
// which checks the key and only touches that key's owner's rows. Deleting is
// not offered: it stays a human action in the app.

type AgentApplication = Application & { cv_label: string | null };
/** What lists return: enough to pick an application, without the long text. */
type Summary = Pick<Application, "id" | "number" | "company" | "role" | "type" | "types" | "status" | "city" | "country" | "applied_on" | "follow_up_on"> & { cv: string | null };

/** Errors raised by agent_call, rewritten for the agent reading them. */
const ERRORS: Record<string, string> = {
  invalid_token: "This Herbarium key is not valid. Create a new one in Profile → Agents.",
  expired_token: "This Herbarium key has expired. Create a new one in Profile → Agents.",
  read_only_token: "This key is read-only. Ask the user for a key with write access.",
  rate_limited: "Too many calls with this key (60 per minute). Wait a minute and try again.",
  not_found: "No application with this id belongs to the user.",
  invalid_cv: "No CV with this id belongs to the user. Call list_cvs to see them.",
  empty_update: "Pass at least one field to change besides id.",
};

export class AgentError extends Error {
  constructor(public code: string) {
    super(ERRORS[code] ?? "The request was refused by Herbarium.");
  }
}

function client() {
  return createSupabaseClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
}

export async function callAgent<T = unknown>(token: string, tool: string, args: Record<string, unknown> = {}) {
  const { data, error } = await client().rpc("agent_call", {
    p_token: token,
    p_tool: tool,
    p_args: args as Json,
  });
  // Key errors are raised; errors in the tool itself come back as
  // {agent_error, sqlstate}, so the call still counts toward the limit.
  const failure =
    error ??
    (data && typeof data === "object" && !Array.isArray(data) && "agent_error" in data
      ? { message: String(data.agent_error), code: String((data as { sqlstate?: unknown }).sqlstate ?? "") }
      : null);
  if (failure) {
    const code = Object.keys(ERRORS).find((k) => failure.message === k || failure.message.includes(k));
    if (code) throw new AgentError(code);
    // Constraint and type errors: the input was wrong (bad enum, too long...).
    if (/^(22|23)/.test(failure.code ?? "")) throw new AgentError("invalid_input");
    throw new Error("Herbarium could not complete the request.");
  }
  return data as T;
}

// Inputs -------------------------------------------------------------------

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const nullable = <T extends z.ZodType>(s: T) => s.nullable().optional();

const applicationFields = {
  company: z.string().trim().min(1).max(120).describe("Company, lab or organisation"),
  role: z.string().trim().min(1).max(160).describe("Internship title"),
  types: z
    .array(z.enum(TYPES))
    .min(1)
    .max(TYPES.length)
    .optional()
    .describe("Kinds of internship, all that apply (e.g. research and abroad). Replaces the existing list."),
  type: z.enum(TYPES).optional().describe("Deprecated: a single kind. Use types."),
  status: z.enum(STATUSES).optional().describe("Where it stands. Defaults to applied."),
  channel: z.enum(CHANNELS).optional().describe("How the user applied"),
  city: nullable(z.string().trim().max(80)),
  country: nullable(z.string().trim().max(80)),
  url: nullable(z.string().trim().max(500).regex(/^https?:\/\/\S+$/i, "Use an http(s) link")).describe("Link to the offer"),
  cv_id: nullable(z.string().uuid()).describe("CV sent with it, from list_cvs"),
  applied_on: nullable(day).describe("Date the application was sent"),
  follow_up_on: nullable(day).describe(`Date to follow up. Usually ${FOLLOW_UP_DAYS} days after applied_on.`),
  answered_on: nullable(day).describe("Date the company answered"),
  start_on: nullable(day).describe("Internship start date"),
  duration_months: nullable(z.number().int().min(1).max(24)),
  contact_name: nullable(z.string().trim().max(120)),
  contact_email: nullable(z.string().trim().email().max(200)),
  notes: nullable(z.string().max(5000)).describe("Free notes. Replaces the existing notes: read them first to append."),
  feedback: nullable(z.string().max(5000)).describe("What the company said"),
};

const id = z.string().uuid().describe("Application id (from list_applications)");

// Output -------------------------------------------------------------------

function json(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
}

/** The fields an agent needs to pick an application, without the long text. */
function summary(a: AgentApplication): Summary {
  return {
    id: a.id,
    number: a.number,
    company: a.company,
    role: a.role,
    type: a.type,
    types: a.types,
    status: a.status,
    city: a.city,
    country: a.country,
    applied_on: a.applied_on,
    follow_up_on: a.follow_up_on,
    cv: a.cv_label,
  };
}

function guard<A>(fn: (args: A) => Promise<ReturnType<typeof json>>) {
  return async (args: A) => {
    try {
      return await fn(args);
    } catch (e) {
      const message =
        e instanceof AgentError
          ? e.code === "invalid_input"
            ? "Herbarium refused a value (check enums, dates and lengths)."
            : e.message
          : "Herbarium could not complete the request.";
      return { content: [{ type: "text" as const, text: message }], isError: true };
    }
  };
}

export function createAgentServer(token: string) {
  const server = new McpServer(
    { name: "herbarium", title: "Herbarium", version: "2.0.0" },
    {
      instructions:
        "Herbarium is the user's internship application tracker. Each application has a number (N° 001), " +
        "a type, a status in a pipeline (to_apply → applied → followed_up → interview → offer, or rejected, no_answer, withdrawn) " +
        "and optionally the CV that was sent. Read before writing; never invent dates the user did not give. " +
        "Applications cannot be deleted through this server: tell the user to do it in the app.",
    },
  );

  const readOnly = { readOnlyHint: true, openWorldHint: false } as const;
  const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

  server.registerTool(
    "whoami",
    {
      title: "Who am I",
      description: "Name and permissions of the key in use, and the user's display name.",
      annotations: readOnly,
    },
    guard(async () => json(await callAgent(token, "whoami"))),
  );

  server.registerTool(
    "list_applications",
    {
      title: "List applications",
      description:
        "The user's applications, newest first, with optional filters. Returns summaries; use get_application for notes and history. " +
        "When next_offset is set, call again with offset = next_offset for the next page.",
      inputSchema: {
        status: z.array(z.enum(STATUSES)).optional().describe("Keep only these statuses"),
        type: z.array(z.enum(TYPES)).optional().describe("Keep applications having any of these internship types"),
        search: z.string().max(100).optional().describe("Text to find in company, role, city or country"),
        limit: z.number().int().min(1).max(200).optional().describe("Default 50"),
        offset: z.number().int().min(0).optional().describe("Skip this many results (paging)"),
      },
      annotations: readOnly,
    },
    guard(async (args) => json(await callAgent(token, "list_applications", args))),
  );

  server.registerTool(
    "get_application",
    {
      title: "Get an application",
      description: "Everything about one application, including notes, feedback and its status history (who changed it and when). Pass id, or number (the N° shown in the app).",
      inputSchema: {
        id: id.optional(),
        number: z.number().int().min(1).optional().describe("Accession number, e.g. 12 for N° 012"),
      },
      annotations: readOnly,
    },
    guard(async ({ id: appId, number }) => {
      if (!appId && !number) throw new AgentError("not_found");
      return json(await callAgent(token, "get_application", appId ? { id: appId } : { number }));
    }),
  );

  server.registerTool(
    "list_follow_ups",
    {
      title: "Follow-ups due",
      description: "Applications still waiting for an answer whose follow-up date is today or past, oldest first.",
      annotations: readOnly,
    },
    guard(async () => json(await callAgent(token, "list_follow_ups"))),
  );

  server.registerTool(
    "get_stats",
    {
      title: "Search statistics",
      description: "Counts per status and type, response rate and median days to an answer.",
      annotations: readOnly,
    },
    guard(async () => {
      const apps = await callAgent<Application[]>(token, "stats_rows");
      const byType = Object.fromEntries(TYPES.map((t) => [t, apps.filter((a) => (a.types ?? [a.type]).includes(t)).length]));
      const rate = responseRate(apps);
      return json({
        total: apps.length,
        by_status: pipelineCounts(apps),
        by_type: byType,
        response_rate: rate === null ? null : Math.round(rate * 100) / 100,
        median_days_to_answer: medianDelay(apps),
      });
    }),
  );

  server.registerTool(
    "list_cvs",
    {
      title: "List CVs",
      description: "The user's CV versions, with how many applications used each. Files are not exposed.",
      annotations: readOnly,
    },
    guard(async () => json(await callAgent(token, "list_cvs"))),
  );

  server.registerTool(
    "create_application",
    {
      title: "Add an application",
      description: "Records a new application. company and role are required; status defaults to applied.",
      inputSchema: applicationFields,
      annotations: write,
    },
    guard(async (fields) => json(summary(await callAgent<AgentApplication>(token, "create_application", { fields })))),
  );

  server.registerTool(
    "update_application",
    {
      title: "Edit an application",
      description: "Changes some fields of an application. Only the fields you pass change; pass null to clear one.",
      inputSchema: {
        id,
        ...Object.fromEntries(
          Object.entries(applicationFields).map(([k, s]) => [k, s.optional()]),
        ) as { [K in keyof typeof applicationFields]: z.ZodOptional<(typeof applicationFields)[K]> },
      },
      annotations: { ...write, idempotentHint: true },
    },
    guard(async ({ id: appId, ...fields }) => {
      if (!Object.values(fields).some((v) => v !== undefined)) throw new AgentError("empty_update");
      return json(await callAgent(token, "update_application", { id: appId, fields }));
    }),
  );

  server.registerTool(
    "set_status",
    {
      title: "Move an application",
      description: "Moves an application to another status. The change is recorded in its history under this key's name.",
      inputSchema: { id, status: z.enum(STATUSES) },
      annotations: { ...write, idempotentHint: true },
    },
    guard(async ({ id: appId, status }: { id: string; status: Status }) =>
      json(summary(await callAgent<AgentApplication>(token, "set_status", { id: appId, status }))),
    ),
  );

  return server;
}
