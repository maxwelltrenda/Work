// Campus Events: sends the waiting emails (Resend) and Slack posts. The database
// calls this after new rows land in ce_outbox; it claims them, so extra calls do
// nothing. Email waits until email_config is filled in; Slack waits until the
// SLACK_BOT_TOKEN secret and a channel (Campus settings) are set. Keys never
// leave this function.
import { createClient } from 'npm:@supabase/supabase-js@2.58.0';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const ok = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json' } });
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const slackEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

type Item = { id: number; kind: 'email' | 'slack'; to_email: string | null; subject: string | null; body: string };

Deno.serve(async () => {
  const { data, error } = await sb.rpc('ce_claim_outbox');
  if (error) return ok({ error: error.message });
  const items = (data?.items || []) as Item[];
  const mail = data?.email as { key: string; from: string } | null;
  const channel = data?.slack_channel as string | null;
  const slackToken = Deno.env.get('SLACK_BOT_TOKEN');
  let sent = 0, waiting = 0, failed = 0;
  for (const it of items) {
    try {
      if (it.kind === 'email') {
        if (!mail?.key || !mail.from) { await sb.rpc('ce_outbox_result', { p_id: it.id, p_error: 'email not set up yet', p_retry: true }); waiting++; continue; }
        const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#0f0f0f;max-width:520px">
          <p style="font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#6b6b6b;margin:0 0 6px">Campus events · Mercy Culture</p>
          <h1 style="font-size:20px;margin:0 0 14px">${esc(it.subject || '')}</h1>
          ${it.body.split('\n\n').map((p) => `<p style="margin:0 0 12px;white-space:pre-line">${esc(p)}</p>`).join('')}</div>`;
        const r = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${mail.key}`, 'Content-Type': 'application/json', 'Idempotency-Key': `ce-${it.id}` },
          body: JSON.stringify({ from: mail.from, to: [it.to_email], subject: it.subject, text: it.body, html }),
        });
        if (!r.ok) throw new Error(`email ${r.status}`);
      } else {
        if (!slackToken || !channel) { await sb.rpc('ce_outbox_result', { p_id: it.id, p_error: 'Slack not set up yet', p_retry: true }); waiting++; continue; }
        const r = await fetch('https://slack.com/api/chat.postMessage', {
          method: 'POST',
          headers: { Authorization: `Bearer ${slackToken}`, 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify({ channel, text: slackEsc(it.body).replace(/\*([^*\n]+)\*/g, '*$1*'), username: 'Campus Events', unfurl_links: false }),
        }).then((x) => x.json());
        if (!r.ok) throw new Error(`slack ${r.error}`);
      }
      sent++;
    } catch (e) {
      failed++;
      await sb.rpc('ce_outbox_result', { p_id: it.id, p_error: (e as Error).message, p_retry: false });
    }
  }
  return ok({ claimed: items.length, sent, waiting, failed });
});
