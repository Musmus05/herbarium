import { todayIso } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";

const PAGE = 1000; // the API returns at most this many rows per request

/** Every row of a query, page by page; throws if any page fails. */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

// Downloads everything the signed-in user owns, as JSON. A partial export is
// never sent: if any part fails, the download fails.
export async function GET() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new Response(null, { status: 401 });

  try {
    const [profile, applications, cvs, events, keys, activity] = await Promise.all([
      supabase.from("profiles").select("*").maybeSingle().then(({ data, error }) => {
        if (error) throw error;
        return data;
      }),
      all((a, b) => supabase.from("applications").select("*").order("number").range(a, b)),
      all((a, b) => supabase.from("cvs").select("*").order("created_at").order("id").range(a, b)),
      all((a, b) => supabase.from("status_events").select("*").order("at").order("id").range(a, b)),
      all((a, b) =>
        supabase.from("api_tokens").select("id, name, prefix, scope, expires_at, last_used_at, created_at").order("created_at").order("id").range(a, b),
      ),
      all((a, b) => supabase.from("agent_activity").select("*").order("at").order("id").range(a, b)),
    ]);

    const body = {
      exported_at: new Date().toISOString(),
      account: { id: auth.user.id, email: auth.user.email, created_at: auth.user.created_at },
      profile,
      applications,
      cvs,
      status_events: events,
      agent_keys: keys,
      agent_activity: activity,
    };

    return new Response(JSON.stringify(body, null, 2), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="herbarium-${todayIso()}.json"`,
        "cache-control": "private, no-store",
      },
    });
  } catch {
    return new Response("Export failed. Try again.", { status: 503, headers: { "cache-control": "no-store" } });
  }
}
