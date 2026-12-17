// End-to-end check of the MCP endpoint with the official MCP client, the way
// Claude Code or Cursor connect to it.
//
//   node scripts/mcp-smoke.mjs <base-url> <write-key> <read-key>
//
// The keys must belong to the demo account (see .github/workflows/ci.yml).

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const [base = "http://localhost:3000", writeKey, readKey] = process.argv.slice(2);
const url = new URL("/api/mcp", base);
let failures = 0;

function check(ok, label, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok || !detail ? "" : ` — ${detail}`}`);
  if (!ok) failures += 1;
}

async function connect(key) {
  const client = new Client({ name: "herbarium-smoke", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: key ? { Authorization: `Bearer ${key}` } : {} },
  });
  await client.connect(transport);
  return client;
}

async function call(client, name, args = {}) {
  let res;
  try {
    res = await client.callTool({ name, arguments: args });
  } catch (e) {
    // Input the SDK rejects before the tool runs.
    return { error: true, text: String(e.message), data: null };
  }
  const text = res.content?.[0]?.text ?? "";
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {}
  return { error: Boolean(res.isError), text, data };
}

// No key, wrong key: refused before any tool runs.
const anonymous = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
check(anonymous.status === 401, "no key → 401", String(anonymous.status));
try {
  await connect("hbm_wrongwrongwrongwrongwrong");
  check(false, "wrong key → refused at connect");
} catch {
  check(true, "wrong key → refused at connect");
}

const writer = await connect(writeKey);
const { tools } = await writer.listTools();
const names = tools.map((t) => t.name).sort();
check(
  JSON.stringify(names) ===
    JSON.stringify(["create_application", "get_application", "get_stats", "list_applications", "list_cvs", "list_follow_ups", "set_status", "update_application", "whoami"]),
  "tool list",
  names.join(","),
);
check(!names.some((n) => n.includes("delete")), "no delete tool");

const me = await call(writer, "whoami");
check(me.data?.agent === "CI writer" && me.data?.scope === "write", "whoami", me.text);

const all = await call(writer, "list_applications", { limit: 200 });
check(all.data?.total > 0, "list_applications", all.text.slice(0, 200));

const abroad = await call(writer, "list_applications", { type: ["abroad"] });
check(abroad.data?.applications.every((a) => a.types.includes("abroad")), "filter by type");

const stats = await call(writer, "get_stats");
check(stats.data?.total === all.data?.total, "get_stats", stats.text.slice(0, 200));

const cvs = await call(writer, "list_cvs");
check(Array.isArray(cvs.data) && cvs.data.length > 0, "list_cvs");

const followUps = await call(writer, "list_follow_ups");
check(Array.isArray(followUps.data?.due), "list_follow_ups");

const created = await call(writer, "create_application", {
  company: "Smoke Test Lab",
  role: "Agent intern",
  types: ["research", "abroad"],
  cv_id: cvs.data[0].id,
  applied_on: "2026-12-01",
  follow_up_on: "2026-12-11",
});
check(!created.error && created.data?.number > 0, "create_application", created.text);
const id = created.data?.id;

const byNumber = await call(writer, "get_application", { number: created.data?.number });
check(byNumber.data?.id === id && byNumber.data?.cv_label === cvs.data[0].label, "get_application by number");

const edited = await call(writer, "update_application", { id, notes: "Added by the smoke test", city: "Lyon" });
check(edited.data?.notes === "Added by the smoke test" && edited.data?.role === "Agent intern", "update_application", edited.text);

const moved = await call(writer, "set_status", { id, status: "interview" });
check(moved.data?.status === "interview", "set_status", moved.text);

const detail = await call(writer, "get_application", { id });
check(detail.data?.history.at(-1)?.by === "CI writer", "history signed by the key", JSON.stringify(detail.data?.history));

const invalid = await call(writer, "set_status", { id, status: "hired" });
check(invalid.error, "invalid status refused");

const badDate = await call(writer, "update_application", { id, applied_on: "1st December" });
check(badDate.error, "invalid date refused");

const missing = await call(writer, "get_application", { id: "00000000-0000-4000-8000-000000000000" });
check(missing.error && /No application/.test(missing.text), "unknown id refused", missing.text);

const reader = await connect(readKey);
const readList = await call(reader, "list_applications");
check(!readList.error, "read key can list");
const readWrite = await call(reader, "set_status", { id, status: "offer" });
check(readWrite.error && /read-only/.test(readWrite.text), "read key cannot write", readWrite.text);

await writer.close();
await reader.close();

console.log(failures ? `\n${failures} check(s) failed` : "\nAll MCP checks passed");
process.exit(failures ? 1 : 0);
