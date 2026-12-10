// Pulls the Sunday team's schedule from Planning Center: the upcoming plans for
// the Sunday service type, their service times, and who is serving on the Sunday
// team (position, status, which times they declined). People are matched to app
// profiles by email, or by the same full name. It never makes a profile: people make their own by scanning
// the QR code (sunday_join), using the email they have in Planning Center.
// Runs every hour from pg_cron, and when a lead taps "Sync now".
// Planning Center keys are Edge Function secrets: PCO_APP_ID and PCO_SECRET.
import { createClient } from 'npm:@supabase/supabase-js@2.58.0';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const API = 'https://api.planningcenteronline.com';
const STATUS: Record<string, string> = { C: 'confirmed', U: 'unconfirmed', D: 'declined' };
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

type Res = { id: string; type: string; attributes: Record<string, any>; relationships?: Record<string, { data: any }> };

function auth() {
  const id = Deno.env.get('PCO_APP_ID'), secret = Deno.env.get('PCO_SECRET');
  if (!id || !secret) throw new Error('Planning Center is not connected yet (PCO_APP_ID / PCO_SECRET secrets are missing).');
  return 'Basic ' + btoa(`${id}:${secret}`);
}

async function getAll(path: string, key: string): Promise<{ data: Res[]; included: Res[] }> {
  const data: Res[] = [], included: Res[] = [];
  let url: string | null = API + path;
  for (let i = 0; url && i < 20; i++) {
    const r = await fetch(url, { headers: { Authorization: key } });
    if (r.status === 429) { await new Promise((ok) => setTimeout(ok, 2000)); i--; continue; }
    if (!r.ok) throw new Error(`Planning Center said ${r.status} for ${path.split('?')[0]}`);
    const body = await r.json();
    data.push(...(Array.isArray(body.data) ? body.data : [body.data]));
    included.push(...(body.included || []));
    url = body.links?.next || null;
  }
  return { data, included };
}

const chicagoDate = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(iso));

async function sync() {
  const key = auth();
  const { data: cfg } = await sb.from('sunday_config').select('*').eq('id', 1).single();
  if (cfg?.last_sync && Date.now() - new Date(cfg.last_sync).getTime() < 60_000) return { skipped: 'synced under a minute ago' };
  const st = cfg?.service_type_id || '1299722';
  const teams = new Set(String(cfg?.team_id || '6021846').split(',').map((s) => s.trim()));

  const plans = (await getAll(`/services/v2/service_types/${st}/plans?filter=future&order=sort_date&per_page=8`, key)).data.slice(0, 8);
  const { data: members } = await sb.from('team_members').select('id, name, email, pco_person_id, sunday_role').eq('active', true);
  const byPco = new Map<string, any>(), byEmail = new Map<string, any>(), byName = new Map<string, any>();
  const norm = (n: string) => (n || '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
  for (const m of members || []) {
    if (m.pco_person_id) byPco.set(m.pco_person_id, m);
    if (m.email) byEmail.set(m.email.toLowerCase(), m);
    // Same full name: connect too (only when exactly one profile has that name).
    const k = norm(m.name);
    if (k) byName.set(k, byName.has(k) ? null : m);
  }
  const emailCache = new Map<string, string | null>();
  async function personEmail(pid: string) {
    if (emailCache.has(pid)) return emailCache.get(pid)!;
    const { data } = await getAll(`/people/v2/people/${pid}/emails`, key);
    const e = (data.find((x) => x.attributes.primary) || data[0])?.attributes.address?.trim().toLowerCase() || null;
    emailCache.set(pid, e);
    return e;
  }
  async function memberFor(pid: string, name: string, position: string) {
    const lead = /lead/i.test(position);
    let m = byPco.get(pid);
    if (!m) {
      const email = await personEmail(pid);
      m = (email && byEmail.get(email)) || byName.get(norm(name)) || null;
      if (m && m.pco_person_id && m.pco_person_id !== pid) m = null; // already tied to someone else
      if (m) {
        const role = lead || m.sunday_role === 'lead' ? 'lead' : 'member';
        await sb.from('team_members').update({ pco_person_id: pid, sunday_role: role }).eq('id', m.id);
        m.sunday_role = role;
      } else {
        return null; // No profile yet: people make their own (QR code). We never make one here.
      }
      byPco.set(pid, m);
    } else if (!m.sunday_role) {
      await sb.from('team_members').update({ sunday_role: lead ? 'lead' : 'member' }).eq('id', m.id);
      m.sunday_role = lead ? 'lead' : 'member';
    }
    return m.id as string;
  }

  let people = 0;
  for (const p of plans) {
    const times = (await getAll(`/services/v2/service_types/${st}/plans/${p.id}/plan_times?per_page=50`, key)).data
      .filter((t) => t.attributes.time_type === 'service' && t.attributes.starts_at)
      .map((t) => ({ id: t.id, starts_at: t.attributes.starts_at, ends_at: t.attributes.ends_at }))
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    const day = chicagoDate(times[0]?.starts_at || p.attributes.sort_date);
    const { error: pe } = await sb.from('sunday_plans').upsert({ id: p.id, day, times, synced_at: new Date().toISOString() });
    if (pe) throw new Error(pe.message);

    const roster = (await getAll(`/services/v2/service_types/${st}/plans/${p.id}/team_members?include=declined_plan_times&per_page=100`, key)).data
      .filter((pp) => teams.has(String(pp.relationships?.team?.data?.id)));
    const rows = [];
    for (const pp of roster) {
      const pid = String(pp.relationships?.person?.data?.id || '');
      if (!pid) continue;
      const a = pp.attributes, position = a.team_position_name || '';
      // The team is scheduled by time: each person has their own times, each with its own yes/no.
      // Anything they aren't on (or said no to) counts as a time they can't make.
      const mine = (await getAll(`/services/v2/service_types/${st}/plans/${p.id}/team_members/${pp.id}/plan_person_times?per_page=50`, key)).data
        .map((x) => ({ id: String(x.relationships?.plan_time?.data?.id || ''), status: String(x.attributes.status || '') }))
        .filter((x) => x.id);
      // Not answered yet: use the times they were scheduled for.
      const ids = (k: string) => ((pp.relationships as any)?.[k]?.data || []).map((d: any) => String(d.id));
      const assigned = [...ids('times'), ...ids('service_times')];
      const serving = new Set(mine.length ? mine.filter((x) => !/^d/i.test(x.status)).map((x) => x.id) : assigned);
      const declined = mine.length || assigned.length
        ? times.map((t) => String(t.id)).filter((id) => !serving.has(id))
        : ids('declined_plan_times');
      rows.push({
        plan_id: p.id, pco_person_id: pid, name: a.name, position,
        status: STATUS[a.status] || a.status || null,
        declined_times: declined,
        member_id: await memberFor(pid, a.name, position),
      });
    }
    if (rows.length) {
      const { error } = await sb.from('sunday_roster').upsert(rows);
      if (error) throw new Error(error.message);
    }
    // Drop people who were taken off this Sunday in Planning Center.
    const keep = rows.map((r) => r.pco_person_id);
    let del = sb.from('sunday_roster').delete().eq('plan_id', p.id);
    if (keep.length) del = del.not('pco_person_id', 'in', `(${keep.join(',')})`);
    await del;
    people += rows.length;
  }
  await sb.from('sunday_config').update({ last_sync: new Date().toISOString(), last_try: new Date().toISOString(), last_error: null }).eq('id', 1);
  return { plans: plans.length, people };
}

Deno.serve(async () => {
  try {
    return json(await sync());
  } catch (e) {
    const msg = (e as Error).message.slice(0, 300);
    await sb.from('sunday_config').update({ last_error: msg, last_try: new Date().toISOString() }).eq('id', 1);
    return json({ error: msg }, 500);
  }
});
