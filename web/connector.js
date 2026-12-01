// Inside Claude the page can't reach the database directly, so it goes through
// the person's own "Mercy Culture Facilities" connector (supabase/functions/facilities-mcp).
// This file gives the rest of the app the same `sb` it uses on the website:
// sb.from(table)...chain, sb.rpc(name, args), sb.auth.getSession(). Each query
// is sent as one tool call; the connector runs it as that person, with the same
// rules as the website.

export const SERVER = 'Mercy Culture Facilities';
export const TOOLS = ['whoami', 'db', 'rpc'];

// Running inside a Claude artifact?
export const inClaude = typeof window !== 'undefined' && typeof window.claude?.use === 'function';

let mcpP = null;
const mcp = () => (mcpP ||= window.claude.use('mcp'));

// Plain words for what went wrong with the connector, by error code.
export function linkErrText(e) {
  const code = e?.code || '';
  return ({
    server_not_connected: 'Claude isn’t connected to Facilities yet. In the Facilities website open Settings › Use in Claude, make your link, then add it in Claude under Settings › Connectors › Add custom connector, named “Mercy Culture Facilities”.',
    not_in_manifest: 'This page isn’t allowed to use the Facilities connector. Reopen the page and allow it.',
    needs_reauth: 'Your Facilities link was turned off or replaced. Make a new one in the Facilities website (Settings › Use in Claude) and update the connector in Claude.',
    approval_required: 'Allow this page to use Facilities when Claude asks.',
    consent_required: 'Allow this page to use Facilities when Claude asks.',
    selection_required: 'Pick which Facilities connector to use when Claude asks.',
    server_unavailable: 'The Facilities connector didn’t answer. Try again in a minute.',
  })[code] || e?.message || 'Something went wrong talking to Facilities.';
}

async function call(tool, input) {
  const m = await mcp();
  if (!m) throw Object.assign(new Error('Connectors aren’t available here.'), { code: 'unavailable' });
  const r = await m.callTool(SERVER, tool, input, { cache: false });
  const p = r?.payload ?? r?.structuredContent ?? r;
  return p && typeof p === 'object' && 'result' in p && Object.keys(p).length === 1 ? p.result : p;
}

// Turn a thrown connector error into the { data, error } shape the app expects.
async function safe(tool, input) {
  try {
    const p = await call(tool, input);
    return { data: p?.data ?? null, error: p?.error ?? null, count: p?.count ?? null };
  } catch (e) {
    // A tool that ran and said no comes back with its message inside.
    const inner = e?.payload?.error || e?.result?.structuredContent?.error;
    return { data: null, error: { message: inner?.message || linkErrText(e), code: e?.code || null }, count: null };
  }
}

// A stand-in for supabase-js's query builder: records the steps, sends them when awaited.
class Query {
  constructor(table) { this.table = table; this.steps = []; }
  push(m, args) {
    // Drop trailing undefined arguments so the JSON stays clean.
    const a = [...args]; while (a.length && a[a.length - 1] === undefined) a.pop();
    this.steps.push([m, ...a]);
    return this;
  }
  then(ok, bad) { return safe('db', { table: this.table, steps: this.steps }).then(ok, bad); }
  catch(bad) { return this.then(undefined, bad); }
  finally(f) { return this.then((v) => { f(); return v; }, (e) => { f(); throw e; }); }
}
for (const m of ['select', 'insert', 'update', 'upsert', 'delete', 'eq', 'neq', 'is', 'in', 'gt', 'gte', 'lt', 'lte',
  'not', 'ilike', 'or', 'contains', 'order', 'limit', 'range', 'single', 'maybeSingle']) {
  Query.prototype[m] = function (...a) { return this.push(m, a); };
}

export function connectorClient() {
  let session = null;
  return {
    from: (t) => new Query(t),
    rpc: (name, args) => safe('rpc', { name, args: args || {} }),
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel() {},
    // Photos are stored as private files the page can't load inside Claude: website only.
    storage: { from: () => ({
      createSignedUrls: async () => ({ data: [], error: null }),
      upload: async () => ({ error: { message: 'Add photos on the Facilities website.' } }),
      remove: async () => ({ error: null }),
    }) },
    auth: {
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
      async getSession() {
        if (!session) {
          const p = await call('whoami', {});
          if (!p?.user?.email) throw new Error('This Facilities link has no account.');
          session = { user: { id: p.user.id, email: p.user.email }, access_token: 'connector' };
        }
        return { data: { session }, error: null };
      },
      signOut: async () => ({ error: null }),
      signInWithPassword: async () => ({ error: { message: 'Sign in happens through your connector in Claude.' } }),
      signUp: async () => ({ data: null, error: { message: 'Sign up on the Facilities website.' } }),
      updateUser: async () => ({ error: { message: 'Change your password on the Facilities website.' } }),
      resetPasswordForEmail: async () => ({ error: { message: 'Reset your password on the Facilities website.' } }),
    },
  };
}
