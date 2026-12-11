// Sunday Team → Slack: posts one app message to the Slack channel, under the person's name.
// Called by the database after each new app message ({ id }). Safe to call again: a message
// that came from Slack, or was already posted, is skipped. The bot token is an Edge Function
// secret (SLACK_BOT_TOKEN) and never leaves this function.
import { createClient } from 'npm:@supabase/supabase-js@2.58.0';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const ok = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json' } });
const slackEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

Deno.serve(async (req) => {
  const token = Deno.env.get('SLACK_BOT_TOKEN');
  if (!token) return ok({ skipped: 'Slack not set up' });
  let id = 0;
  try { id = Number((await req.json()).id); } catch { /* bad body */ }
  if (!Number.isInteger(id) || id <= 0) return ok({ skipped: 'no id' });
  const [{ data: m }, { data: cfg }] = await Promise.all([
    sb.from('sunday_messages').select('id, kind, body, author_name, source, slack_ts').eq('id', id).maybeSingle(),
    sb.from('sunday_config').select('slack_channel').eq('id', 1).maybeSingle(),
  ]);
  if (!m || m.source !== 'app' || m.slack_ts || !cfg?.slack_channel) return ok({ skipped: 'nothing to post' });
  const text = (m.kind === 'announcement' ? '📣 *Announcement:* ' : '') + slackEsc(m.body);
  const r = await fetch('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ channel: cfg.slack_channel, text, username: `${m.author_name || 'Sunday Team'} (app)`, unfurl_links: false }),
  }).then((x) => x.json()).catch((e) => ({ ok: false, error: String(e) }));
  if (!r.ok) { console.error('slack post failed', r.error); return ok({ error: r.error }); }
  await sb.from('sunday_messages').update({ slack_ts: r.ts }).eq('id', id);
  return ok({ posted: true });
});
