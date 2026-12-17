// Copies Planning Center Calendar (the master calendar) into the app, read only:
// every room (pco_rooms) and the room bookings from 30 days ago to 180 days ahead
// (pco_bookings), with each booking's event name and approval status.
// The Campus calendar shows these next to campus events and uses them to spot
// clashes. Nothing is ever written to Planning Center.
// Runs every hour from pg_cron, and when an admin taps "Refresh".
// Planning Center keys are Edge Function secrets: PCO_APP_ID and PCO_SECRET.
import { createClient } from 'npm:@supabase/supabase-js@2.58.0';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const API = 'https://api.planningcenteronline.com';
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

type Res = { id: string; type: string; attributes: Record<string, any>; relationships?: Record<string, { data: any }> };

function auth() {
  const id = Deno.env.get('PCO_APP_ID'), secret = Deno.env.get('PCO_SECRET');
  if (!id || !secret) throw new Error('Planning Center is not connected yet (PCO_APP_ID / PCO_SECRET secrets are missing).');
  return 'Basic ' + btoa(`${id}:${secret}`);
}

async function getAll(path: string, key: string, maxPages = 20): Promise<{ data: Res[]; included: Res[]; complete: boolean }> {
  const data: Res[] = [], included: Res[] = [];
  let url: string | null = API + path;
  let pages = 0, waits = 0;
  while (url && pages < maxPages) {
    const r = await fetch(url, { headers: { Authorization: key } });
    if (r.status === 429 && waits++ < 10) { await new Promise((ok) => setTimeout(ok, 2000)); continue; }
    if (!r.ok) throw new Error(`Planning Center said ${r.status} for ${path.split('?')[0]}`);
    const body = await r.json();
    data.push(...(Array.isArray(body.data) ? body.data : [body.data]));
    included.push(...(body.included || []));
    url = body.links?.next || null;
    pages++;
  }
  return { data, included, complete: !url };
}

// "MC Fort Worth/Event Spaces" → "Fort Worth"; names end in "| MC FW", "| MC EFW", …
function campusOf(path: string | null, name: string) {
  const s = `${path || ''} ${name}`.toLowerCase();
  if (/east fort worth|mc efw|east fw/.test(s)) return 'East Fort Worth';
  if (/waco/.test(s)) return 'Waco';
  if (/dallas|mc dfw|mc dal/.test(s)) return 'Dallas';
  if (/fort worth|mc fw/.test(s)) return 'Fort Worth';
  return null;
}
const norm = (s: string) => (s || '').toLowerCase().replace(/\|.*$/, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

async function sync() {
  const key = auth();
  const { data: cfg } = await sb.from('ce_config').select('pco_last_sync').eq('id', 1).single();
  if (cfg?.pco_last_sync && Date.now() - new Date(cfg.pco_last_sync).getTime() < 60_000) return { skipped: 'refreshed under a minute ago' };

  // Rooms.
  const rooms = (await getAll('/calendar/v2/resources?where[kind]=Room&per_page=100', key)).data;
  const { data: appRooms } = await sb.from('ce_rooms').select('id, name, campus, aliases, pco_resource_id');
  const byPco = new Map<string, number>(), byName = new Map<string, number>();
  for (const r of appRooms || []) {
    if (r.pco_resource_id) byPco.set(r.pco_resource_id, r.id);
    for (const n of [r.name, ...(r.aliases || [])]) byName.set(`${r.campus}|${norm(n)}`, r.id);
  }
  const roomRows = rooms.map((r) => {
    const campus = campusOf(r.attributes.path_name, r.attributes.name);
    return {
      id: r.id, name: r.attributes.name, path_name: r.attributes.path_name || null, campus,
      room_id: byPco.get(r.id) ?? byName.get(`${campus}|${norm(r.attributes.name)}`) ?? null,
      updated_at: new Date().toISOString(),
    };
  });
  if (roomRows.length) {
    const { error } = await sb.from('pco_rooms').upsert(roomRows);
    if (error) throw error;
  }
  const roomIds = new Set(roomRows.map((r) => r.id));

  // Room bookings in the window.
  const from = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const to = new Date(Date.now() + 180 * 864e5).toISOString().slice(0, 10);
  const { data: bookings, included, complete } = await getAll(
    `/calendar/v2/resource_bookings?where[starts_at][gte]=${from}&where[starts_at][lte]=${to}&include=event_instance,event_resource_request&order=starts_at&per_page=100`,
    key, 80);
  const inc = new Map(included.map((x) => [`${x.type}:${x.id}`, x]));
  // Event names: from the event instances in the same window (and their events).
  const insts = await getAll(
    `/calendar/v2/event_instances?where[starts_at][gte]=${from}&where[starts_at][lte]=${to}&include=event&order=starts_at&per_page=100`,
    key, 80);
  const evName = new Map(insts.included.filter((x) => x.type === 'Event').map((x) => [x.id, x.attributes.name]));
  for (const i of insts.data) inc.set(`EventInstance:${i.id}`, i);
  const nameOf = (inst: Res | null | undefined) =>
    inst ? (inst.attributes?.name || evName.get(inst.relationships?.event?.data?.id) || null) : null;
  const now = new Date().toISOString();
  const rows = bookings
    .filter((b) => roomIds.has(b.relationships?.resource?.data?.id))
    .map((b) => {
      const instId = b.relationships?.event_instance?.data?.id || null;
      const inst = instId ? inc.get(`EventInstance:${instId}`) : null;
      const reqId = b.relationships?.event_resource_request?.data?.id;
      const req = reqId ? inc.get(`EventResourceRequest:${reqId}`) : null;
      const st = req?.attributes?.approval_status;
      return {
        id: b.id, instance_id: instId, event_id: inst?.relationships?.event?.data?.id || null,
        name: nameOf(inst), resource_id: b.relationships.resource.data.id,
        starts_at: b.attributes.starts_at, ends_at: b.attributes.ends_at,
        approval: ['A', 'P', 'R'].includes(st) ? st : null, updated_at: now,
      };
    });
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from('pco_bookings').upsert(rows.slice(i, i + 500));
    if (error) throw error;
  }
  // Bookings in the window that Planning Center no longer has are gone.
  if (complete) {
    const { error } = await sb.from('pco_bookings').delete().gte('starts_at', from).lte('starts_at', to).lt('updated_at', now);
    if (error) throw error;
  }
  const counts = { rooms: roomRows.length, bookings: rows.length, complete, matched_rooms: roomRows.filter((r) => r.room_id).length };
  await sb.from('ce_config').update({ pco_last_sync: now, pco_error: null, pco_counts: counts }).eq('id', 1);
  // Approved campus events now in Planning Center get ticked off the hand-off list.
  const { data: matched, error: mErr } = await sb.rpc('ce_match_pco');
  if (mErr) console.error('match failed', mErr.message);
  return { ...counts, matched_campus_events: matched ?? 0 };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    return json(await sync());
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await sb.from('ce_config').update({ pco_error: msg.slice(0, 300) }).eq('id', 1);
    return json({ error: msg }, 500);
  }
});
