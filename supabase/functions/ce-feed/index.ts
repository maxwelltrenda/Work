// Campus Events: a personal calendar feed (Google, Apple, Outlook). The feed key
// works like a password; only its hash is stored, and it stops working when the
// person turns it off, makes a new one, or loses Campus access. Nothing here logs
// the key. Shows campus events (not declined or cancelled) and master events,
// from 60 days back to a year ahead.
import { createClient } from 'npm:@supabase/supabase-js@2.58.0';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const STAFF = ['admin', 'fac_admin', 'member', 'maintenance', 'custodian', 'oversight'];
const SITE = 'https://mercy-culture-events.vercel.app';

const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = (line: string) => { const out = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = ` ${s.slice(74)}`; } out.push(s); return out.join('\r\n'); };
const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const dayStamp = (d: string) => d.replace(/-/g, '');
const nextDay = (d: string) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };
const LABEL: Record<string, string> = { waiting: 'Waiting for approval', approved: 'Approved', approved_changes: 'Approved with changes', master: 'Master event' };

Deno.serve(async (req) => {
  const key = new URL(req.url).searchParams.get('k') || '';
  const nope = () => new Response('Not found', { status: 404 });
  if (!/^[0-9a-f]{48}$/.test(key)) return nope();
  const hash = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
  const { data: feed } = await sb.from('ce_feeds').select('member_id').eq('token_hash', hash).maybeSingle();
  if (!feed) return nope();
  const { data: m } = await sb.from('team_members').select('active, role, events_role').eq('id', feed.member_id).maybeSingle();
  if (!m?.active || !(STAFF.includes(m.role) || m.events_role)) return nope();

  const from = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const to = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);
  const [{ data: events }, { data: rooms }] = await Promise.all([
    sb.from('ce_events').select('id, kind, title, status, starts_at, ends_at, all_day, day, end_day, room_ids, department_name, updated_at')
      .in('status', ['waiting', 'approved', 'approved_changes', 'master']).gte('day', from).lte('day', to).order('day').limit(5000),
    sb.from('ce_rooms').select('id, name'),
  ]);
  const roomName = new Map((rooms || []).map((r) => [r.id, r.name]));
  const now = stamp(new Date().toISOString());
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mercy Culture//Campus Events//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:MC Campus Events', 'X-WR-TIMEZONE:America/Chicago', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  for (const e of events || []) {
    const where = (e.room_ids as number[]).map((id) => roomName.get(id)).filter(Boolean).join(', ');
    lines.push('BEGIN:VEVENT', `UID:ce-${e.id}@mercyculture`, `DTSTAMP:${now}`);
    if (e.starts_at && !e.all_day) {
      lines.push(`DTSTART:${stamp(e.starts_at)}`, `DTEND:${stamp(e.ends_at || new Date(new Date(e.starts_at).getTime() + 2 * 36e5).toISOString())}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${dayStamp(e.day)}`, `DTEND;VALUE=DATE:${dayStamp(nextDay(e.end_day || e.day))}`);
    }
    lines.push(fold(`SUMMARY:${icsText(`${e.title}${e.status === 'waiting' ? ' (waiting)' : ''}`)}`));
    if (where) lines.push(fold(`LOCATION:${icsText(where)}`));
    lines.push(fold(`DESCRIPTION:${icsText([LABEL[e.status] || e.status, e.department_name].filter(Boolean).join(' · '))}`));
    lines.push(`URL:${SITE}/#/ceevent/${e.id}`, `STATUS:${e.status === 'waiting' ? 'TENTATIVE' : 'CONFIRMED'}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return new Response(lines.join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=900', 'Content-Disposition': 'inline; filename="campus-events.ics"' },
  });
});
