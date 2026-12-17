// Campus Events, public side: anyone with the link can ask for a room, then
// follow it with their private link. No login. Only the actions listed below
// are allowed, every input is checked here and again in the database, and
// callers are limited per hour. The private link is made here, returned once,
// and only its SHA-256 hash is stored. Nothing here logs the link, the caller's
// address or what they typed.
import { createClient } from 'npm:@supabase/supabase-js@2.58.0';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const ORIGINS = new Set(['https://mercy-culture-events.vercel.app', 'https://shop-inventory-one-omega.vercel.app']);
const cors = (req: Request) => {
  const o = req.headers.get('origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.has(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) ? o : 'https://mercy-culture-events.vercel.app',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
};
class Nope extends Error {}
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const isId = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 1e12;
const TOKEN_RE = /^[0-9a-f]{48}$/;
const sqlMsg = (e: { message?: string } | null) => {
  // Database checks raise plain-words messages; anything else stays generic.
  const m = e?.message || '';
  return /^[A-Z][^\n]{2,120}$/.test(m) && !/violates|syntax|relation|column|function|permission|duplicate key/i.test(m) ? m : 'Something went wrong. Try again.';
};

// Per-caller and overall limits (the caller key is a hash of the address and the day).
async function limit(key: string, action: string, perKey: number, overall: number) {
  const since = new Date(Date.now() - 3600e3).toISOString();
  const [{ count: mine }, { count: all }] = await Promise.all([
    sb.from('ce_rate').select('id', { count: 'exact', head: true }).eq('key', key).eq('action', action).gte('at', since),
    sb.from('ce_rate').select('id', { count: 'exact', head: true }).eq('action', action).gte('at', since),
  ]);
  if ((mine ?? 0) >= perKey || (all ?? 0) >= overall) throw new Nope('Too many tries. Please wait an hour and try again.');
  await sb.from('ce_rate').insert({ key, action });
}

// The events this private link opens.
async function eventsFor(token: unknown): Promise<number[]> {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) throw new Nope('That link isn’t right. Check you copied all of it.');
  const { data } = await sb.from('ce_event_tokens').select('event_id').eq('token_hash', await sha(token));
  const ids = (data || []).map((r) => Number(r.event_id));
  if (!ids.length) throw new Nope('That link isn’t right. Check you copied all of it.');
  return ids;
}

const ROOM_COLS = 'id, name, kind, capacity_text, cap_max, fee, fee_note, sort';

async function setup() {
  const [rooms, setups, depts, blockouts] = await Promise.all([
    sb.from('ce_rooms').select(`${ROOM_COLS}, guide_md`).eq('active', true).eq('requestable', true).eq('campus', 'Fort Worth').order('sort').order('name'),
    sb.from('ce_setups').select('id, room_id, name, fee').order('name'),
    sb.from('ce_departments').select('id, name').eq('campus', 'Fort Worth').order('name'),
    sb.from('ce_blockouts').select('starts_on, ends_on, reason').gte('ends_on', new Date().toISOString().slice(0, 10)).order('starts_on'),
  ]);
  for (const r of [rooms, setups, depts, blockouts]) if (r.error) throw r.error;
  return {
    rooms: rooms.data!.map(({ guide_md, ...r }) => ({ ...r, has_guide: !!guide_md })),
    setups: setups.data, departments: depts.data, blockouts: blockouts.data,
  };
}

async function room(body: Record<string, unknown>) {
  if (!isId(body.id)) throw new Nope('Pick a room');
  const { data, error } = await sb.from('ce_rooms').select(`${ROOM_COLS}, guide_md, checklists, furniture, supplies_location, verified_on`)
    .eq('id', body.id).eq('active', true).eq('requestable', true).maybeSingle();
  if (error) throw error;
  if (!data) throw new Nope('That room isn’t here');
  const { data: setups } = await sb.from('ce_setups').select('id, name, fee').eq('room_id', body.id).order('name');
  return { room: data, setups: setups || [] };
}

// Dates the form would book, same rule as the database.
function dates(day: string, repeat: string, count: number) {
  const out: string[] = [];
  const n = repeat === 'none' ? 1 : count;
  for (let i = 0; i < n; i++) {
    const d = new Date(`${day}T12:00:00Z`);
    if (repeat === 'weekly') d.setUTCDate(d.getUTCDate() + 7 * i);
    if (repeat === 'biweekly') d.setUTCDate(d.getUTCDate() + 14 * i);
    if (repeat === 'monthly') { const want = d.getUTCDate(); d.setUTCMonth(d.getUTCMonth() + i); if (d.getUTCDate() !== want) d.setUTCDate(0); }
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
// Central time wall clock → UTC ISO (handles daylight saving).
function ct(day: string, hm: string) {
  const guess = new Date(`${day}T${hm}:00Z`);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(guess);
  const g = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asCt = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'));
  return new Date(guess.getTime() + (guess.getTime() - asCt)).toISOString();
}

async function conflicts(body: Record<string, unknown>) {
  const rooms = Array.isArray(body.rooms) ? body.rooms.filter(isId).slice(0, 6) as number[] : [];
  const day = String(body.day || ''), start = String(body.start || ''), end = String(body.end || '');
  const repeat = ['none', 'weekly', 'biweekly', 'monthly'].includes(String(body.repeat)) ? String(body.repeat) : 'none';
  const count = Math.min(26, Math.max(1, Number(body.count) || 1));
  if (!rooms.length || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end) || end <= start) return { dates: [] };
  const out = [];
  for (const d of dates(day, repeat, count)) {
    const { data, error } = await sb.rpc('ce_conflicts_core', { p_rooms: rooms, p_start: ct(d, start), p_end: ct(d, end), p_skip: null, p_skip_id: null });
    if (error) throw error;
    // The public sees what is booked (name, time, room, status), never who booked it.
    out.push({ day: d, items: (data || []).map((c: Record<string, unknown>) => ({ type: c.type, status: c.type === 'campus' ? c.status : null, starts_at: c.starts_at, ends_at: c.ends_at,
      title: String(c.title || 'Already booked').slice(0, 140), rooms: Array.isArray(c.rooms) ? c.rooms.slice(0, 6) : [] })) });
  }
  return { dates: out };
}

async function submit(body: Record<string, unknown>, caller: string) {
  if (body.website) throw new Nope('Something went wrong. Try again.');   // hidden field only robots fill in
  const f = body.form;
  if (!f || typeof f !== 'object' || Array.isArray(f)) throw new Nope('Fill in the form');
  if (JSON.stringify(f).length > 12000) throw new Nope('That’s too much text');
  await limit(caller, 'submit', 5, 60);
  const token = hex(crypto.getRandomValues(new Uint8Array(24)).buffer);
  const { data, error } = await sb.rpc('ce_submit', { p: f, p_member: null, p_token_hash: await sha(token) });
  if (error) throw new Nope(sqlMsg(error));
  return { token, ids: data.ids };
}

async function mine(body: Record<string, unknown>, caller: string) {
  await limit(caller, 'open', 120, 3000);
  const ids = await eventsFor(body.token);
  const [ev, rv, msg, log, rs, contact] = await Promise.all([
    sb.from('ce_events').select('id, title, status, starts_at, ends_at, day, room_ids, room_names, department_name, attendance, open_to_public, support, setup_time, notes, details, fee, decision_note, decided_at, series_id')
      .in('id', ids).order('day'),
    sb.from('ce_reviews').select('event_id, team, answer, steward').in('event_id', ids),
    sb.from('ce_messages').select('id, event_id, from_team, author_name, body, kind, created_at').in('event_id', ids).order('created_at'),
    sb.from('ce_log').select('event_id, at, who, what').in('event_id', ids).order('at'),
    sb.from('ce_resets').select('event_id, ticks, photos, note, by_name, at, status, review_note').in('event_id', ids),
    sb.from('ce_event_contacts').select('contact_name').eq('event_id', ids[0]).maybeSingle(),
  ]);
  for (const r of [ev, rv, msg, log, rs]) if (r.error) throw r.error;
  const roomIds = [...new Set(ev.data!.flatMap((e) => e.room_ids as number[]))];
  const { data: rooms } = await sb.from('ce_rooms').select('id, name, checklists, guide_md').in('id', roomIds);
  // Team members' names stay inside: the requester sees "Facilities" etc.
  const messages = msg.data!.map((m) => ({ ...m, author_name: m.from_team ? 'Facilities team' : m.author_name }));
  return {
    name: contact.data?.contact_name || '', events: ev.data, reviews: rv.data, messages, log: log.data!.map((l) => ({ ...l, who: undefined })),
    resets: rs.data!.map((r) => ({ ...r, photos: (r.photos as string[]).length })),
    rooms: (rooms || []).map((r) => ({ id: r.id, name: r.name, checklists: r.checklists, has_guide: !!r.guide_md })),
  };
}

async function own(body: Record<string, unknown>) {
  const ids = await eventsFor(body.token);
  if (!isId(body.event_id) || !ids.includes(body.event_id as number)) throw new Nope('That request isn’t on this link');
  const { data } = await sb.from('ce_event_contacts').select('contact_name').eq('event_id', body.event_id).maybeSingle();
  return { id: body.event_id as number, name: data?.contact_name || 'Requester' };
}

async function post(body: Record<string, unknown>, caller: string) {
  const { id, name } = await own(body);
  await limit(caller, 'post', 30, 600);
  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (text.length < 1 || text.length > 2000) throw new Nope('Write a message (up to 2,000 letters)');
  const kind = body.kind === 'change' ? 'change' : 'message';
  const { error } = await sb.rpc('ce_post_core', { p_event: id, p_from_team: false, p_member: null, p_name: name, p_body: text, p_kind: kind });
  if (error) throw new Nope(sqlMsg(error));
  return { ok: true };
}

async function cancel(body: Record<string, unknown>, caller: string) {
  const { id, name } = await own(body);
  await limit(caller, 'post', 30, 600);
  const { data, error } = await sb.rpc('ce_cancel_core', { p_event: id, p_who: name, p_whole_series: body.series === true });
  if (error) throw new Nope(sqlMsg(error));
  return { cancelled: data };
}

async function reset(body: Record<string, unknown>, caller: string) {
  const { id, name } = await own(body);
  await limit(caller, 'reset', 10, 300);
  const photos = Array.isArray(body.photos) ? body.photos : [];
  if (photos.length > 4) throw new Nope('Up to 4 photos');
  const ticks = Array.isArray(body.ticks) ? body.ticks.filter((t) => typeof t === 'string' && t.length <= 300).slice(0, 200) : [];
  const note = typeof body.note === 'string' ? body.note.slice(0, 1000) : '';
  const paths: string[] = [];
  for (const p of photos) {
    if (typeof p !== 'string' || !p.startsWith('data:image/jpeg;base64,') || p.length > 2_200_000) throw new Nope('Photos must be JPEGs under 1.5 MB');
    const bytes = Uint8Array.from(atob(p.slice(23)), (c) => c.charCodeAt(0));
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Nope('Photos must be JPEGs');
    const path = `${id}/${crypto.randomUUID()}.jpg`;
    const { error } = await sb.storage.from('ce-photos').upload(path, bytes, { contentType: 'image/jpeg' });
    if (error) throw error;
    paths.push(path);
  }
  const { error } = await sb.rpc('ce_reset_core', { p_event: id, p_who: name, p_ticks: ticks, p_photos: paths, p_note: note });
  if (error) { if (paths.length) await sb.storage.from('ce-photos').remove(paths); throw new Nope(sqlMsg(error)); }
  return { ok: true };
}

const ACTIONS: Record<string, (b: Record<string, unknown>, caller: string) => Promise<unknown>> = {
  setup: () => setup(), room: (b) => room(b), conflicts: (b) => conflicts(b), submit, mine, post, cancel, reset,
};

Deno.serve(async (req) => {
  const h = cors(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...h, 'Content-Type': 'application/json' } });
  if (req.method !== 'POST') return out({ error: 'POST only' }, 405);
  let body: Record<string, unknown>;
  try {
    const text = await req.text();
    if (text.length > 9_000_000) return out({ error: 'That’s too big' }, 413);
    body = JSON.parse(text);
  } catch { return out({ error: 'Bad request' }, 400); }
  const fn = ACTIONS[String(body?.action)];
  if (!fn) return out({ error: 'Unknown action' }, 400);
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'none';
  const caller = await sha(`${ip}|${new Date().toISOString().slice(0, 10)}|ce`);
  try {
    return out(await fn(body, caller));
  } catch (e) {
    if (e instanceof Nope) return out({ error: e.message }, 400);
    console.error('ce-public', String(body.action), (e as Error).message);   // never the body: it can hold the link
    return out({ error: 'Something went wrong. Try again.' }, 500);
  }
});
