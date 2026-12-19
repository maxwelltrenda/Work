// Mercy Culture Facilities connector: a small MCP server (plain HTTP, JSON replies) that a team
// member adds to their own Claude account as a custom connector, so the Facilities page published
// inside Claude can use the same database as the website.
//
// Address: /functions/v1/facilities-mcp/<private link>. The link is made in the website's
// Settings › Use in Claude and is stored only as a SHA-256 hash in connector_links; it is never
// logged. The connector works out whose link it is, then acts as that person with a real sign-in
// of their own (row-level security and every database rule apply exactly as on the website).
//
// Tools: whoami, db (one table read or change, from a fixed list of tables and query steps),
// rpc (one database function, from a fixed list: the same ones the website calls).
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.58.0";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const anonClient = () => createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });

// ---------------------------------------------------------------------------
// What the page may do. Anything else is refused before it reaches the database.
// ---------------------------------------------------------------------------
const TABLES = new Set([
  "categories", "checklist_subtasks", "checklist_tasks", "contractors", "event_crew", "events",
  "gear_reservations", "item_transactions", "items", "locations", "maint_requests", "maint_subtasks",
  "maint_time", "maint_updates", "notifications", "paint_cans", "paint_spots", "personal_tasks",
  "pm_runs", "pm_tasks", "pulled_work", "task_notes", "team_members", "time_off", "tool_checkouts",
  "tools", "work_sessions",
  // Campus events. Read only: every change goes through the ce_* functions below, which check who is asking.
  "ce_blockouts", "ce_config", "ce_departments", "ce_event_contacts", "ce_events", "ce_guide_requests", "ce_guides", "ce_log",
  "ce_messages", "ce_resets", "ce_reviews", "ce_rooms", "ce_setups", "ce_teams", "pco_bookings", "pco_rooms",
  // Sunday Team app (row-level security decides who sees and changes what, as on the website).
  "sunday_config", "sunday_dms", "sunday_feedback", "sunday_guides", "sunday_list", "sunday_messages", "sunday_plans", "sunday_roster", "sunday_tasks",
  // Team days (whole-team checklists). Leadership (lead_*) is left out on purpose.
  "team_day_items", "team_days",
]);
const RPCS = new Set([
  "add_category", "add_location", "cancel_reservation", "ce_pco_refresh", "checklist_timer", "checkout_tool",
  "clear_notifications", "free_task_start", "get_gameplan", "lookup_code", "maint_send_reply",
  "maint_timer", "mark_checkout_lost", "mark_labels_printed", "mark_notifications_seen",
  "needs_first_admin", "nudge_member", "paint_move", "people_activity", "pm_mark", "pm_period_start", "pm_refresh", "pm_save_task",
  "pm_set_active", "pm_set_assignees", "pm_set_contractor", "pm_set_once", "pm_set_once_time",
  "pm_set_preps", "pm_set_run_days", "pm_set_shared", "pm_set_step_people", "pm_set_work_days",
  "pm_step", "pm_timer", "pulled_end", "pulled_pause", "pulled_start", "record_gear_checks",
  "remove_category", "remove_location", "rename_category", "report_tool_problem", "reserve_gear",
  "return_tool", "return_tool_checkout", "scan_item", "set_gameplan_days", "set_member_schedule",
  "set_tool_status", "start_checklist_week", "team_add_person", "team_update_person",
  "time_off_add", "time_off_remove",
  // Campus events (the private calendar link is never made through Claude).
  "ce_ask_guide", "ce_blockout", "ce_cancel_mine", "ce_conflicts", "ce_decide", "ce_edit", "ce_guide_done", "ce_has_feed",
  "ce_is_admin", "ce_mark_duplicate", "ce_mark_pco", "ce_people", "ce_post", "ce_request", "ce_reset", "ce_reset_review", "ce_review",
  "ce_save_guide", "ce_set_config", "ce_set_fee", "ce_set_team",
  // Sunday Team app (joining with ?join stays on the website).
  "sunday_dm_read", "sunday_dm_send", "sunday_ensure_tasks", "sunday_feedback_answer", "sunday_feedback_send", "sunday_list_add", "sunday_list_done", "sunday_list_remove", "sunday_people", "sunday_post", "sunday_set_slack",
  "sunday_sync_now", "sunday_task_assign", "sunday_task_done",
  "team_day_tick",
]);
// The first step says what to do; the rest narrow it down or shape the answer.
const ACTIONS = new Set(["select", "insert", "update", "upsert", "delete"]);
const STEPS = new Set([
  "select", "eq", "neq", "is", "in", "gt", "gte", "lt", "lte", "not", "ilike", "or", "contains",
  "order", "limit", "range", "single", "maybeSingle",
]);
const MAX_STEPS = 40;
const MAX_BODY = 512 * 1024;   // one request
const MAX_ARG = 200 * 1024;    // one step's arguments, as JSON
const COLUMN = /^[A-Za-z_][\w.]*$/;
const OPTION_KEYS = new Set(["ascending", "nullsFirst", "count", "head", "onConflict", "ignoreDuplicates", "defaultToNull", "referencedTable", "foreignTable"]);

const TOOLS = [
  {
    name: "whoami",
    description: "Which Facilities team member this link belongs to.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "db",
    description: "Read or change one Facilities table as this team member, with the same permissions they have on the website. "
      + "steps is a list like [[\"select\",\"*\"],[\"eq\",\"active\",true],[\"order\",\"name\"]]: the first step is select, insert, update, upsert or delete; "
      + "the rest are filters (eq, neq, is, in, gt, gte, lt, lte, not, ilike, or, contains) and order, limit, range, single, maybeSingle, or select after a change.",
    inputSchema: {
      type: "object",
      properties: {
        table: { type: "string", enum: [...TABLES] },
        steps: { type: "array", items: { type: "array" }, minItems: 1, maxItems: MAX_STEPS },
      },
      required: ["table", "steps"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
  {
    name: "rpc",
    description: "Run one of the Facilities app's database functions as this team member (start or stop a timer, check out a tool, save a schedule...). args are named as the website names them.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", enum: [...RPCS] },
        args: { type: "object" },
      },
      required: ["name"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
];

// ---------------------------------------------------------------------------
// Checking the page's requests
// ---------------------------------------------------------------------------
class Refused extends Error {}
const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isScalar = (v: unknown) => v === null || ["string", "number", "boolean"].includes(typeof v);
function column(v: unknown) {
  if (typeof v !== "string" || v.length > 80 || !COLUMN.test(v)) throw new Refused("Bad column name.");
}
function options(v: unknown) {
  if (v === undefined) return;
  if (!isPlain(v)) throw new Refused("Bad options.");
  for (const [k, x] of Object.entries(v)) {
    if (!OPTION_KEYS.has(k)) throw new Refused(`Option ${k} is not allowed.`);
    if (!isScalar(x)) throw new Refused("Bad options.");
    if ((k === "referencedTable" || k === "foreignTable") && typeof x === "string") column(x);
  }
}
function text(v: unknown, max = 2000) {
  if (typeof v !== "string" || v.length > max) throw new Refused("Bad text.");
}
function checkStep(step: unknown, i: number): [string, unknown[]] {
  if (!Array.isArray(step) || typeof step[0] !== "string") throw new Refused("Each step is [name, ...arguments].");
  const [m, ...a] = step as [string, ...unknown[]];
  if (i === 0 ? !ACTIONS.has(m) : !STEPS.has(m)) throw new Refused(`Step ${m} is not allowed here.`);
  if (JSON.stringify(a).length > MAX_ARG) throw new Refused("Too much data in one step.");
  switch (m) {
    case "select": if (a[0] !== undefined) text(a[0]); options(a[1]); if (a.length > 2) throw new Refused("Bad select."); break;
    case "insert": case "upsert": {
      const rows = Array.isArray(a[0]) ? a[0] : [a[0]];
      if (!rows.length || rows.length > 500 || !rows.every(isPlain)) throw new Refused("Bad rows.");
      rows.forEach((r) => Object.keys(r as object).forEach(column));
      options(a[1]); break;
    }
    case "update":
      if (!isPlain(a[0])) throw new Refused("Bad change.");
      Object.keys(a[0]).forEach(column); options(a[1]); break;
    case "delete": options(a[0]); break;
    case "eq": case "neq": case "gt": case "gte": case "lt": case "lte":
      column(a[0]); if (!isScalar(a[1]) || a.length !== 2) throw new Refused(`Bad ${m}.`); break;
    case "ilike": column(a[0]); text(a[1], 500); break;
    case "is": column(a[0]); if (![null, true, false].includes(a[1] as never)) throw new Refused("Bad is."); break;
    case "in": column(a[0]); if (!Array.isArray(a[1]) || a[1].length > 1000 || !a[1].every(isScalar)) throw new Refused("Bad in."); break;
    case "not": column(a[0]); text(a[1], 20); if (!isScalar(a[2])) throw new Refused("Bad not."); break;
    case "or": text(a[0], 2000); options(a[1]); break;
    case "contains": column(a[0]); if (!(Array.isArray(a[1]) && a[1].every(isScalar)) && !isPlain(a[1]) && typeof a[1] !== "string") throw new Refused("Bad contains."); break;
    case "order": column(a[0]); options(a[1]); break;
    case "limit": if (!Number.isInteger(a[0]) || (a[0] as number) < 0 || (a[0] as number) > 10000) throw new Refused("Bad limit."); options(a[1]); break;
    case "range":
      if (!Number.isInteger(a[0]) || !Number.isInteger(a[1]) || (a[0] as number) < 0 || (a[1] as number) < (a[0] as number)) throw new Refused("Bad range.");
      options(a[2]); break;
    case "single": case "maybeSingle": if (a.length) throw new Refused(`Bad ${m}.`); break;
  }
  return [m, a];
}

// ---------------------------------------------------------------------------
// Acting as the link's owner: a real sign-in of their own, kept for reuse and refreshed
// when it runs out. Only the service role can read connector_links.
// ---------------------------------------------------------------------------
type LinkRow = { user_id: string; access_token: string | null; refresh_token: string | null; token_expires: string | null };

async function saveSession(userId: string, s: { access_token: string; refresh_token: string; expires_at?: number }) {
  await admin.from("connector_links").update({
    access_token: s.access_token,
    refresh_token: s.refresh_token,
    token_expires: new Date((s.expires_at ?? Date.now() / 1000 + 3000) * 1000).toISOString(),
  }).eq("user_id", userId);
}

async function accessToken(row: LinkRow): Promise<string> {
  if (row.access_token && row.token_expires && new Date(row.token_expires).getTime() - Date.now() > 120_000) return row.access_token;
  const auth = anonClient().auth;
  if (row.refresh_token) {
    const { data } = await auth.refreshSession({ refresh_token: row.refresh_token });
    if (data.session) { await saveSession(row.user_id, data.session); return data.session.access_token; }
  }
  // No saved sign-in (or it was ended): sign them in afresh. No email is sent.
  const { data: u, error: ue } = await admin.auth.admin.getUserById(row.user_id);
  if (ue || !u.user?.email) throw new Error("This account no longer exists.");
  const { data: link, error: le } = await admin.auth.admin.generateLink({ type: "magiclink", email: u.user.email });
  if (le || !link.properties?.hashed_token) throw new Error("Could not sign in. Try again in a minute.");
  const { data: v, error: ve } = await auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" });
  if (ve || !v.session) throw new Error("Could not sign in. Try again in a minute.");
  await saveSession(row.user_id, v.session);
  return v.session.access_token;
}

function asUser(token: string): SupabaseClient {
  return createClient(URL_, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------
const reply = (payload: unknown, isError = false) => ({
  content: [{ type: "text", text: JSON.stringify(payload) }],
  structuredContent: isPlain(payload) ? payload : { result: payload },
  ...(isError ? { isError: true } : {}),
});

async function callTool(row: LinkRow, name: string, input: Record<string, unknown>) {
  try {
    if (!isPlain(input)) throw new Refused("Bad input.");
    if (name === "whoami") {
      const { data: u } = await admin.auth.admin.getUserById(row.user_id);
      const email = u.user?.email ?? null;
      return reply({ user: { id: row.user_id, email } });
    }
    if (name === "db") {
      const table = input.table;
      if (typeof table !== "string" || !TABLES.has(table)) throw new Refused("That table is not available.");
      if (!Array.isArray(input.steps) || !input.steps.length || input.steps.length > MAX_STEPS) throw new Refused("Bad steps.");
      if (Object.keys(input).some((k) => k !== "table" && k !== "steps")) throw new Refused("Bad input.");
      const steps = input.steps.map(checkStep);
      if (steps.slice(1).filter(([m]) => m === "select").length > 1) throw new Refused("Only one select after a change.");
      if (steps[0][0] === "select" && steps.slice(1).some(([m]) => m === "select")) throw new Refused("Bad steps.");
      // deno-lint-ignore no-explicit-any
      let q: any = asUser(await accessToken(row)).from(table);
      for (const [m, a] of steps) q = q[m](...a);
      const { data, error, count } = await q;
      return reply({ data: data ?? null, count: count ?? null, error: error ? { message: error.message, code: error.code ?? null } : null });
    }
    if (name === "rpc") {
      const fn = input.name;
      if (typeof fn !== "string" || !RPCS.has(fn)) throw new Refused("That action is not available.");
      if (input.args !== undefined && !isPlain(input.args)) throw new Refused("Bad args.");
      if (JSON.stringify(input.args ?? {}).length > MAX_ARG) throw new Refused("Too much data.");
      if (Object.keys(input).some((k) => k !== "name" && k !== "args")) throw new Refused("Bad input.");
      const { data, error } = await asUser(await accessToken(row)).rpc(fn, (input.args ?? {}) as Record<string, unknown>);
      return reply({ data: data ?? null, error: error ? { message: error.message, code: error.code ?? null } : null });
    }
    return null;
  } catch (e) {
    const message = e instanceof Refused ? e.message : (e instanceof Error ? e.message : "Something went wrong.");
    return reply({ data: null, error: { message } }, true);
  }
}

// ---------------------------------------------------------------------------
// MCP over plain HTTP
// ---------------------------------------------------------------------------
const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function handle(msg: unknown, row: LinkRow) {
  if (!isPlain(msg)) return rpcError(null, -32600, "Invalid request");
  const { id, method } = msg as { id?: unknown; method?: string };
  const params = isPlain(msg.params) ? msg.params : {};
  if (id === undefined || id === null) return null; // notifications need no reply
  switch (method) {
    case "initialize":
      return { jsonrpc: "2.0", id, result: {
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "mercy-culture-facilities", title: "Mercy Culture Facilities", version: "1.0.0" },
        instructions: "Reads and updates the Mercy Culture Facilities app's data as one team member. Used by the Facilities page published in Claude.",
      } };
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
    case "tools/call": {
      const r = await callTool(row, String(params.name ?? ""), (params.arguments ?? {}) as Record<string, unknown>);
      return r ? { jsonrpc: "2.0", id, result: r } : rpcError(id, -32602, "Unknown tool");
    }
    default:
      return rpcError(id, -32601, "Method not found");
  }
}

async function sha256hex(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "GET") return new Response("This connector answers MCP requests over POST.", { status: 405, headers: { Allow: "POST, DELETE" } });
  if (req.method === "DELETE") return new Response(null, { status: 204 });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST, DELETE" } });

  const link = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  if (!/^[0-9a-f]{64}$/.test(link)) return json(rpcError(null, -32001, "This connector address is missing its private link. Make one in the Facilities app: Settings › Use in Claude."), 401);
  const { data: row } = await admin.from("connector_links")
    .select("user_id, access_token, refresh_token, token_expires").eq("token_hash", await sha256hex(link)).maybeSingle();
  if (!row) return json(rpcError(null, -32001, "This link was turned off. Make a new one in the Facilities app: Settings › Use in Claude."), 401);

  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) return json(rpcError(null, -32600, "Request too large"), 413);
  let raw = "";
  try { raw = await req.text(); } catch { return json(rpcError(null, -32700, "Parse error"), 400); }
  if (raw.length > MAX_BODY) return json(rpcError(null, -32600, "Request too large"), 413);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return json(rpcError(null, -32700, "Parse error"), 400); }

  admin.from("connector_links").update({ last_used_at: new Date().toISOString() }).eq("user_id", row.user_id).then(() => {}, () => {});
  if (Array.isArray(body)) {
    if (body.length > 20) return json(rpcError(null, -32600, "Too many requests at once"), 400);
    const out = (await Promise.all(body.map((m) => handle(m, row as LinkRow)))).filter(Boolean);
    return out.length ? json(out) : new Response(null, { status: 202 });
  }
  const r = await handle(body, row as LinkRow);
  return r ? json(r) : new Response(null, { status: 202 });
});
