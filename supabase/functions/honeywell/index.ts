// Thermostats: talks to Honeywell Home (Resideo) for the Facilities app.
//
// Setup (once): make an app at developer.honeywellhome.com with the callback
//   https://<project>.supabase.co/functions/v1/honeywell/callback
// and save its Consumer Key and Secret as Edge Function secrets HONEYWELL_KEY and HONEYWELL_SECRET.
// Then an admin taps "Connect Honeywell" in the app and signs in with the Honeywell Home account
// that owns the thermostats. The sign-in Honeywell gives back is kept only in thermostat_auth
// (service role only); it never reaches the browser and is never logged.
//
// Actions (POST, signed in): status, connect (admin), refresh (staff), set / schedule / set_all
// (admin, facilities admin, maintenance), disconnect (admin). Every input is checked here.
import { createClient } from 'npm:@supabase/supabase-js@2.58.0';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const sb = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const API = 'https://api.honeywell.com';
const APP = 'https://shop-inventory-one-omega.vercel.app/';
const CALLBACK = `${URL_}/functions/v1/honeywell/callback`;
const ORIGINS = new Set(['https://shop-inventory-one-omega.vercel.app', 'https://mercy-culture-events.vercel.app']);

const cors = (req: Request) => {
  const o = req.headers.get('origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.has(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) ? o : APP.slice(0, -1),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
};
class Nope extends Error {}

function keys() {
  const key = Deno.env.get('HONEYWELL_KEY'), secret = Deno.env.get('HONEYWELL_SECRET');
  if (!key || !secret) throw new Nope('Honeywell isn’t set up yet: the HONEYWELL_KEY and HONEYWELL_SECRET secrets are missing.');
  return { key, secret, basic: 'Basic ' + btoa(`${key}:${secret}`) };
}

// ---- Honeywell sign-in ----
async function tokenCall(form: Record<string, string>) {
  const { basic } = keys();
  const r = await fetch(`${API}/oauth2/token`, {
    method: 'POST',
    headers: { Authorization: basic, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(form),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.access_token) throw new Nope(`Honeywell sign-in failed (${r.status}). An admin may need to connect it again.`);
  return body as { access_token: string; refresh_token?: string; expires_in?: string | number };
}
async function saveTokens(t: { access_token: string; refresh_token?: string; expires_in?: string | number }, extra: Record<string, unknown> = {}) {
  const secs = Number(t.expires_in) || 1700;
  const row: Record<string, unknown> = { id: 1, access_token: t.access_token, expires_at: new Date(Date.now() + (secs - 60) * 1000).toISOString(), ...extra };
  if (t.refresh_token) row.refresh_token = t.refresh_token;
  await sb.from('thermostat_auth').upsert(row);
}
async function accessToken() {
  const { data } = await sb.from('thermostat_auth').select('access_token, refresh_token, expires_at').eq('id', 1).maybeSingle();
  if (!data?.refresh_token) throw new Nope('Honeywell isn’t connected yet. An admin can connect it on this page.');
  if (data.access_token && data.expires_at && new Date(data.expires_at).getTime() > Date.now()) return data.access_token as string;
  const t = await tokenCall({ grant_type: 'refresh_token', refresh_token: data.refresh_token });
  await saveTokens(t);
  return t.access_token;
}
async function hw(path: string, init: RequestInit = {}) {
  const { key } = keys();
  const sep = path.includes('?') ? '&' : '?';
  const r = await fetch(`${API}${path}${sep}apikey=${encodeURIComponent(key)}`, {
    ...init,
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json', Accept: 'application/json', ...(init.headers || {}) },
  });
  if (r.status === 429) throw new Nope('Honeywell is busy. Try again in a minute.');
  if (!r.ok) throw new Nope(`Honeywell said no (${r.status}).`);
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

// ---- Reading ----
// deno-lint-ignore no-explicit-any
type Dev = Record<string, any>;
async function pull() {
  const locations = (await hw('/v2/locations')) as Dev[];
  const rows: Dev[] = [];
  for (const loc of locations || []) {
    for (const d of loc.devices || []) {
      if (d.deviceClass && d.deviceClass !== 'Thermostat') continue;
      const cv = d.changeableValues || {};
      rows.push({
        device_id: String(d.deviceID), location_id: String(loc.locationID), location_name: loc.name || null,
        name: d.userDefinedDeviceName || d.name || 'Thermostat', indoor: d.indoorTemperature ?? null, units: d.units || null,
        mode: cv.mode || null, heat_sp: cv.heatSetpoint ?? null, cool_sp: cv.coolSetpoint ?? null,
        hold: cv.thermostatSetpointStatus || null, alive: d.isAlive !== false,
        min_heat: d.minHeatSetpoint ?? null, max_heat: d.maxHeatSetpoint ?? null, min_cool: d.minCoolSetpoint ?? null, max_cool: d.maxCoolSetpoint ?? null,
        modes: Array.isArray(d.allowedModes) ? d.allowedModes.map(String) : null, updated_at: new Date().toISOString(),
      });
    }
  }
  if (rows.length) await sb.from('thermostats').upsert(rows);
  const ids = rows.map((r) => r.device_id);
  if (ids.length) await sb.from('thermostats').delete().not('device_id', 'in', `(${ids.map((i) => `"${i}"`).join(',')})`);
  return rows;
}
async function list(force: boolean) {
  const { data } = await sb.from('thermostats').select('*').order('name');
  const fresh = data?.length && data.every((r) => Date.now() - new Date(r.updated_at).getTime() < 45_000);
  if (fresh && !force) return data;
  await pull();
  return (await sb.from('thermostats').select('*').order('name')).data;
}

// ---- Changing ----
const clamp = (v: number, lo: unknown, hi: unknown) => Math.min(Number(hi ?? 99), Math.max(Number(lo ?? 40), v));
async function change(dev: Dev, opts: { setpoint?: number; mode?: string; schedule?: boolean }) {
  const now = (await hw(`/v2/devices/thermostats/${encodeURIComponent(dev.device_id)}?locationId=${encodeURIComponent(dev.location_id)}`)) as Dev;
  const cv = { ...(now?.changeableValues || {}) };
  const body: Dev = { mode: cv.mode, heatSetpoint: cv.heatSetpoint, coolSetpoint: cv.coolSetpoint };
  if ('autoChangeoverActive' in cv) body.autoChangeoverActive = cv.autoChangeoverActive;
  if (opts.mode) {
    const allowed: string[] = (now?.allowedModes || dev.modes || []).map(String);
    if (allowed.length && !allowed.includes(opts.mode)) throw new Nope(`${dev.name} can’t be set to ${opts.mode}.`);
    body.mode = opts.mode;
  }
  if (opts.schedule) body.thermostatSetpointStatus = 'NoHold';
  else {
    body.thermostatSetpointStatus = 'PermanentHold';
    if (opts.setpoint !== undefined) {
      const v = opts.setpoint;
      if (body.mode === 'Heat') body.heatSetpoint = clamp(v, now?.minHeatSetpoint, now?.maxHeatSetpoint);
      else if (body.mode === 'Cool') body.coolSetpoint = clamp(v, now?.minCoolSetpoint, now?.maxCoolSetpoint);
      else if (body.mode === 'Auto') { body.coolSetpoint = clamp(v, now?.minCoolSetpoint, now?.maxCoolSetpoint); body.heatSetpoint = clamp(Math.min(Number(cv.heatSetpoint ?? v - 3), v - 3), now?.minHeatSetpoint, now?.maxHeatSetpoint); }
      else throw new Nope(`${dev.name} is off. Pick Cool or Heat first.`);
    }
  }
  await hw(`/v2/devices/thermostats/${encodeURIComponent(dev.device_id)}?locationId=${encodeURIComponent(dev.location_id)}`, { method: 'POST', body: JSON.stringify(body) });
  return body;
}

// ---- Who is asking ----
async function caller(req: Request) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) throw new Nope('Sign in first.');
  const u = createClient(URL_, ANON, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const [see, ctl, adm, me] = await Promise.all([u.rpc('can_see_boards'), u.rpc('can_control_thermostats'), u.rpc('is_team_admin'), u.rpc('current_member_id')]);
  if (see.error || !see.data) throw new Nope('You don’t have access to thermostats.');
  let name = 'Someone';
  if (me.data) { const { data } = await sb.from('team_members').select('name').eq('id', me.data).maybeSingle(); name = data?.name || name; }
  return { canControl: !!ctl.data, isAdmin: !!adm.data, memberId: (me.data as string) || null, name };
}
const log = (who: { memberId: string | null; name: string }, dev: Dev | null, text: string) =>
  sb.from('thermostat_log').insert({ device_id: dev?.device_id ?? null, name: dev?.name ?? null, member_id: who.memberId, who: who.name, change: text.slice(0, 300) });
const num = (v: unknown) => { const n = Number(v); if (!Number.isFinite(n) || n < 40 || n > 95) throw new Nope('Pick a temperature between 40 and 95.'); return Math.round(n); };
const MODES = new Set(['Heat', 'Cool', 'Auto', 'Off']);

Deno.serve(async (req) => {
  const h = cors(req);
  const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...h, 'Content-Type': 'application/json' } });
  const url = new URL(req.url);

  // Honeywell sends the admin back here after they sign in.
  if (req.method === 'GET' && url.pathname.endsWith('/callback')) {
    const back = (q: string) => Response.redirect(`${APP}#/thermostats/${q}`, 302);
    try {
      const code = url.searchParams.get('code') || '', state = url.searchParams.get('state') || '';
      const { data } = await sb.from('thermostat_auth').select('oauth_state, state_at, connected_by').eq('id', 1).maybeSingle();
      if (!code || !state || !data?.oauth_state || state !== data.oauth_state || Date.now() - new Date(data.state_at).getTime() > 15 * 60_000) return back('expired');
      const t = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: CALLBACK });
      await saveTokens(t, { oauth_state: null, state_at: null, connected_at: new Date().toISOString() });
      await sb.from('thermostat_log').insert({ who: data.connected_by || 'An admin', change: 'Connected Honeywell' });
      try { await pull(); } catch { /* shows on the page */ }
      return back('connected');
    } catch {
      return back('failed');
    }
  }
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return out({ error: 'POST only' }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Nope('Bad request.');
    const who = await caller(req);
    const action = String(body.action || '');
    const configured = !!(Deno.env.get('HONEYWELL_KEY') && Deno.env.get('HONEYWELL_SECRET'));

    if (action === 'status') {
      const { data } = await sb.from('thermostat_auth').select('refresh_token, connected_by, connected_at').eq('id', 1).maybeSingle();
      return out({ configured, connected: !!data?.refresh_token, connected_by: data?.connected_by || null, connected_at: data?.connected_at || null, can_control: who.canControl, is_admin: who.isAdmin });
    }
    if (action === 'connect') {
      if (!who.isAdmin) throw new Nope('Only an admin can connect Honeywell.');
      const { key } = keys();
      const state = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
      await sb.from('thermostat_auth').upsert({ id: 1, oauth_state: state, state_at: new Date().toISOString(), connected_by: who.name });
      const q = new URLSearchParams({ response_type: 'code', client_id: key, redirect_uri: CALLBACK, state });
      return out({ url: `${API}/oauth2/authorize?${q}` });
    }
    if (action === 'disconnect') {
      if (!who.isAdmin) throw new Nope('Only an admin can disconnect Honeywell.');
      await sb.from('thermostat_auth').delete().eq('id', 1);
      await sb.from('thermostats').delete().neq('device_id', '');
      await log(who, null, 'Disconnected Honeywell');
      return out({ ok: true });
    }
    if (action === 'refresh') return out({ thermostats: await list(!!body.force && who.canControl) });

    if (!who.canControl) throw new Nope('Only admins and maintenance can change thermostats.');
    if (action === 'set' || action === 'schedule') {
      const id = String(body.device_id || '');
      if (!/^[\w.:-]{1,80}$/.test(id)) throw new Nope('Bad thermostat.');
      const { data: dev } = await sb.from('thermostats').select('*').eq('device_id', id).maybeSingle();
      if (!dev) throw new Nope('That thermostat isn’t on the list. Tap Refresh.');
      if (action === 'schedule') { await change(dev, { schedule: true }); await log(who, dev, 'Back to its schedule'); }
      else {
        const mode = body.mode === undefined ? undefined : String(body.mode);
        if (mode && !MODES.has(mode)) throw new Nope('Bad mode.');
        const sp = body.setpoint === undefined ? undefined : num(body.setpoint);
        if (sp === undefined && !mode) throw new Nope('Nothing to change.');
        await change(dev, { setpoint: sp, mode });
        await log(who, dev, [mode ? `Mode ${mode}` : '', sp !== undefined ? `Set to ${sp}°` : ''].filter(Boolean).join(', '));
      }
      return out({ thermostats: await list(true) });
    }
    if (action === 'set_all') {
      const sp = num(body.setpoint);
      const mode = body.mode ? String(body.mode) : undefined;
      if (mode && (!MODES.has(mode) || mode === 'Off')) throw new Nope('Bad mode.');
      const { data: devs } = await sb.from('thermostats').select('*').order('name');
      const failed: string[] = [];
      for (const dev of devs || []) {
        if (!dev.alive) { failed.push(`${dev.name} (offline)`); continue; }
        try { await change(dev, { setpoint: sp, mode }); } catch (e) { failed.push(`${dev.name}${e instanceof Nope ? ` (${e.message})` : ''}`); }
      }
      await log(who, null, `Set all to ${sp}°${mode ? ` ${mode}` : ''}${failed.length ? ` (not changed: ${failed.length})` : ''}`);
      return out({ thermostats: await list(true), failed });
    }
    throw new Nope('Unknown action.');
  } catch (e) {
    return out({ error: e instanceof Nope ? e.message : 'Something went wrong talking to Honeywell. Try again.' }, e instanceof Nope ? 400 : 500);
  }
});
