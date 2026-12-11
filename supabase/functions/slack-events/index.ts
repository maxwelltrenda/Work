// Slack → Sunday Team: Slack sends channel messages here (Events API). Each one is checked
// with Slack's signature (SLACK_SIGNING_SECRET), then added to this Sunday's team chat.
// Only plain messages from people in the chosen channel are taken; bots (including our own
// posts from the app) are ignored, so nothing loops.
import { createClient } from 'npm:@supabase/supabase-js@2.58.0';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
const enc = new TextEncoder();

async function signed(req: Request, raw: string, secret: string) {
  const ts = req.headers.get('x-slack-request-timestamp') || '';
  const sig = req.headers.get('x-slack-signature') || '';
  if (!/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`v0:${ts}:${raw}`)));
  const want = 'v0=' + [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (want.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

const names = new Map<string, string>();
async function nameOf(user: string, token: string) {
  if (names.has(user)) return names.get(user)!;
  const r = await fetch(`https://slack.com/api/users.info?user=${encodeURIComponent(user)}`, { headers: { Authorization: `Bearer ${token}` } })
    .then((x) => x.json()).catch(() => ({}));
  const n = r?.user?.profile?.real_name || r?.user?.profile?.display_name || r?.user?.name || 'Someone';
  names.set(user, n);
  return n;
}

// Slack's text → plain words: <@U1> → @Name, <url|label> → label (url), &amp; → &.
async function plain(text: string, token: string) {
  let out = text;
  for (const [all, u] of [...text.matchAll(/<@([A-Z0-9]+)>/g)]) out = out.replace(all, '@' + (await nameOf(u, token)));
  return out
    .replace(/<#[A-Z0-9]+\|([^>]+)>/g, '#$1')
    .replace(/<(https?:[^|>]+)\|([^>]+)>/g, '$2 ($1)')
    .replace(/<(https?:[^>]+)>/g, '$1')
    .replace(/<!(here|channel|everyone)>/g, '@$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true });
  const raw = await req.text();
  let body: any = {};
  try { body = JSON.parse(raw); } catch { return json({ error: 'bad body' }, 400); }
  const secret = Deno.env.get('SLACK_SIGNING_SECRET');
  // Before the secret is saved, only Slack's one-time address check is answered.
  if (!secret) return body.type === 'url_verification' && typeof body.challenge === 'string' ? json({ challenge: body.challenge }) : json({ error: 'not set up' }, 503);
  if (!(await signed(req, raw, secret))) return json({ error: 'bad signature' }, 401);
  if (body.type === 'url_verification') return json({ challenge: String(body.challenge || '') });
  const token = Deno.env.get('SLACK_BOT_TOKEN');
  const e = body.event || {};
  if (body.type !== 'event_callback' || e.type !== 'message' || e.subtype || e.bot_id || !e.user || !e.text || !token) return json({ ok: true });
  const { data: cfg } = await sb.from('sunday_config').select('slack_channel').eq('id', 1).maybeSingle();
  if (!cfg?.slack_channel || e.channel !== cfg.slack_channel) return json({ ok: true });
  const { error } = await sb.rpc('sunday_from_slack', { p_ts: String(e.ts), p_name: await nameOf(e.user, token), p_body: await plain(String(e.text), token) });
  if (error) console.error('save failed', error.message);
  return json({ ok: true });
});
