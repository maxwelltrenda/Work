import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.58.0/+esm';
import { SUPABASE_URL, SUPABASE_KEY, SITE_URLS, VAPID_PUBLIC_KEY } from './config.js?v=__V__';
import './select.js?v=__V__';
import './datepick.js?v=__V__';
import { openCamera } from './camera.js?v=__V__';
import { inClaude, connectorClient, linkErrText } from './connector.js?v=__V__';
import { boardPages } from './boards.js?v=__V__';
import { schedulePages } from './pm.js?v=__V__';
import { pulledKit } from './pulled.js?v=__V__';
import { teamPages } from './team.js?v=__V__';
import { contractorPages } from './contractors.js?v=__V__';
import { gameplanPages } from './gameplan.js?v=__V__';
import { overviewPages } from './overview.js?v=__V__';
import { mountAssistant } from './assistant.js?v=__V__';
import { paintSpotPages } from './paintspots.js?v=__V__';
import { myDayPages } from './myday.js?v=__V__';
import { sundayPages } from './sunday.js?v=__V__';
import { leaderPages } from './leaders.js?v=__V__';
import { teamDayPages } from './teamdays.js?v=__V__';
import { thermostatPages } from './thermostats.js?v=__V__';
import { reportKit } from './report.js?v=__V__';
import { campusPages, CAMPUS_PAGES, CAMPUS_ADMIN_PAGES, isCampusPublic } from './campus.js?v=__V__';
import { loadNotes, notesList, noteButton, bindNotes } from './notes.js?v=__V__';

// Demo mode (?demo): the Facilities app with sample data, no login, nothing
// saved. It never connects to the real database (demo.js).
const DEMO = /[?&]demo\b/.test(location.search);
// A password-reset link: read it before the client signs in from the link and
// clears the address, so we show "Choose a new password" instead of the app.
let RECOVERY = /type=recovery/.test(location.hash) || /[?&]reset=1\b/.test(location.search);
// An email link that was already used or has expired comes back with an error.
const LINK_ERROR = /error_code=otp_expired|error=access_denied/.test(location.hash + location.search);
// Inside Claude (an artifact) the page goes through the person's connector instead.
const IN_CLAUDE = inClaude && !DEMO;
if (IN_CLAUDE) document.documentElement.classList.add('in-claude');
const sb = DEMO ? (await import('./demo.js?v=__V__')).demoClient() : IN_CLAUDE ? connectorClient() : createClient(SUPABASE_URL, SUPABASE_KEY);
if (DEMO) {
  document.documentElement.classList.add('is-demo');
  const bar = document.createElement('div');
  bar.className = 'demo-bar';
  bar.innerHTML = '<b>Demo</b><span>Practice data. Nothing is saved.</span><button type="button" id="demo-guide">Guide</button>';
  document.body.appendChild(bar);
}
// A short guide to the tabs, shown the first time the demo opens.
const DEMO_GUIDE = [
  ['myday', 'My day', 'Each person\'s home: what they\'re clocked in on, what\'s for today, this week and later, plus things to do when they\'re free.'],
  ['overview', 'Overview', 'Every department on one screen, and where each person is right now. Refreshes on its own.'],
  ['checklist', 'Custodial', 'The cleaning list for each day. Start a timer, check it off, add one-time or repeating tasks.'],
  ['schedule', 'Maintenance', 'Recurring and scheduled jobs, sorted by when they\'re due. Set days, get-ready steps and where we buy parts.'],
  ['checklist', 'Quick tasks', '"+ Quick task" pauses what you were on and times the unplanned work.'],
  ['schedule/history', 'Past weeks', 'What got done each week, quick tasks, and each person\'s time.'],
  ['requests', 'Requests', 'All work requests. Move each one from New to Done.'],
  ['kiosk', 'Check In / Out', 'Scan a tool to take it or bring it back. Scan stock to take it off the shelf.'],
  ['items', 'Stock', 'What is on the shelves, paint by color, and what is running low.'],
  ['toollist', 'Tools', 'Every tool, where it is, and who has it.'],
  ['team', 'Team', 'Who works when and who is off.'],
  ['notifications', 'Alerts', 'The bell at the top. Shows when someone puts you on work or @mentions you in an update.'],
  ['checklist', 'Quick update', 'The button in the corner. Type “Chapel done” or “Start windows” and the list updates.'],
  ['gameplan', 'Weekend plan', 'The weekend weather and our plan for each day.'],
  ['contractors', 'Contractors', 'Companies we hire or buy from, and who to call.'],
];
function openDemoGuide() {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal sheet demo-guide" role="dialog" aria-modal="true" aria-labelledby="dg-title">
    <h3 id="dg-title">Welcome to the Facilities demo</h3>
    <p class="muted">This is the Facilities app with practice data. Tap around and try things. Nothing here changes the real site.</p>
    <div class="dg-list">${DEMO_GUIDE.map(([h, t, d]) => `<a class="dg-row" href="#/${h}"><b>${esc(t)}</b><span>${esc(d)}</span><i aria-hidden="true">›</i></a>`).join('')}</div>
    <div class="modal-actions"><button type="button" class="btn primary" data-close>Start exploring</button></div></div>`;
  const close = () => { back.remove(); try { localStorage.setItem('mc-demo-guide', '1'); } catch { /* private mode */ } };
  back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-close], .dg-row')) close(); });
  document.body.appendChild(back);
}
if (DEMO) {
  document.getElementById('demo-guide').addEventListener('click', openDemoGuide);
  let seen = false;
  try { seen = !!localStorage.getItem('mc-demo-guide'); } catch { /* private mode */ }
  if (!seen) setTimeout(openDemoGuide, 900);
}
const app = document.getElementById('app');

// Special barcodes you can print from the Labels page and scan to switch modes.
const CMD = { IN: 'CMD-IN', OUT: 'CMD-OUT', COUNT: 'CMD-COUNT', DONE: 'CMD-DONE' };

const LABEL_SIZES = {
  // Continuous rolls: the page width is the tape width and the label is only
  // as long as the page, so these give the shortest labels.
  'brother-62c': { name: 'Brother 62mm continuous roll (DK-2205 / DK-2251) — 2.4" × 1.25"', w: 2.44, h: 1.25 },
  'brother-29c': { name: 'Brother 29mm continuous roll (DK-2210) — 2.6" × 1.1"', w: 2.6, h: 1.1 },
  'brother-dk1201': { name: 'Brother DK-1201 — 1.1" × 3.5" (address)', w: 3.5, h: 1.1 },
  'brother-dk1209': { name: 'Brother DK-1209 — 1.1" × 2.4" (small address)', w: 2.4, h: 1.1 },
  'brother-dk1208': { name: 'Brother DK-1208 — 1.4" × 3.5" (large address)', w: 3.5, h: 1.4 },
  'brother-dk1202': { name: 'Brother DK-1202 — 2.4" × 3.9" (shipping)', w: 3.9, h: 2.4 },
  'dymo-30334': { name: 'Dymo 30334 — 2¼" × 1¼"', w: 2.25, h: 1.25 },
  'dymo-30252': { name: 'Dymo 30252 — 3½" × 1⅛" (address)', w: 3.5, h: 1.125 },
  'dymo-30336': { name: 'Dymo 30336 — 2⅛" × 1"', w: 2.125, h: 1 },
  'zebra-2x1': { name: 'Zebra / Rollo — 2" × 1"', w: 2, h: 1 },
  'zebra-3x2': { name: 'Zebra / Rollo — 3" × 2"', w: 3, h: 2 },
  'zebra-4x6': { name: 'Shipping — 4" × 6"', w: 4, h: 6 },
};

// Logo mark: three stacked crates.
// Mercy Culture branding: the cross-over-MC mark for Facilities and Events,
// the Mercy Culture Media lockup for the Media site.
const MARK = (window.__SITE || 'facilities') === 'media'
  ? '<span class="mcm-lockup" aria-label="Mercy Culture Media"><small>MERCY CULTURE</small><b aria-hidden="true">Med<span class="mcm-i"></span>a</b></span>'
  : '<img class="mc-mark" src="/brand/mc-mark.png" alt="Mercy Culture">';

const state = {
  session: null,
  me: null,
  stockMode: 'out',
  stockLog: [],
  kiosk: { person: null, event: null, dest: null, mode: 'out', qty: 1, log: [], idle: null, pendingTool: null },
  notifs: { list: [], loaded: false },
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Admin powers on the Facilities site: full admins and Facilities admins.
const isAdmin = () => ['admin', 'fac_admin'].includes(state.me?.role);
// Full admin: all three sites.
const isOrgAdmin = () => state.me?.role === 'admin';
// Admins edit everything; the Maintenance manager can also add and edit paint colors.
const canEditItem = (category) => isOrgAdmin() || (category !== 'events' && isAdmin()) || (category === 'paint' && state.me?.role === 'maintenance')
  || (category === 'events' && SITE === 'events' && canEditTool('events'));
const LOADER = '<div class="loader" role="status" aria-label="Loading"><span></span><span></span><span></span></div>';
const pageHead = (eyebrow, title, sub = '') =>
  `<header class="page-head"><div class="eyebrow">${eyebrow}</div><h1>${title}</h1>${sub ? `<p class="lede">${sub}</p>` : ''}</header>`;
const isKiosk = () => state.me?.role === 'kiosk';

// What each role can open. Only admin and the kiosk can change anything; the
// database enforces the same rules (see 0008_view_roles.sql).
const ALL_PAGES = [
  ['overview', 'Overview'], ['requests', 'Maintenance Requests'], ['checklist', 'Custodial Checklist'], ['teamdays', 'Team days'], ['thermostats', 'Thermostats'], ['schedule', 'Maintenance Checklist'],
  ['kiosk', 'Check In / Out'], ['out', 'Who Has What'], ['events', 'Events'],
  ['items/facilities', 'Facilities Stock'], ['items/maintenance', 'Maintenance Stock'], ['items/paint', 'Paint'], ['items/events', 'Event Stock'], ['toollist', 'Tools'],
  ['stock', 'Scan Stock'], ['history', 'History'], ['labels', 'Labels'], ['people', 'People'], ['locations', 'Locations'], ['categories', 'Categories'], ['contractors', 'Contractors'], ['gameplan', 'Weekend plan'],
];
const ROLES = {
  admin: { label: 'Admin', act: true, home: 'overview', stock: ['facilities', 'maintenance', 'paint', 'events'], tools: true,
    scanStock: ['facilities', 'maintenance', 'paint', 'events'], scanTools: true,
    pages: [...ALL_PAGES.map(([k]) => k), 'item', 'tool', 'event', 'request', ...CAMPUS_PAGES, ...CAMPUS_ADMIN_PAGES] },
  kiosk: { label: 'Kiosk (shared iPad)', act: true, home: 'kiosk', stock: ['facilities', 'maintenance', 'paint', 'events'], tools: true,
    scanStock: ['facilities', 'maintenance', 'paint', 'events'], scanTools: true,
    pages: ['kiosk', 'out', 'events', 'event'] },
  // Team roles scan their own area from their own login (phone camera or scanner).
  member: { label: 'Facilities & Maintenance', act: false, home: 'myday', stock: ['facilities', 'maintenance', 'paint'], tools: true,
    scanStock: ['facilities', 'maintenance', 'paint'], scanTools: true,
    pages: ['kiosk', 'requests', 'request', 'checklist', 'teamdays', 'thermostats', 'schedule', 'items/facilities', 'items/maintenance', 'items/paint', 'toollist', 'out', 'history', 'item', 'tool', ...CAMPUS_PAGES] },
  maintenance: { label: 'Maintenance manager', act: false, home: 'myday', stock: ['maintenance', 'paint'], tools: true,
    scanStock: ['maintenance', 'paint'], scanTools: true,
    pages: ['kiosk', 'requests', 'request', 'checklist', 'teamdays', 'thermostats', 'schedule', 'contractors', 'items/maintenance', 'items/paint', 'toollist', 'out', 'history', 'item', 'tool', ...CAMPUS_PAGES] },
  custodian: { label: 'Custodian manager', act: false, home: 'myday', stock: ['facilities'], tools: false,
    scanStock: ['facilities'], scanTools: false,
    pages: ['kiosk', 'checklist', 'teamdays', 'thermostats', 'requests', 'request', 'items/facilities', 'history', 'item', ...CAMPUS_PAGES] },
  oversight: { label: 'Oversight', act: false, home: 'out', stock: ['facilities', 'maintenance', 'paint', 'events'], tools: true,
    scanStock: [], scanTools: false,
    pages: ['out', 'requests', 'request', 'checklist', 'teamdays', 'thermostats', 'events', 'items/facilities', 'items/maintenance', 'items/paint', 'items/events', 'toollist', 'history', 'locations', 'item', 'tool', 'event', ...CAMPUS_PAGES] },
};
// Facilities admin: everything on the Facilities site, nothing on Events or Media.
ROLES.fac_admin = { ...ROLES.admin, label: 'Facilities admin', stock: ['facilities', 'maintenance', 'paint'],
  scanStock: ['facilities', 'maintenance', 'paint'],
  pages: ROLES.admin.pages.filter((p) => !['events', 'event', 'items/events'].includes(p)) };
ROLES.none = { label: 'No Facilities access', act: false, home: 'kiosk', stock: [], tools: false, scanStock: [], scanTools: false, pages: [] };
const ROLE_ORDER = ['member', 'maintenance', 'custodian', 'oversight', 'fac_admin', 'admin', 'kiosk', 'none'];

// ---------------------------------------------------------------------------
// Sites: one app served at three web addresses (Facilities, Events, Media).
// ---------------------------------------------------------------------------

const SITES = {
  facilities: { name: 'Facilities' },
  events: { name: 'Events' },
  media: { name: 'Media Gear' },
  sunday: { name: 'Sunday Team' },
  leaders: { name: 'Leadership' },
};
// This page's address without the hash, keeping ?site= (the Sunday app lives at /sunday).
const homePath = () => location.pathname + (new URLSearchParams(location.search).get('site') ? `?site=${SITE}` : '');
const SITE = (() => {
  const forced = new URLSearchParams(location.search).get('site');
  if (SITES[forced]) return forced;
  const host = location.hostname;
  if (/^\/leadership/.test(location.pathname)) return 'leaders';
  return /^\/sunday/.test(location.pathname) || /sunday/i.test(host) ? 'sunday' : /media/i.test(host) ? 'media' : /event/i.test(host) ? 'events' : 'facilities';
})();
// Media gear and Events decor live with the tools, marked site = 'media' / 'events'.
const TOOL_SITE = SITE === 'media' || SITE === 'events' ? SITE : 'facilities';
const toolSiteOf = (t) => t.site || 'facilities';
const TW = {
  media: { list: 'Gear', eyebrow: 'Media', one: 'gear', many: 'pieces of gear', add: 'Add gear', edit: 'Edit gear', history: 'Gear sign-outs', cat: 'media' },
  events: { list: 'Decor', eyebrow: 'Events', one: 'decor', many: 'decor items', add: 'Add decor', edit: 'Edit decor', history: 'Decor sign-outs', cat: 'decor' },
  facilities: { list: 'Tools', eyebrow: 'Equipment', one: 'tool', many: 'tools', add: 'Add a tool', edit: 'Edit tool', history: 'Tool sign-outs', cat: 'tool' },
}[TOOL_SITE];
// Archived: taken off the list (or the old "retired" status). History is kept.
const isArchived = (t) => !t.active || t.status === 'retired';
// Events doesn't track what decor is worth.
const SHOW_VALUE = TOOL_SITE !== 'events';
const TW_HEAD = TW.list === 'Tools' ? 'Tool' : TW.list;
const mediaRole = () => (isOrgAdmin() ? 'lead' : state.me?.media_role || null);
const MEDIA_ROLES = { member: 'Media team', lead: 'Media admin' };
const EVENTS_ROLES = { member: 'Events team', admin: 'Events admin' };
const eventsRole = () => (isOrgAdmin() ? 'admin' : state.me?.events_role || null);
// Full access on this site: org admins, plus each team's own admins (Media admin / Events admin).
const isSundayStaff = () => isAdmin() || state.me?.sunday_role === 'lead';
const isSiteAdmin = () => isOrgAdmin() || (SITE === 'sunday' && isSundayStaff()) || (SITE === 'facilities' && isAdmin()) || (SITE === 'media' && mediaRole() === 'lead') || (SITE === 'events' && state.me?.events_role === 'admin');
const canManageEvents = () => isOrgAdmin() || isKiosk() || !!state.me?.events_role;
const canEditTool = (site = TOOL_SITE) => isOrgAdmin() || (site === 'facilities' && isAdmin()) || (site === 'media' && mediaRole() === 'lead') || (site === 'events' && eventsRole() === 'admin');
const canScanTools = () => siteRole().scanTools;
// What this person can do on this site, in the same shape as a Facilities role.
function siteRole() {
  if (SITE === 'media') return { act: mediaRole() === 'lead', stock: [], scanStock: [], tools: true, scanTools: !!mediaRole() };
  if (SITE === 'events') {
    const er = eventsRole();
    const scan = !!er || isKiosk();
    return { act: er === 'admin' || isKiosk(), stock: ['events'], scanStock: scan ? ['events'] : [], tools: true, scanTools: scan };
  }
  // Event stock is run from the Events site now.
  const r = myRole();
  return { ...r, stock: r.stock.filter((k) => k !== 'events'), scanStock: r.scanStock.filter((k) => k !== 'events') };
}
const canUseSite = (site) => ({
  facilities: () => state.me?.role !== 'none',
  events: () => canManageEvents() || state.me?.role === 'oversight',
  media: () => !!mediaRole() || state.me?.role === 'oversight',
  leaders: () => state.leader === true,
  sunday: () => isAdmin() || state.me?.sunday_role === 'lead' || (!!state.me?.sunday_role && !!state.me?.pco_person_id) || ['fac_admin', 'member', 'maintenance', 'custodian'].includes(state.me?.role),
}[site]());

// The pages each site offers this person. Facilities keeps the role-based list.
function sitePages() {
  if (!canUseSite(SITE)) return [];
  if (SITE === 'leaders') return ['lhome', 'ltopic'];
  if (SITE === 'sunday') return ['sunday', 'sunchat', 'sundm', 'sunguides', 'sunfeedback', ...(isSundayStaff() ? ['sunschedule', 'suntasks', 'sunhistory'] : [])];
  if (SITE === 'events') {
    const scan = siteRole().scanTools;
    return [...(scan ? ['kiosk'] : []), 'events', 'event', 'toollist', 'tool', 'items/events', 'item', 'out', 'history', ...CAMPUS_PAGES, ...(isAdmin() ? CAMPUS_ADMIN_PAGES : []),
      ...(isSiteAdmin() ? ['labels', 'categories', 'people', 'notifications'] : [])];
  }
  if (SITE === 'media') {
    const mr = mediaRole();
    return [...(mr ? ['kiosk'] : []), 'toollist', 'tool', 'reservations', 'out', 'history',
      ...(mr === 'lead' ? ['labels', 'categories', 'people', 'notifications'] : [])];
  }
  return [...myRole().pages.filter((p) => p !== 'events' && p !== 'items/events' && !(IN_CLAUDE && p === 'thermostats')), ...(canSeeNotifs() ? ['notifications'] : []), ...(isKiosk() ? [] : ['myday', 'team']), ...(isKiosk() || IN_CLAUDE || DEMO ? [] : ['settings'])];
}
const siteHome = () => (SITE === 'leaders' ? 'lhome' : SITE === 'sunday' ? 'sunday' : SITE === 'events' ? (siteRole().scanTools ? 'kiosk' : 'events') : SITE === 'media' ? (mediaRole() ? 'kiosk' : 'toollist') : myRole().home);

// A few big tabs; everything else lives under one "Admin" / "More" menu.
// Small icons for the menu (shown on phones, where the menu is one swipeable row).
const NAV_ICON_PATHS = {
  overview: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
  kiosk: '<path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2"/><path d="M8 8v8M11 8v8M14 8v8M17 8v8"/>',
  requests: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.5h6v2H9zM9 11h6M9 15h4"/>',
  checklist: '<path d="M4 6.5 5.5 8 8 5.5M4 12.5 5.5 14 8 11.5M4 18.5 5.5 20 8 17.5"/><path d="M11 7h9M11 13h9M11 19h9"/>',
  schedule: '<path d="M14.7 6.3a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3l7.7-7.7a4 4 0 0 0-5-5l2.6 2.6-.6 2.4-2.4.6z"/>',
  items: '<path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/>',
  toollist: '<path d="M14 4.5 19.5 10M17 7l-9.5 9.5M5 14l5 5M3.5 20.5l3-3"/><path d="m12.5 3 8.5 8.5-2 2L10.5 5z"/>',
  team: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.7-3.2 3.1-5 6-5s5.3 1.8 6 5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.2c2.3.2 3.9 1.8 4.5 4.8"/>',
  events: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  reservations: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M9 15l2 2 4-4"/>',
  out: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  more: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
};
Object.assign(NAV_ICON_PATHS, {
  campus: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><circle cx="12" cy="15" r="1.6"/>',
  cerooms: '<path d="M4 20V6l8-3 8 3v14"/><path d="M9 20v-6h6v6M4 20h16"/>',
  sunday: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  sunchat: '<path d="M4 5h16v11H9l-5 4z"/>',
  sundm: '<path d="M4 6l8 6 8-6"/><rect x="3.5" y="5" width="17" height="14" rx="2"/>',
  sunschedule: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  thermostats: '<path d="M10 14V5a2 2 0 1 1 4 0v9a4 4 0 1 1-4 0z"/><path d="M12 10v7"/>',
  teamdays: '<path d="M4 5h16v15H4z"/><path d="M8 3v4M16 3v4M4 10h16M8 14l2 2 4-4"/>',
  lhome: '<path d="M4 5a2 2 0 0 1 2-2h5v18H6a2 2 0 0 1-2-2zM13 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5z"/><path d="M7 8h2M15 8h2"/>',
  suntasks: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>',
  sunguides: '<path d="M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h10"/>',
  sunfeedback: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  sunhistory: '<path d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M4 4v4h4"/><path d="M12 8v4l3 2"/>',
});
const navIcon = (k) => `<svg class="nav-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NAV_ICON_PATHS[k] || NAV_ICON_PATHS.items}</svg>`;

const NAV = {
  facilities: {
    main: [['overview', 'Overview'], ['kiosk', 'Check In / Out'], ['requests', 'Requests'], ['checklist', 'Custodial'], ['schedule', 'Maintenance'], ['items', 'Stock'], ['toollist', 'Tools'], ['team', 'Team']],
    more: [['out', 'Who Has What'], ['history', 'History'], ['stock', 'Scan Stock'], ['labels', 'Labels'],
      ['people', 'People'], ['locations', 'Locations'], ['contractors', 'Contractors'], ['gameplan', 'Weekend plan'], ['categories', 'Categories']],
  },
  events: {
    main: [['kiosk', 'Check In / Out'], ['events', 'Events'], ['campus', 'Calendar'], ['cerequest', 'Ask for a room'], ['toollist', 'Decor'], ['items', 'Stock']],
    more: [['cemine', 'My requests'], ['cemeeting', 'Meeting'], ['cequeue', 'Team queues'], ['cepco', 'Planning Center'], ['ceguides', 'Guides'], ['cerooms', 'Rooms'], ['cesettings', 'Campus settings'], ['out', 'Who Has What'], ['history', 'History'], ['labels', 'Labels'], ['categories', 'Categories'], ['people', 'People']],
  },
  leaders: { main: [['lhome', 'Library']], more: [] },
  // Leads' extra pages sit under one "Leads" menu so the phone tab bar stays short.
  sunday: { main: [['sunday', 'Sunday'], ['sunchat', 'Chat'], ['sundm', 'Messages'], ['sunguides', 'Guides'], ['sunfeedback', 'Feedback']], more: [['sunschedule', 'Schedule'], ['suntasks', 'Plan the day'], ['sunhistory', 'Past Sundays']] },
  media: {
    main: [['kiosk', 'Check In / Out'], ['toollist', 'Gear'], ['reservations', 'Reservations']],
    more: [['out', 'Who Has What'], ['history', 'History'], ['labels', 'Labels'], ['categories', 'Categories'], ['people', 'People']],
  },
};
// Facilities: a few tabs, each with its pages in a row of sub-tabs underneath.
const NAV_GROUPS = [
  { key: 'home', label: 'Home', icon: 'overview', pages: [['myday', 'My day'], ['overview', 'Overview'], ['gameplan', 'Weekend plan']] },
  { key: 'work', label: 'Work', icon: 'checklist', pages: [['checklist', 'Custodial'], ['schedule', 'Maintenance'], ['teamdays', 'Team days'], ['thermostats', 'Thermostats'], ['requests', 'Requests'], ['contractors', 'Contractors']] },
  { key: 'inventory', label: 'Inventory', icon: 'items', pages: [['kiosk', 'Check In / Out'], ['items', 'Stock'], ['toollist', 'Tools'], ['out', 'Who Has What'], ['history', 'History'], ['stock', 'Scan Stock']] },
  { key: 'campus', label: 'Campus Events', icon: 'campus', pages: [['campus', 'Calendar'], ['cerequest', 'Ask for a room'], ['cemine', 'My requests'], ['cemeeting', 'Meeting'], ['cequeue', 'Queues'], ['cepco', 'Planning Center'], ['ceguides', 'Guides'], ['cerooms', 'Rooms'], ['cesettings', 'Settings']] },
  { key: 'team', label: 'Team', icon: 'team', pages: [['team', 'Schedule'], ['people', 'People']] },
  { key: 'setup', label: 'Setup', icon: 'more', pages: [['labels', 'Labels'], ['locations', 'Locations'], ['categories', 'Categories']] },
];
// Pages opened from inside another page belong to that page's tab.
const NAV_PARENT = { request: 'requests', item: 'items', tool: 'toollist', notifications: 'overview', ceevent: 'campus', ceroom: 'cerooms', ceguide: 'ceguides' };
const lastInGroup = (g) => { try { return sessionStorage.getItem(`nav-${g}`); } catch { return null; } };
const rememberInGroup = (g, hash) => { try { sessionStorage.setItem(`nav-${g}`, hash); } catch { /* private mode */ } };

const myRole = () => ROLES[state.me?.role] || ROLES.member;
const canAct = () => siteRole().act;
const pageKey = (name, arg) => (name === 'items' ? `items/${stockKind(arg)}` : name);

function fmtDate(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function since(ts) {
  const mins = Math.round((Date.now() - new Date(ts)) / 60000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs}h`;
  return `${Math.round(hrs / 24)}d`;
}

let toastTimer;
function toast(msg, isErr = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast show${isErr ? ' err' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast'), 3500);
}

// In-app dialogs (instead of the browser's own prompt/confirm boxes).
// askText resolves to the trimmed text, or null if cancelled; askConfirm to true/false.
function dialog({ title, message = '', input = null, ok = 'OK', danger = false }) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `
      <form class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <h3 id="modal-title">${esc(title)}</h3>
        ${message ? `<p class="muted">${esc(message)}</p>` : ''}
        ${input ? `<input class="modal-input" type="text" autocomplete="off" placeholder="${esc(input.placeholder || '')}" value="${esc(input.value || '')}">` : ''}
        <div class="modal-actions">
          <button type="button" class="btn" data-cancel>Cancel</button>
          <button class="btn ${danger ? 'bad-solid' : 'primary'}">${esc(ok)}</button>
        </div>
      </form>`;
    const prev = document.activeElement;
    const field = back.querySelector('.modal-input');
    const done = (value) => {
      document.removeEventListener('keydown', onKey, true);
      back.remove();
      prev?.focus?.();
      resolve(value);
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(input ? null : false); } };
    back.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!input) return done(true);
      const v = field.value.trim();
      if (!v && input.required !== false) { field.focus(); return; }
      done(v);
    });
    back.querySelector('[data-cancel]').addEventListener('click', () => done(input ? null : false));
    back.addEventListener('mousedown', (e) => { if (e.target === back) done(input ? null : false); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(back);
    (field || back.querySelector('button.primary, button.bad-solid')).focus();
    field?.select();
  });
}
const askText = (title, opts = {}) => dialog({ title, input: { value: opts.value, placeholder: opts.placeholder, required: opts.required }, ok: opts.ok || 'Save', message: opts.message });
const askConfirm = (title, opts = {}) => dialog({ title, message: opts.message, ok: opts.ok || 'OK', danger: opts.danger });

function errMsg(e) {
  return e?.message || e?.error_description || String(e);
}

async function rpc(name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

async function q(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}

function downloadCsv(filename, rows) {
  if (!rows.length) return toast('Nothing to export');
  const cols = Object.keys(rows[0]);
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const text = [cols.map(cell).join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function beep(ok) {
  try {
    const ctx = (beep.ctx ||= new AudioContext());
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 880 : 220;
    g.gain.value = 0.08;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.08 : 0.3));
  } catch { /* sound is optional */ }
}

// Scanners act like keyboards: they type the code and press Enter.
function bindScanner(input, onScan) {
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = input.value.trim();
    input.value = '';
    if (code) onScan(code);
  });
  const refocus = (e) => {
    if (!document.body.contains(input)) return document.removeEventListener('click', refocus);
    if (document.querySelector('.modal-back')) return;
    if (!e.target.closest('input, select, textarea, button, a')) input.focus();
  };
  document.addEventListener('click', refocus);

  // A scan typed while something else has focus (a button, a dropdown, the
  // page itself, or the quantity box) still goes to the scan box: the first
  // character moves focus there, and the rest of the scan plus Enter follow.
  const capture = (e) => {
    if (!document.body.contains(input)) return document.removeEventListener('keydown', capture, true);
    if (e.target === input || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    if (document.querySelector('.dd-menu, .modal-back')) return; // typing in an open dropdown or dialog
    const t = e.target;
    const isText = t.matches?.('textarea, input:not([type]), input[type=text], input[type=search], input[type=email], input[type=password]');
    const isNumber = t.matches?.('input[type=number], input[type=date]');
    if (isText) return; // someone is typing a note or a name
    if (isNumber && /[0-9.\-]/.test(e.key)) return; // typing a quantity
    e.preventDefault();
    input.focus();
    input.value += e.key;
  };
  document.addEventListener('keydown', capture, true);
  input.focus();
}

const loadMembers = () => q(sb.from('team_members').select('*').order('name'));
const loadItems = () => q(sb.from('items').select('*').order('name'));
const loadTools = () => q(sb.from('tools').select('*').order('name'));
// Only this site's tools (Facilities tools or Media gear).
const loadSiteTools = async () => (await loadTools()).filter((t) => toolSiteOf(t) === TOOL_SITE);

// ---------------------------------------------------------------------------
// Auth & boot
// ---------------------------------------------------------------------------

document.getElementById('brand').innerHTML = `<a href="#/" class="brand-link"><span class="brand-mark">${MARK}</span>
  <span class="brand-name">${SITE === 'media' ? '' : '<small>MERCY CULTURE</small>'}${esc(SITE === 'media' ? 'Gear' : SITES[SITE].name)}</span></a>`;
document.title = SITES[SITE].name;
document.documentElement.dataset.site = SITE;

sb.auth.onAuthStateChange((event, session) => {
  // Supabase runs this callback while holding its auth lock, so calling back
  // into sb.auth here (as boot() does) would deadlock. Defer to the next tick.
  setTimeout(() => {
    if (event === 'PASSWORD_RECOVERY') { RECOVERY = true; return renderSetPassword(); }
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
      const changed = (session?.user?.id || null) !== (state.session?.user?.id || null);
      state.session = session;
      if (changed) boot();
    }
  }, 0);
});

async function signOut(expired = false) {
  if (expired !== true && isKiosk() && !(await askConfirm('Sign the kiosk out?', { message: 'Someone will need its password to sign back in.', ok: 'Sign out', danger: true }))) return;
  const btn = document.getElementById('signout');
  if (btn) { btn.disabled = true; btn.textContent = 'Signing out…'; }
  try {
    // 'local' clears this device even if the server can't be reached.
    await sb.auth.signOut({ scope: 'local' });
  } catch { /* fall through: we still reset the screen below */ }
  // If the server already ended this session (e.g. signed out elsewhere), the
  // library keeps the dead token saved. Remove it so a reload stays signed out.
  try {
    Object.keys(localStorage).filter((k) => /^sb-.*-auth-token/.test(k)).forEach((k) => localStorage.removeItem(k));
  } catch { /* storage unavailable */ }
  clearTimeout(state.kiosk.idle);
  state.kiosk = { person: null, event: null, dest: null, mode: 'out', qty: 1, log: [], idle: null, pendingTool: null };
  state.stockLog = [];
  state.session = null;
  state.me = null;
  stopNotifs();
  document.getElementById('ask-btn')?.remove();
  document.querySelector('.ask-panel')?.remove();
  try { sessionStorage.removeItem('mc-ask-chat'); } catch { /* private mode */ }
  history.replaceState(null, '', homePath());
  renderTopbar();
  renderLogin('signin', expired === true ? 'Your session ended. Please sign in again.' : '');
}

// Keep the splash up briefly so it reads as intentional rather than a flicker.
const bootStarted = Date.now();
function hideSplash() {
  const el = document.getElementById('splash');
  if (!el || el.classList.contains('gone')) return;
  setTimeout(() => {
    el.classList.add('gone');
    setTimeout(() => el.remove(), 500);
  }, Math.max(0, 700 - (Date.now() - bootStarted)));
}

async function boot() {
  try {
    await bootInner();
  } finally {
    hideSplash();
  }
}

// "Last online" on the People page: tell the database this person has the app open.
let lastTouch = 0;
function touchSeen() {
  if (DEMO || IN_CLAUDE || !state.me || isKiosk() || Date.now() - lastTouch < 120000) return;
  lastTouch = Date.now();
  rpc('touch_seen').catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') touchSeen(); });

async function bootInner() {
  if (IN_CLAUDE) {
    try { await sb.auth.getSession(); } catch (e) { return renderClaudeSetup(e); }
  }
  const { data } = await sb.auth.getSession();
  state.session = data.session;
  state.me = null;
  renderTopbar();
  // The public room request pages need no login (a signed-in person's #/request opens their own form).
  const campusPublic = !IN_CLAUDE && (SITE === 'events' || SITE === 'facilities') && isCampusPublic(location.hash);
  if (campusPublic && (!state.session || location.hash.startsWith('#/r/'))) return CAMPUS.renderPublic(location.hash);
  if (!state.session) return renderLogin(SITE === 'sunday' && new URLSearchParams(location.search).has('join') ? 'signup' : 'signin');
  if (RECOVERY) return renderSetPassword();

  try {
    const email = state.session.user.email.toLowerCase();
    const rows = await q(sb.from('team_members').select('*').eq('email', email).eq('active', true));
    state.me = rows[0] || null;
    // Leadership app: the database says who's in (only leaders get true).
    if (state.me && SITE === 'leaders') state.leader = (await rpc('is_leader').catch(() => false)) === true;
    if (!state.me) {
      return (await rpc('needs_first_admin')) ? renderClaimAdmin() : renderNotOnList();
    }
  } catch (e) {
    app.innerHTML = `<div class="card"><b>Couldn't load your account.</b><p class="muted">${esc(errMsg(e))}</p></div>`;
    return;
  }
  renderTopbar();
  startNotifs();
  touchSeen();
  if (SITE === 'sunday') startDmBadge();
  // Quick update box (plain-words commands, no AI): Facilities team, not the kiosk.
  if (SITE === 'facilities' && ['admin', 'fac_admin', 'member', 'maintenance', 'custodian'].includes(state.me.role)) {
    mountAssistant({ sb, esc, me: () => state.me, onChange: () => state.me && route() });
  }
  await route();
}

function renderTopbar() {
  const nav = document.getElementById('nav');
  const who = document.getElementById('who');
  if (!state.me) {
    nav.innerHTML = '';
    const sub = document.getElementById('subnav'); if (sub) { sub.innerHTML = ''; sub.hidden = true; }
    who.innerHTML = state.session ? `<button id="signout">Sign out</button>` : '';
  } else {
    const pages = sitePages();
    const firstStock = pages.find((p) => p.startsWith('items/'));
    const [h0, h1] = location.hash.slice(2).split('/');
    const cur = h0 ? pageKey(h0, h1) : siteHome();
    const link = ([k, t]) => {
      if (k === 'items') return firstStock ? `<a href="#/${firstStock}" class="${cur.startsWith('items/') ? 'active' : ''}">${navIcon('items')}<span>${t}</span></a>` : '';
      return pages.includes(k) ? `<a href="#/${k}" class="${cur === k ? 'active' : ''}">${navIcon(k)}<span>${t}</span></a>` : '';
    };
    if (SITE === 'facilities') { renderGroupNav(nav, pages, cur, firstStock); } else {
    const more = NAV[SITE].more.map(link).filter(Boolean);
    const others = Object.keys(SITES).filter((k) => k !== SITE && SITE_URLS?.[k] && canUseSite(k))
      .map((k) => `<a href="${esc(SITE_URLS[k])}">${esc(SITES[k].name)} ↗</a>`);
    const moreActive = NAV[SITE].more.some(([k]) => k === cur);
    nav.innerHTML = NAV[SITE].main.map(link).join('')
      + (more.length || others.length ? `<details class="more ${moreActive ? 'active' : ''}"><summary>${navIcon('more')}<span>${SITE === 'sunday' && more.length ? 'Leads' : isSiteAdmin() ? 'Admin' : 'More'}</span></summary>
          <div class="more-menu">${more.join('')}${others.length ? `<div class="more-sub">Other sites</div>${others.join('')}` : ''}</div></details>` : '');
    nav.querySelectorAll('.more-menu a').forEach((a) => a.addEventListener('click', () => a.closest('details').removeAttribute('open')));
    // Phone: the menu is one swipeable row. Keep the open tab in view, and
    // place the Admin menu under its button (the row clips anything inside it).
    const on = nav.querySelector('a.active, .more.active');
    if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
    nav.querySelector('details.more')?.addEventListener('toggle', (e) => {
      const d = e.currentTarget;
      const menu = d.querySelector('.more-menu');
      if (!d.open || !matchMedia('(max-width: 1160px)').matches) { menu.style.top = ''; return; }
      menu.style.top = `${d.querySelector('summary').getBoundingClientRect().bottom + 6}px`;
    });
    }
    const roleLabel = SITE === 'leaders' ? 'Leadership' : isOrgAdmin() ? 'Admin' : SITE === 'sunday' ? (isSundayStaff() ? 'Lead' : 'Sunday team') : SITE === 'media' ? (MEDIA_ROLES[mediaRole()] || myRole().label) : SITE === 'events' ? (EVENTS_ROLES[state.me.events_role] || 'Events team') : myRole().label;
    who.innerHTML = `${canSeeNotifs() ? BELL : ''}${SITE === 'facilities' && !isKiosk() ? `<a class="who-name who-link" href="#/myday" title="My day">${esc(state.me.name)} · ${esc(roleLabel)}</a>` : `<span class="who-name">${esc(state.me.name)} · ${esc(roleLabel)}</span>`}${IN_CLAUDE ? '' : `${SITE === 'facilities' && !isKiosk() ? `<a class="who-set" href="#/settings" title="Settings" aria-label="Settings">${navIcon('more')}</a>` : ''}<button id="signout">Sign out</button>`}`;
    bindBell();
  }
  document.getElementById('signout')?.addEventListener('click', signOut);
}

// Facilities top bar: group tabs, and the open group's pages as sub-tabs.
function renderGroupNav(nav, pages, cur, firstStock) {
  let sub = document.getElementById('subnav');
  if (!sub) { sub = document.createElement('nav'); sub.id = 'subnav'; sub.className = 'subnav'; nav.after(sub); }
  const hrefOf = (k) => (k === 'items' ? (firstStock ? `#/${firstStock}` : '') : pages.includes(k) ? `#/${k}` : '');
  const groups = NAV_GROUPS.map((g) => ({ ...g, links: g.pages.map(([k, t]) => ({ k, t, href: hrefOf(k) })).filter((l) => l.href) })).filter((g) => g.links.length);
  const curKey = cur.startsWith('items/') ? 'items' : NAV_PARENT[cur] || cur;
  const open = groups.find((g) => g.links.some((l) => l.k === curKey));
  if (open) rememberInGroup(open.key, location.hash);
  nav.innerHTML = groups.map((g) => {
    const href = (g !== open && lastInGroup(g.key)) || g.links[0].href;
    const label = g.links.length === 1 ? g.links[0].t : g.label;
    return `<a href="${href}" class="${g === open ? 'active' : ''}">${navIcon(g.icon)}<span>${esc(label)}</span></a>`;
  }).join('');
  const others = Object.keys(SITES).filter((k) => k !== SITE && SITE_URLS?.[k] && canUseSite(k))
    .map((k) => `<a class="sub-site" href="${esc(SITE_URLS[k])}">${esc(SITES[k].name)} ↗</a>`);
  const subLinks = open && open.links.length > 1 ? open.links.map((l) => `<a href="${l.href}" class="${l.k === curKey ? 'on' : ''}">${esc(l.t)}</a>`) : [];
  if (open?.key === 'setup' || open?.key === 'home') subLinks.push(...others);
  sub.innerHTML = subLinks.join('');
  sub.hidden = !subLinks.length;
  const on = sub.querySelector('a.on');
  if (on && sub.scrollWidth > sub.clientWidth) sub.scrollLeft = on.offsetLeft - (sub.clientWidth - on.offsetWidth) / 2;
}

// Sunday Team: unread direct messages count on the Messages tab.
let dmTimer = null;
async function updateDmBadge() {
  if (!state.me || SITE !== 'sunday') return;
  let count = 0;
  try { ({ count } = await sb.from('sunday_dms').select('id', { count: 'exact', head: true }).eq('to_id', state.me.id).is('read_at', null)); } catch { return; }
  document.querySelectorAll('#nav a[href="#/sundm"]').forEach((a) => {
    let b = a.querySelector('.nav-count');
    if (!count) { b?.remove(); return; }
    if (!b) { b = document.createElement('span'); b.className = 'nav-count'; a.appendChild(b); }
    b.textContent = count > 9 ? '9+' : String(count);
  });
}
function startDmBadge() {
  clearInterval(dmTimer);
  updateDmBadge();
  dmTimer = setInterval(() => { if (document.visibilityState === 'visible') updateDmBadge(); }, 30000);
  window.addEventListener('hashchange', () => setTimeout(updateDmBadge, 1500));
}

function renderNoAccess() {
  if (SITE === 'sunday' && state.me?.sunday_role && !state.me.pco_person_id) return renderSundayWaiting();
  const others = Object.keys(SITES).filter((k) => k !== SITE && canUseSite(k));
  app.innerHTML = `
    <div class="auth"><div class="auth-mark">${MARK}</div><div class="eyebrow">${esc(SITES[SITE].name)}</div>
      <h1>No access <span class="accent">here</span>.</h1>
      <p>You're signed in as <b>${esc(state.me.name)}</b>, but you don't have access to ${esc(SITES[SITE].name)}. ${SITE === 'leaders' ? 'This app is only for Facilities leadership.' : SITE === 'sunday' ? 'This app is for the Sunday Facilities team. Ask your lead to schedule you in Planning Center with this same email; you’ll get in within the hour.' : 'Ask an admin to give you access on the People page.'}</p>
      ${others.length ? `<p>You can use: ${others.map((k) => SITE_URLS?.[k] ? `<a href="${esc(SITE_URLS[k])}">${esc(SITES[k].name)}</a>` : esc(SITES[k].name)).join(' · ')}</p>` : ''}
    </div>`;
}

function renderLogin(mode = 'signin', note = '') {
  if (LINK_ERROR && !note && mode === 'signin') {
    mode = 'forgot';
    note = 'That email link was already used or has expired (each link works once). Enter your email to get a new one.';
    history.replaceState(null, '', homePath());
  }
  const titles = { signin: 'Sign in', signup: 'Create your account', forgot: 'Reset password' };
  app.innerHTML = `
    <div class="auth">
      <div class="auth-mark">${MARK}</div>
      <div class="eyebrow">${esc(SITES[SITE].name)}</div>
      <h1>${{ signin: 'Welcome <span class="accent">back</span>.', signup: 'Create your <span class="accent">account</span>.', forgot: 'Reset your <span class="accent">password</span>.' }[mode]}</h1>
      ${note ? `<p class="big-status info" style="font-size:15px">${esc(note)}</p>` : ''}
      <form id="auth-form">
        <label>Work email <input type="email" name="email" required autocomplete="email"></label>
        ${mode !== 'forgot' ? `<label>Password <input type="password" name="password" required minlength="8" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}"></label>` : ''}
        <button class="btn primary block" type="submit">${titles[mode]}</button>
      </form>
      <p class="muted" style="margin-top:14px">
        ${mode === 'signin' ? `New here? <a href="#" data-mode="signup">Create an account</a> · <a href="#" data-mode="forgot">Forgot password?</a>` : `<a href="#" data-mode="signin">Back to sign in</a>`}
      </p>
      <p class="muted" style="font-size:13px">${SITE === 'sunday' ? 'Use the email you have in Planning Center.' : 'Only people your admin has added to the team can see anything.'}</p>
    </div>`;
  app.querySelectorAll('[data-mode]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); renderLogin(a.dataset.mode); }));
  app.querySelector('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const email = f.get('email').trim();
    const password = f.get('password');
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    try {
      if (mode === 'signin') {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === 'signup') {
        const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + homePath() } });
        if (error) throw error;
        if (!data.session) return renderLogin('signin', 'Check your email for a confirmation link, then sign in.');
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + homePath() });
        if (error) throw error;
        return renderLogin('signin', 'If that email has an account, a reset link is on its way.');
      }
    } catch (err) {
      toast(errMsg(err), true);
      btn.disabled = false;
    }
  });
}

function renderSetPassword() {
  app.innerHTML = `
    <div class="auth"><div class="auth-mark">${MARK}</div><h1>Choose a new <span class="accent">password</span>.</h1>
      <form id="pw-form"><label>New password <input type="password" name="password" required minlength="8" autocomplete="new-password"></label>
      <button class="btn primary">Save password</button></form></div>`;
  app.querySelector('#pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.updateUser({ password: new FormData(e.target).get('password') });
    if (error) return toast(errMsg(error), true);
    toast('Password updated');
    RECOVERY = false;
    history.replaceState(null, '', homePath());
    boot();
  });
}

function renderClaimAdmin() {
  app.innerHTML = `
    <div class="auth"><div class="auth-mark">${MARK}</div><div class="eyebrow">First-time setup</div><h1>Set up the <span class="accent">shop</span>.</h1>
      <p>Nobody has set this app up yet. You'll become the admin and can add the rest of your team.</p>
      <form id="claim"><label>Your name <input name="name" required></label><button class="btn primary">Make me the admin</button></form></div>`;
  app.querySelector('#claim').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await rpc('claim_first_admin', { p_name: new FormData(e.target).get('name') });
      boot();
    } catch (err) { toast(errMsg(err), true); }
  });
}

// Inside Claude, when the connector isn't set up or allowed yet.
function renderClaudeSetup(e) {
  hideSplash();
  app.innerHTML = `
    <div class="auth"><div class="auth-mark">${MARK}</div><h1>Connect <span class="accent">Facilities</span>.</h1>
      <p>${esc(linkErrText(e))}</p>
      <ol class="claude-steps">
        <li>On the Facilities website, open <b>Settings › Use in Claude</b> and make your link.</li>
        <li>In Claude, go to <b>Settings › Connectors › Add custom connector</b>. Name it <b>Mercy Culture Facilities</b> and paste your link.</li>
        <li>Come back here, tap <b>Try again</b>, and say yes when Claude asks.</li>
      </ol>
      <button class="btn primary" id="claude-retry">Try again</button></div>`;
  document.getElementById('claude-retry').addEventListener('click', () => { app.innerHTML = LOADER; boot(); });
}

// Settings › Use in Claude: make or turn off this person's private connector link.
// The link is shown once, right after it's made; only its hash is kept.
async function renderSettings() {
  const st = await rpc('connector_link_status');
  const when = (t) => (t ? new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never');
  app.innerHTML = `${pageHead('Settings', 'Use in <span class="accent">Claude</span>', 'Open this app inside Claude, with the same data as here.')}
    <div class="card claude-card">
      <h3>Your private link</h3>
      <p class="muted">Claude uses this link to reach the app as you. Treat it like a password: don’t share it. It is shown only once.</p>
      <div id="cl-status">${st?.linked
        ? `<p><b>Turned on.</b> Made ${esc(when(st.created_at))} · last used ${esc(when(st.last_used_at))}.</p>`
        : '<p><b>No link yet.</b></p>'}</div>
      <div id="cl-new"></div>
      <div class="row-actions">
        <button class="btn primary" id="cl-make">${st?.linked ? 'Make a new link' : 'Make my link'}</button>
        ${st?.linked ? '<button class="btn danger" id="cl-off">Turn off</button>' : ''}
      </div>
    </div>
    <div class="card">
      <h3>Steps</h3>
      <ol class="claude-steps">
        <li>Tap <b>Make my link</b> and copy it.</li>
        <li>In Claude, go to <b>Settings › Connectors › Add custom connector</b>. Name it <b>Mercy Culture Facilities</b> and paste the link.</li>
        <li>Open the Facilities page in Claude. The first time, Claude asks if the page can use Facilities. Say yes.</li>
      </ol>
      <p class="muted">Making a new link stops the old one. Turn off stops Claude from reaching the app until you make a new link.</p>
    </div>`;
  document.getElementById('cl-make').addEventListener('click', async (ev) => {
    if (st?.linked && !(await askConfirm('Make a new link?', { message: 'Your old link stops working. You’ll need to paste the new one into Claude.', ok: 'Make new link' }))) return;
    ev.target.disabled = true;
    try {
      const tok = await rpc('create_connector_link');
      const url = `${SUPABASE_URL}/functions/v1/facilities-mcp/${tok}`;
      const box = document.getElementById('cl-new');
      box.innerHTML = `<p><b>Here’s your link.</b> Copy it now. It won’t be shown again.</p>
        <div class="cl-link"><input type="text" readonly id="cl-url" aria-label="Your private link"><button class="btn" id="cl-copy">Copy</button></div>`;
      const input = document.getElementById('cl-url');
      input.value = url;
      input.addEventListener('focus', () => input.select());
      document.getElementById('cl-copy').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(url); toast('Copied'); } catch { input.select(); toast('Select the link and copy it'); }
      });
      document.getElementById('cl-status').innerHTML = '<p><b>Turned on.</b> Made just now.</p>';
      ev.target.textContent = 'Make a new link';
      st.linked = true;
      if (!document.getElementById('cl-off')) {
        const off = document.createElement('button');
        off.className = 'btn danger'; off.id = 'cl-off'; off.textContent = 'Turn off';
        off.addEventListener('click', turnOff);
        ev.target.after(off);
      }
    } catch (e) { toast(errMsg(e)); }
    ev.target.disabled = false;
  });
  async function turnOff() {
    if (!(await askConfirm('Turn off your link?', { message: 'Claude won’t be able to reach the app until you make a new link.', ok: 'Turn off', danger: true }))) return;
    try { await rpc('delete_connector_link'); toast('Link turned off'); renderSettings(); } catch (e) { toast(errMsg(e)); }
  }
  document.getElementById('cl-off')?.addEventListener('click', turnOff);
}

// Sunday Team: they made a profile but Planning Center doesn't have this email on the team yet.
function renderSundayWaiting(fresh = false) {
  app.innerHTML = `
    <div class="auth"><div class="auth-mark">${MARK}</div><div class="eyebrow">Sunday Team</div>
      <h1>${fresh ? 'You’re <span class="accent">signed up</span>.' : 'Almost <span class="accent">there</span>.'}</h1>
      <p>Hi <b>${esc(state.me.name)}</b>. We’re matching <b>${esc(state.me.email)}</b> to the Facilities team in Planning Center.</p>
      <p class="muted">This takes up to an hour. If it doesn’t open, make sure this is the email you use in Planning Center, or ask your lead to add you to the team there.</p>
      <button class="btn primary" id="sun-recheck">Check again</button><div id="install-box" style="margin-top:20px;text-align:left"></div></div>`;
  renderInstallBox(document.getElementById('install-box'));
  document.getElementById('sun-recheck').addEventListener('click', () => { app.innerHTML = LOADER; boot(); });
}

// Sunday Team: first time in (QR code on the wall). They make their own profile.
function renderSundayJoin() {
  const email = state.session.user.email;
  app.innerHTML = `
    <div class="auth"><div class="auth-mark">${MARK}</div><div class="eyebrow">Sunday Team</div>
      <h1>Join the <span class="accent">team</span>.</h1>
      <p>Signed in as <b>${esc(email)}</b>. Use the same email you have in Planning Center.</p>
      <form id="sun-join"><label>Your full name <input name="name" required minlength="2" maxlength="80" autocomplete="name"></label>
        <button class="btn primary block">Make my profile</button></form>
      <p class="muted" style="margin-top:14px">Wrong email? <a href="#" id="sun-out">Sign out</a></p></div>`;
  document.getElementById('sun-out').addEventListener('click', async (e) => { e.preventDefault(); await sb.auth.signOut(); location.reload(); });
  document.getElementById('sun-join').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.disabled = true;
    try {
      await rpc('sunday_join', { p_name: new FormData(e.target).get('name') });
      // Give the Planning Center lookup a few seconds, then load.
      app.innerHTML = LOADER;
      await new Promise((ok) => setTimeout(ok, 6000));
      const rows = await q(sb.from('team_members').select('*').eq('email', email.toLowerCase()).eq('active', true));
      state.me = rows[0] || null;
      if (state.me && !state.me.pco_person_id) return renderSundayWaiting(true);
      boot();
    } catch (err) { toast(errMsg(err), true); btn.disabled = false; }
  });
}

function renderNotOnList() {
  if (SITE === 'sunday') return renderSundayJoin();
  app.innerHTML = `
    <div class="auth"><div class="auth-mark">${MARK}</div><h1>Almost <span class="accent">there</span>.</h1>
      <p>You're signed in as <b>${esc(state.session.user.email)}</b>, but you're not on the team list yet.</p>
      <p class="muted">${SITE === 'sunday' ? 'Use the same email you use in Planning Center. If it is, ask your lead to schedule you there; you’ll get in within the hour.' : 'Ask an admin to add this email on the People page, then reload.'}</p>
      <button class="btn" onclick="location.reload()">Reload</button></div>`;
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Alerts (bell in the top bar). Admins: sign-outs, returns, low stock, work
// checked off. Everyone: when someone gives them work (personal alerts).
// ---------------------------------------------------------------------------

const canSeeNotifs = () => !!state.me && !isKiosk() && SITE !== 'sunday' && SITE !== 'leaders';
const NOTIF_LINK = (n) => n.link || (n.kind === 'low' && n.item_id ? `#/item/${n.item_id}` : n.tool_id ? `#/tool/${n.tool_id}` : '');
const BELL = `<button id="bell" class="bell" aria-label="Alerts" aria-haspopup="true"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 3a6 6 0 0 0-6 6v3.6L4.3 15.4A1 1 0 0 0 5.2 17h13.6a1 1 0 0 0 .9-1.6L18 12.6V9a6 6 0 0 0-6-6Zm-2.2 15.5a2.3 2.3 0 0 0 4.4 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg><span class="bell-label">Alerts</span><span class="bell-count" hidden></span></button>`;
let notifTimer = null;

const isUnread = (n, seenAt = state.me?.notif_seen_at) => !seenAt || Date.parse(n.created_at) > Date.parse(seenAt);
const unreadCount = () => state.notifs.list.filter((n) => isUnread(n)).length;

async function loadNotifs() {
  if (!state.me || !canSeeNotifs()) return;
  try {
    let query = sb.from('notifications').select('*');
    if (state.me.notif_cleared_at) query = query.gt('created_at', state.me.notif_cleared_at);
    state.notifs.list = await q(query.order('created_at', { ascending: false }).limit(80));
    state.notifs.loaded = true;
    updateBell();
  } catch { /* try again next time */ }
}

function startNotifs() {
  stopNotifs();
  if (!canSeeNotifs()) return;
  loadNotifs();
  notifTimer = setInterval(() => { if (document.visibilityState === 'visible') loadNotifs(); }, 30000);
  registerSw();
}
function stopNotifs() { clearInterval(notifTimer); notifTimer = null; state.notifs = { list: [], loaded: false }; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && notifTimer) loadNotifs(); });

function updateBell() {
  const el = document.querySelector('#bell .bell-count');
  if (!el) return;
  const n = unreadCount();
  el.hidden = !n;
  el.textContent = n > 99 ? '99+' : n;
  document.getElementById('bell').setAttribute('aria-label', n ? `Alerts, ${n} new` : 'Alerts');
}

const SITE_TAG = { facilities: 'Facilities', media: 'Media', events: 'Events' };
function notifRow(n, seenAt) {
  const showSite = isOrgAdmin() && SITE_TAG[n.site] && n.site !== SITE;
  return `<li class="notif ${n.kind} ${isUnread(n, seenAt) ? 'unread' : ''}">
    <span class="notif-dot" aria-hidden="true">${{ out: '↗', in: '↙', low: '!', done: '✓', assigned: '→' }[n.kind] || '•'}</span>
    <div class="notif-text">${NOTIF_LINK(n) && n.site === (SITE === 'media' ? 'media' : SITE) ? `<a href="${NOTIF_LINK(n)}"><b>${esc(n.title)}</b></a>` : `<b>${esc(n.title)}</b>`}${n.body ? `<span>${esc(n.body)}</span>` : ''}</div>
    <div class="notif-meta">${showSite ? `<span class="notif-site">${SITE_TAG[n.site]}</span>` : ''}<time title="${esc(fmtDate(n.created_at))}">${since(n.created_at)}</time></div>
  </li>`;
}

// Clear: empty my list (only for me).
async function clearNotifs() {
  try {
    // If the server can't save it yet, still clear this screen.
    const at = await rpc('clear_notifications').catch(() => null);
    state.me.notif_cleared_at = at || new Date().toISOString();
    state.me.notif_seen_at = state.me.notif_cleared_at;
    state.notifs.list = [];
    updateBell();
    toast('Alerts cleared');
  } catch (err) { toast(errMsg(err), true); }
}
const NOTIF_EMPTY = () => (isAdmin() ? 'Nothing new. Work given to you, sign-outs, returns, low stock and checked-off tasks show up here.' : 'Nothing new. When someone gives you a task, it shows up here.');

async function markSeen() {
  if (!unreadCount()) return;
  try { state.me.notif_seen_at = await rpc('mark_notifications_seen'); } catch { /* not critical */ }
  updateBell();
}

function bindBell() {
  const bell = document.getElementById('bell');
  if (!bell) return;
  updateBell();
  bell.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = document.getElementById('notif-panel');
    if (open) return closeBell();
    const seenAt = state.me.notif_seen_at;
    const panel = document.createElement('div');
    panel.id = 'notif-panel';
    panel.className = 'notif-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Alerts');
    const list = state.notifs.list.slice(0, 12);
    panel.innerHTML = `<div class="notif-head"><b>Alerts</b>${list.length ? '<button type="button" class="notif-clear" data-clear>Clear all</button>' : ''}<a href="#/notifications">See all</a></div>
      ${!state.notifs.loaded ? LOADER : list.length ? `<ul class="notif-list">${list.map((n) => notifRow(n, seenAt)).join('')}</ul>`
        : `<p class="muted notif-empty">${NOTIF_EMPTY()}</p>`}
      <div class="notif-foot" id="push-box"></div>`;
    document.body.appendChild(panel);
    panel.querySelector('[data-clear]')?.addEventListener('click', async () => { await clearNotifs(); closeBell(); });
    panel.addEventListener('click', (ev) => { ev.stopPropagation(); if (ev.target.closest('a')) closeBell(); });
    renderPushBox(panel.querySelector('#push-box'), true);
    markSeen();
  });
}
function closeBell() { document.getElementById('notif-panel')?.remove(); }
document.addEventListener('click', closeBell);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeBell(); });
window.addEventListener('hashchange', closeBell);

async function renderNotifications() {
  await loadNotifs();
  const seenAt = state.me.notif_seen_at;
  const list = state.notifs.list;
  app.innerHTML = `
    ${pageHead('Alerts', '<span class="accent">Alerts</span>', isAdmin() ? `Work given to you, tool sign-outs and returns, low stock, and Maintenance and Custodial tasks checked off${isOrgAdmin() ? ', on every site' : ''}. Newest first.` : 'When someone puts you on a task, gives you a request, or @mentions you. Newest first.')}
    <div class="card" id="push-box"></div>
    ${list.length ? '<div class="notif-page-tools"><button type="button" class="btn" id="notif-clear">Clear all</button></div>' : ''}
    <div class="card" style="margin-top:16px">${list.length ? `<ul class="notif-list">${list.map((n) => notifRow(n, seenAt)).join('')}</ul>`
      : `<p class="muted">${NOTIF_EMPTY()}</p>`}</div>`;
  renderPushBox(app.querySelector('#push-box'));
  app.querySelector('#notif-clear')?.addEventListener('click', async () => { await clearNotifs(); renderNotifications(); });
  markSeen();
}

// ---- Push notifications on this device ----

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// Tapping a phone alert while the app is open: the service worker says which page to show.
if (!DEMO && !IN_CLAUDE && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    const h = e.data && e.data.type === 'open' && e.data.hash;
    if (!h || !/^#\/[\w\/-]*$/.test(h)) return;
    if (location.hash === h) route(); else location.hash = h;
  });
  navigator.serviceWorker.startMessages?.();
}

function registerSw() {
  if (DEMO || IN_CLAUDE || !('serviceWorker' in navigator)) return Promise.resolve(null);
  return navigator.serviceWorker.register('/sw.js').catch(() => null);
}

async function pushState() {
  if (!VAPID_PUBLIC_KEY) return 'unsupported';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return isIOS && !isStandalone() ? 'install' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  return sub ? 'on' : 'off';
}

function urlB64ToBytes(b64) {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function enablePush() {
  // Ask first, straight from the tap (iPhone requires that).
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Notifications are blocked for this app in your settings' : 'Notifications weren’t allowed');
  await registerSw();
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription()
    || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToBytes(VAPID_PUBLIC_KEY) });
  const j = sub.toJSON();
  await rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_site: SITE });
}

async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await rpc('delete_push_subscription', { p_endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe();
}

// ---- Add to Home Screen ----
// Android / Chrome: a real install button (the browser's own prompt).
// iPhone / iPad: Apple doesn't allow a button, so we show the 3 taps.
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; document.querySelectorAll('[data-install-box]').forEach((b) => renderInstallBox(b)); });
window.addEventListener('appinstalled', () => { installEvt = null; markInstallHidden(); document.querySelectorAll('[data-install-box]').forEach((b) => { b.hidden = true; }); });

function markInstallHidden() {
  if (!state.me || state.me.install_hidden_at) return;
  state.me.install_hidden_at = new Date().toISOString();
  if (!DEMO && !IN_CLAUDE) rpc('hide_install_card').catch(() => {});
}

function renderInstallBox(box) {
  if (!box) return;
  box.setAttribute('data-install-box', '');
  const iosSafari = isIOS && !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);
  // Remembered on their profile, so it stays gone on every device they sign in on.
  const gone = () => !!state.me?.install_hidden_at;
  const hide = () => { box.hidden = true; markInstallHidden(); };
  if (isStandalone()) markInstallHidden(); // opened from the home screen: done for good
  if (DEMO_FORCE_INSTALL) { /* demo screenshots */ } else if (DEMO || IN_CLAUDE || isStandalone() || gone() || (!installEvt && !iosSafari)) { box.hidden = true; return; }
  box.hidden = false;
  const name = esc(SITES[SITE].name);
  box.innerHTML = `<div class="install-box">
      <img src="${esc(document.querySelector('link[rel=apple-touch-icon]')?.getAttribute('href') || '/icons/facilities-192.png')}" alt="">
      <div><b>Put ${name} on your home screen</b><span>Opens like an app${isIOS ? ' and lets you get phone alerts' : ''}.</span></div>
      <button class="btn primary" type="button" id="install-go">Add to Home Screen</button>
      <button class="install-x" type="button" aria-label="Hide this" title="Hide this">✕</button>
    </div>
    <ol class="install-steps" id="install-steps" hidden>
      <li>Tap the <b>Share</b> button <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-label="Share"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg> at the bottom of Safari${/iPad/.test(navigator.userAgent) ? ' (top on iPad)' : ''}.</li>
      <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
      <li>Tap <b>Add</b>. Then open ${name} from your home screen.</li>
    </ol>`;
  box.querySelector('#install-go').addEventListener('click', async () => {
    if (installEvt) {
      installEvt.prompt();
      const { outcome } = await installEvt.userChoice.catch(() => ({}));
      installEvt = null;
      if (outcome === 'accepted') { hide(); toast('Added to your home screen'); }
      return;
    }
    const steps = box.querySelector('#install-steps');
    steps.hidden = !steps.hidden;
  });
  box.querySelector('.install-x').addEventListener('click', hide);
}
const DEMO_FORCE_INSTALL = DEMO && new URLSearchParams(location.search).has('install');

async function renderPushBox(box, compact = false) {
  if (!box) return;
  const st = await pushState().catch(() => 'unsupported');
  const msg = {
    on: 'Push notifications are <b>on</b> for this device.',
    off: 'Get a push notification on this device when you have a new alert.',
    install: 'To get push notifications on iPhone or iPad, add this app to your Home Screen first (Share → Add to Home Screen), then open it from there and turn them on.',
    denied: 'Notifications are blocked for this app. Turn them on in your device settings, then come back here.',
    unsupported: 'This browser can’t do push notifications. You’ll still see everything here.',
  }[st];
  const btn = st === 'on' ? '<button class="btn" id="push-off">Turn off</button>' : st === 'off' ? '<button class="btn primary" id="push-on">Turn on push</button>' : '';
  box.innerHTML = `<div class="push-box ${compact ? 'compact' : ''}"><span>${msg}</span>${btn}</div>`;
  const go = async (b, fn, done) => {
    b.disabled = true; b.textContent = 'Working…';
    try { await fn(); toast(done); } catch (err) { toast(errMsg(err), true); }
    renderPushBox(box, compact);
  };
  box.querySelector('#push-on')?.addEventListener('click', (e) => go(e.currentTarget, enablePush, 'Push notifications on'));
  box.querySelector('#push-off')?.addEventListener('click', (e) => go(e.currentTarget, disablePush, 'Push notifications off'));
}

const routes = {
  kiosk: renderKiosk, events: renderEvents, event: renderEvent,
  stock: renderStock, out: renderOut, items: renderItems, item: renderItem,
  toollist: renderToolList, tool: renderTool, history: renderHistory, labels: renderLabels, people: renderPeople,
  locations: renderLocations, categories: renderCategories, reservations: renderReservations,
  notifications: renderNotifications, settings: renderSettings,
  requests: (...a) => BOARDS.renderRequests(...a), request: (...a) => BOARDS.renderRequest(...a),
  checklist: (...a) => BOARDS.renderChecklist(...a),
  schedule: (...a) => SCHEDULE.renderSchedule(...a),
  team: (...a) => TEAM.renderTeam(...a),
  contractors: () => CONTRACTORS.renderContractors(),
  gameplan: () => GAMEPLAN.renderGameplan(),
  overview: () => OVERVIEW.renderOverview(),
  myday: () => MYDAY.renderMyDay(),
  teamdays: (id) => (id ? TEAMDAYS.renderDay(Number(id)) : TEAMDAYS.renderList()),
  thermostats: (arg) => THERMOSTATS.render(arg),
  lhome: () => LEADERS.renderHome(), ltopic: (id) => LEADERS.renderTopic(Number(id)),
  sunday: () => SUNDAY.renderHome(), sunchat: () => SUNDAY.renderChat(), sundm: (id) => SUNDAY.renderMessages(id),
  sunschedule: () => SUNDAY.renderSchedule(), suntasks: () => SUNDAY.renderTasks(), sunhistory: (id) => SUNDAY.renderHistory(id), sunguides: (id) => SUNDAY.renderGuides(id), sunfeedback: () => SUNDAY.renderFeedback(),
  campus: (m) => CAMPUS.renderCalendar(m), ceevent: (id) => CAMPUS.renderEvent(id), cerooms: () => CAMPUS.renderRooms(), ceroom: (id) => CAMPUS.renderRoom(id),
  cerequest: () => CAMPUS.renderRequest(), cemine: () => CAMPUS.renderMine(), cequeue: (t) => CAMPUS.renderQueue(t), cemeeting: () => CAMPUS.renderMeeting(),
  cepco: () => CAMPUS.renderPco(), ceguides: () => CAMPUS.renderGuides(), ceguide: (slug) => CAMPUS.renderGuide(slug), cesettings: () => CAMPUS.renderSettings(),
};
// Campus Events (campus.js): the campus calendar, the master calendar from Planning Center, room guides.
// Anyone with the link can ask for a room (#/request) and follow it (#/r/<private link>) without a login, through ce-public.
async function callCampusPublic(body) {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/ce-public`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong. Try again.');
  return j;
}
const CAMPUS = campusPages({
  sb, q, rpc, esc, toast, errMsg, pageHead, askText, askConfirm, me: () => state.me, callPublic: callCampusPublic,
  isAdmin: () => ['admin', 'fac_admin'].includes(state.me?.role),
  canView: () => ['admin', 'fac_admin', 'member', 'maintenance', 'custodian', 'oversight'].includes(state.me?.role) || !!state.me?.events_role,
  siteUrl: SITE_URLS.events, supabaseUrl: SUPABASE_URL, inClaude: IN_CLAUDE,
});
// Facilities Leadership app (leaders.js): a private library only leaders can open.
const LEADERS = leaderPages({ sb, q, esc, toast, errMsg, askConfirm, askText, pageHead, supabaseUrl: SUPABASE_URL, supabaseKey: SUPABASE_KEY });
// Sunday Team app (sunday.js): the schedule from Planning Center, a chat per Sunday, tasks.
const SUNDAY = sundayPages({ sb, q, rpc, esc, toast, errMsg, askConfirm, pageHead, me: () => state.me, isStaff: isSundayStaff, isAdmin: () => state.me?.role === 'admin', pushBox: (box) => renderPushBox(box, true), installBox: renderInstallBox });
// "Report a problem" tab on every Sunday app screen (like TrendaRS).
const REPORT = reportKit({ sb, rpc, toast, errMsg, enabled: () => SITE === 'sunday' && !!state.me && sitePages().includes('sunfeedback'), canUpload: () => !IN_CLAUDE && !!sb.storage });

// Maintenance Requests and the Weekly Checklist (boards.js). Editing: admin and
// the Facilities team roles; Oversight can look.
// "I got pulled to something" on the Checklist and the Schedule (pulled.js).
const PULLED = pulledKit({ sb, q, rpc, esc, toast, errMsg, me: () => state.me, isAdmin });
const BOARDS = boardPages({
  sb, q, rpc, esc, toast, askText, askConfirm, errMsg, pageHead, route, pulled: PULLED,
  canEdit: () => ['admin', 'fac_admin', 'member', 'maintenance', 'custodian'].includes(state.me?.role),
  isAdmin, me: () => state.me,
});

// Recurring maintenance schedule (pm.js): Maintenance managers and admins.
// Paint › Where it goes (paintspots.js): admins and the Maintenance manager edit.
const PAINTSPOTS = paintSpotPages({
  sb, q, rpc, esc, toast, askConfirm, errMsg, gal: (n) => gal(n), stockTabs: (k) => stockTabs(k), loadLocations: () => loadLocations(),
  canEdit: () => isAdmin() || state.me?.role === 'maintenance',
  canAddStock: () => canEditItem('paint'),
  loadPaint: async () => {
    const [all, cans] = await Promise.all([loadItems(), loadPaintCans()]);
    const items = all.filter((i) => i.category === 'paint' && i.active);
    return { items, sum: Object.fromEntries(items.map((i) => [i.id, paintSummary(cans.filter((c) => c.item_id === i.id))])) };
  },
});
// My day (myday.js): each person's home: clocked in now, ready to do, up for grabs.
// "I got pulled to something" on everyone's home page too (who can log it: the Facilities team).
const canPull = () => ['admin', 'fac_admin', 'member', 'maintenance', 'custodian'].includes(state.me?.role);
const pullDept = () => (state.me?.role === 'custodian' ? 'custodial' : 'maintenance');
// Team days (teamdays.js): a dated checklist for a whole-team day (Jan 2 clean day).
// Thermostats (thermostats.js): Honeywell Wi-Fi thermostats through the honeywell Edge Function. Website only.
const THERMOSTATS = thermostatPages({ sb, q, esc, toast, askConfirm, pageHead, supabaseUrl: SUPABASE_URL, supabaseKey: SUPABASE_KEY, demo: DEMO });
const TEAMDAYS = teamDayPages({ sb, q, rpc, esc, toast, errMsg, askConfirm, askText, pageHead, me: () => state.me, isLead: () => ['admin', 'fac_admin'].includes(state.me?.role) });
const MYDAY = myDayPages({ sb, q, rpc, esc, toast, errMsg, askConfirm, isAdmin, me: () => state.me, pulled: PULLED, canPull, pullDept, teamDayBanner: () => TEAMDAYS.banner() });
const OVERVIEW = overviewPages({ sb, q, rpc, esc, me: () => state.me, pulled: PULLED, canPull, pullDept });
const GAMEPLAN = gameplanPages({ rpc, esc, toast, errMsg, pageHead });
const CONTRACTORS = contractorPages({ sb, q, esc, toast, askConfirm, errMsg, pageHead, canEdit: () => isAdmin() });
// Facilities & Maintenance members see the schedule and check things off; admins and the Maintenance manager also add and change tasks.
const SCHEDULE = schedulePages({ sb, q, rpc, esc, toast, askConfirm, errMsg, pageHead, pulled: PULLED, contractors: CONTRACTORS, isAdmin, me: () => state.me, canManage: () => isAdmin() || state.me?.role === 'maintenance' });

// Team schedule: days off and vacation, on every site (team.js).
// Facilities only: admins (full and Facilities admins) set people's team, hours and anyone's time off.
const TEAM = teamPages({ sb, q, rpc, esc, toast, askConfirm, errMsg, pageHead, me: () => state.me, canManage: () => isAdmin(), canEditPerson: () => isAdmin() });

window.addEventListener('hashchange', () => (state.me ? route() : (!IN_CLAUDE && isCampusPublic(location.hash) && (SITE === 'events' || SITE === 'facilities') ? CAMPUS.renderPublic(location.hash) : null)));

// Sections a person opened (details[data-keep]) stay open when the page redraws after a change.
const keptOpen = new Set();
const keepKey = (el) => `${location.hash.split('/').slice(0, 2).join('/')}|${el.dataset.keep}`;
document.addEventListener('toggle', (e) => {
  const el = e.target;
  if (!(el instanceof HTMLDetailsElement) || !el.dataset.keep) return;
  if (el.open) keptOpen.add(keepKey(el)); else keptOpen.delete(keepKey(el));
}, true);
new MutationObserver(() => {
  if (!keptOpen.size) return;
  app.querySelectorAll('details[data-keep]:not([open])').forEach((el) => { if (keptOpen.has(keepKey(el))) el.open = true; });
}).observe(app, { childList: true, subtree: true });

// On a phone, wide tables turn into one card per row (see .table-wrap.stack in style.css).
// Each cell gets its column name, and the main column (the item, tool, place...) becomes the card's title.
const MAIN_COL = /^(item|tool|gear|decor|color|location|category|event|who|person)/i;
function stackTables() {
  app.querySelectorAll('.table-wrap:not(.wk-wrap) > table').forEach((t) => {
    const head = t.rows[0];
    if (!head || !head.querySelector('th')) return;
    const names = [...head.cells].map((c) => c.textContent.trim());
    if (!names[0]) return; // tick-box lists (Labels) already fit a phone as a table
    const main = Math.max(0, names.findIndex((n) => MAIN_COL.test(n)));
    t.parentElement.classList.add('stack');
    [...t.rows].slice(1).forEach((r) => {
      if (r.dataset.st === '1' || r.cells.length !== names.length) return;
      r.dataset.st = '1';
      [...r.cells].forEach((c, i) => {
        if (i === main) c.classList.add('st-main');
        else if (names[i]) c.dataset.label = names[i];
        else c.classList.add('st-act');
      });
    });
  });
}
let stackQueued = false;
new MutationObserver(() => {
  if (stackQueued) return;
  stackQueued = true;
  requestAnimationFrame(() => { stackQueued = false; stackTables(); });
}).observe(app, { childList: true, subtree: true });

async function route() {
  if (location.hash === '#/request' && sitePages().includes('cerequest')) { location.hash = '#/cerequest'; return; }
  if (!IN_CLAUDE && /^#\/r\/[0-9a-f]{48}\/?$/.test(location.hash)) { renderTopbar(); return CAMPUS.renderPublic(location.hash); }
  const [name, ...args] = location.hash.slice(2).split('/');
  const pages = sitePages();
  if (!pages.length) { renderTopbar(); return renderNoAccess(); }
  // Anything this person can't open on this site goes to the site's home page.
  if (!name || !routes[name] || !pages.includes(pageKey(name, args[0]))) {
    const home = `#/${siteHome()}`;
    if (location.hash !== home) { location.hash = home; return; }
  }
  const fn = routes[name] || renderKiosk;
  if (name !== 'kiosk') clearTimeout(state.kiosk.idle);
  renderTopbar();
  REPORT.refresh();
  const seq = ++routeNow.seq;
  routeNow.done = false;
  app.innerHTML = LOADER;
  if (routeNow.hash !== location.hash) { routeNow.hash = location.hash; window.scrollTo(0, 0); }
  try {
    await fn(...args);
  } catch (e) {
    if (seq === routeNow.seq) {
      if (!IN_CLAUDE && /JWT|session/i.test(errMsg(e))) return signOut(true);
      app.innerHTML = `<div class="big-status err">${esc(errMsg(e))}</div>`;
    }
  }
  if (seq === routeNow.seq) { routeNow.done = true; return; }
  // A page that finished after the person had already moved on may have drawn over the new page.
  // Put the loading screen back while the new page loads, or draw the new page again if it already finished.
  if (routeNow.done) route(); else app.innerHTML = LOADER;
}
const routeNow = { seq: 0, done: false, hash: '' };

// ---------------------------------------------------------------------------
// Scan Stock
// ---------------------------------------------------------------------------

async function renderStock() {
  const items = await loadItems();
  const active = items.filter((i) => i.active);
  const modes = [['in', 'Scan IN', 'in'], ['out', 'Scan OUT', 'out']];
  if (isAdmin()) modes.push(['adjust', 'Set COUNT', 'primary']);
  if (state.stockMode === 'adjust' && !isAdmin()) state.stockMode = 'out';

  app.innerHTML = `
    ${pageHead('Stock room', 'Scan <span class="accent">stock</span>', 'Counts, restocks and quick pulls from your own device.')}
    <div class="card">
      <div class="modes" id="modes">${modes.map(([k, t, c]) => `<button class="btn ${c} ${state.stockMode === k ? 'on' : ''}" data-mode="${k}">${t}</button>`).join('')}</div>
      <div class="row" style="margin-top:14px">
        <label style="width:110px">Quantity <input id="qty" type="number" min="0" value="1"></label>
        <label style="width:150px" title="Boxes/packs only matter for items sold in packs; other items always count singles">Counting <select id="unit"><option value="each">Singles</option><option value="packs">Boxes / packs</option></select></label>
        <label style="flex:1;min-width:200px">Note (optional) <input id="note" placeholder="job #, reason, vendor…"></label>
      </div>
      <div style="margin-top:14px">
        <input id="scan" class="scanbox" placeholder="Scan an item barcode…" autocomplete="off">
        <div class="scan-hint" id="mode-hint"></div>
      </div>
      <div id="status"></div>
      <details style="margin-top:8px"><summary class="muted">No label? Pick the item instead</summary>
        <div class="row" style="margin-top:8px">
          <select id="pick" style="flex:1;min-width:200px"><option value="">Choose an item…</option>${Object.entries(STOCK).map(([k, m]) => `<optgroup label="${m.plain}">${active.filter((i) => i.category === k).map((i) => `<option value="${esc(i.code)}">${esc(i.name)} (${i.quantity} on hand)</option>`).join('')}</optgroup>`).join('')}</select>
          <button class="btn primary" id="pick-go">Apply</button>
        </div>
      </details>
    </div>
    <h2>This session</h2>
    <div class="card"><ul class="log" id="log"></ul></div>`;

  const scan = app.querySelector('#scan');
  const qty = app.querySelector('#qty');
  const note = app.querySelector('#note');
  const status = app.querySelector('#status');

  const paintMode = () => {
    app.querySelectorAll('#modes .btn').forEach((b) => b.classList.toggle('on', b.dataset.mode === state.stockMode));
    app.querySelector('#mode-hint').textContent = {
      in: 'Adding stock. Each scan adds the quantity above, then quantity resets to 1.',
      out: 'Taking stock. Each scan removes the quantity above, then quantity resets to 1.',
      adjust: 'Counting. Each scan SETS the on-hand count to the quantity above.',
    }[state.stockMode];
  };
  const paintLog = () => {
    app.querySelector('#log').innerHTML = state.stockLog.length
      ? state.stockLog.map((l) => `<li><span><span class="pill ${l.type}">${l.type.toUpperCase()}</span> ${esc(l.text)}</span><span class="muted">${l.time}</span></li>`).join('')
      : '<li class="muted">Nothing scanned yet.</li>';
  };
  const show = (cls, html) => (status.innerHTML = `<div class="big-status ${cls}">${html}</div>`);

  app.querySelector('#modes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    state.stockMode = b.dataset.mode;
    paintMode();
    scan.focus();
  });

  async function apply(scanned) {
    const boxScan = scanned.toUpperCase().endsWith(BOX_SUFFIX);
    const code = boxScan ? scanned.slice(0, -BOX_SUFFIX.length) : scanned;
    const upper = code.toUpperCase();
    if (upper === CMD.IN || upper === CMD.OUT || upper === CMD.COUNT) {
      const m = { [CMD.IN]: 'in', [CMD.OUT]: 'out', [CMD.COUNT]: 'adjust' }[upper];
      if (m === 'adjust' && !isAdmin()) return show('err', 'Only admins can set counts.');
      state.stockMode = m;
      paintMode();
      return show('info', `Mode: ${m === 'adjust' ? 'SET COUNT' : `SCAN ${m.toUpperCase()}`}`);
    }
    if (upper === CMD.DONE) { qty.value = 1; note.value = ''; return show('info', 'Cleared.'); }
    // Typed just a number (1-999) in the scan box: that's the quantity for the next scan.
    if (/^\d{1,3}$/.test(code) && !active.some((i) => String(i.code) === code)) {
      qty.value = code;
      return show('info', `Quantity set to <b>${esc(code)}</b>. Now scan or pick the item.`);
    }

    const n = parseInt(qty.value, 10);
    try {
      const res = await rpc('scan_item', { p_code: code, p_type: state.stockMode, p_qty: Number.isNaN(n) ? 1 : n, p_note: note.value, p_in_packs: boxScan || app.querySelector('#unit').value === 'packs' });
      const it = res.item;
      const verb = state.stockMode === 'adjust' ? `Count set (${res.change >= 0 ? '+' : ''}${res.change})` : `${Math.abs(res.change)} ${state.stockMode === 'in' ? 'in' : 'out'}`;
      const low = it.reorder_level > 0 && it.quantity <= it.reorder_level;
      show('ok', `${esc(verb)} — <b>${esc(it.name)}</b>. Now ${it.quantity} on hand${esc(packNote(it))}.${low ? ` <span class="pill low">LOW — reorder</span>` : ''}`);
      state.stockLog.unshift({ type: state.stockMode, text: `${verb} · ${it.name} → ${it.quantity} left`, time: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) });
      state.stockLog = state.stockLog.slice(0, 50);
      paintLog();
      // Keep the "pick the item" list's counts current.
      const opt = [...app.querySelectorAll('#pick option')].find((o) => o.value === it.code);
      if (opt) opt.textContent = `${it.name} (${it.quantity} on hand)`;
      qty.value = 1;
      note.value = '';
      beep(true);
    } catch (e) {
      beep(false);
      let msg = errMsg(e);
      if (/No item with code/.test(msg)) {
        const hit = await rpc('lookup_code', { p_code: code }).catch(() => null);
        if (hit?.kind === 'tool') msg = `${hit.record.name} is a tool — use the Check In / Out page.`;
      }
      show('err', esc(msg));
    }
    scan.focus();
  }

  bindScanner(scan, apply);
  app.querySelector('#pick-go').addEventListener('click', () => {
    const v = app.querySelector('#pick').value;
    if (v) apply(v);
  });
  paintMode();
  paintLog();
}

// ---------------------------------------------------------------------------
// Check In / Out — the shared warehouse kiosk (works on any device too)
// ---------------------------------------------------------------------------

const KIOSK_IDLE_MS = 90000;
// People who can sign things out on this site (Joey, Media only, isn't on the Facilities list).
const people = (members) => members.filter((m) => m.active && m.role !== 'kiosk'
  && (m.role !== 'none' || (SITE === 'events' && m.events_role) || (SITE === 'media' && m.media_role)));
const openEvents = async () => q(sb.from('events').select('*').neq('status', 'closed').order('starts_on', { ascending: true, nullsFirst: false }));

async function renderKiosk() {
  const [members, events, locations] = await Promise.all([loadMembers(), openEvents(), loadLocations()]);
  const crew = people(members);
  const k = state.kiosk;
  if (k.event && !events.some((e) => e.id === k.event.id)) k.event = null;
  if (k.dest && !locations.some((l) => l.name === k.dest)) k.dest = null;
  // Where things are going: a location or an offsite event. Tools can't go out without one.
  const whereText = () => (k.event ? k.event.name : k.dest || '');
  // On someone's own login it's them doing the scanning; only the shared
  // kiosk login has to ask who's there.
  const self = isKiosk() ? null : crew.find((m) => m.id === state.me.id) || null;
  if (!k.person && self) k.person = self;

  app.innerHTML = `
    <div class="kiosk">
      <div id="k-who"></div>
      <div class="scanrow">
        <input id="scan" class="scanbox" placeholder="${SITE === 'media' ? 'Scan gear…' : SITE === 'events' ? 'Scan decor or stock…' : isKiosk() ? 'Scan a tool, item or name label…' : `Scan ${[myRole().scanTools && 'a tool', siteRole().scanStock.length && 'stock'].filter(Boolean).join(' or ')}…`}" autocomplete="off" autocapitalize="characters">
        ${isKiosk() ? '' : `<button class="btn primary cam-btn" id="cam" type="button" title="Use this device's camera as the scanner">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>
          <span>Scan with camera</span></button>`}
      </div>
      ${SITE === 'events' ? `<div class="k-find">
        <input id="find" type="search" placeholder="No barcode handy? Search decor or stock by name…" autocomplete="off" aria-label="Search decor or stock">
        <div id="find-results" class="find-results" role="listbox"></div></div>` : ''}
      <div id="status"></div>
      <h2>This session</h2>
      <div class="card"><ul class="log" id="log"></ul></div>
    </div>`;

  const scan = app.querySelector('#scan');
  const status = app.querySelector('#status');
  const show = (cls, html) => (status.innerHTML = `<div class="big-status ${cls}">${html}</div>`);
  // Put the tool's photo beside the scan result so people can see they grabbed the right one.
  const showToolPhoto = async (tool) => {
    const box = status.querySelector('.big-status');
    const url = tool.photo_path && await photoUrl(tool.photo_path);
    if (!url || !box?.isConnected) return;
    box.classList.add('with-photo');
    box.innerHTML = `<img class="status-photo" src="${esc(url)}" alt=""><div>${box.innerHTML}</div>`;
  };
  const stamp = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const log = (type, text) => {
    k.log.unshift({ type, text, time: stamp() });
    k.log = k.log.slice(0, 40);
    paintLog();
  };
  const paintLog = () => {
    app.querySelector('#log').innerHTML = k.log.length
      ? k.log.map((l) => `<li><span><span class="pill ${l.type}">${l.type.toUpperCase()}</span> ${esc(l.text)}</span><span class="muted">${l.time}</span></li>`).join('')
      : '<li class="muted">Nothing yet.</li>';
  };

  const resetIdle = () => {
    clearTimeout(k.idle);
    if (k.person && isKiosk()) k.idle = setTimeout(() => { endSession(); show('info', 'Timed out — tap your name to start again.'); }, KIOSK_IDLE_MS);
  };
  const endSession = () => {
    k.person = self;
    k.event = null;
    k.dest = null;
    k.mode = 'out';
    k.qty = 1;
    k.pendingTool = null;
    k.pendingItem = null;
    closeSheet();
    clearTimeout(k.idle);
    paintWho();
    scan.focus();
  };
  const startSession = (m) => {
    k.person = m;
    paintWho();
    resetIdle();
  };

  function paintWho() {
    const el = app.querySelector('#k-who');
    if (!k.person) {
      el.innerHTML = `
        <div class="card">
          <div class="eyebrow">Check in / out</div>
          <h1 class="kiosk-title">Who are <span class="accent">you</span>?</h1>
          <p class="lede">Tap your name (or scan your name label) to start. <b>Just returning a tool?</b> Scan it — no name needed.</p>
          <div class="people-pick">${crew.map((m) => `<button class="btn" data-person="${m.id}">${esc(m.name)}</button>`).join('')}</div>
        </div>`;
      el.querySelectorAll('[data-person]').forEach((b) => b.addEventListener('click', () => {
        startSession(crew.find((m) => m.id === b.dataset.person));
        if (k.pendingTool) { const t = k.pendingTool; k.pendingTool = null; doCheckout(t); }
        scan.focus();
      }));
      return;
    }
    el.innerHTML = `
      <div class="card">
        <div class="row" style="justify-content:space-between;align-items:center">
          <div><div class="eyebrow">${isKiosk() ? 'Signed in at the kiosk' : 'Checking in / out as'}</div><h1 class="kiosk-title" style="margin:0">Hi, <span class="accent">${esc(k.person.name)}</span></h1></div>
          <button class="btn bad" id="k-done" style="font-size:18px;padding:10px 22px">Done</button>
        </div>
        <p class="scan-hint">${SITE === 'media' ? 'Gear: scan to sign out, scan again later to return.' : [siteRole().scanTools && `${TW.list}: scan to sign out, scan again later to return.`, siteRole().scanStock.length && 'Stock: scan it, then choose how many and Take or Put back.', SITE === 'events' && 'No barcode? Search by name below the scan box.'].filter(Boolean).join(' ')}</p>
      </div>`;
    el.querySelector('#k-done').addEventListener('click', () => { endSession(); show('ok', 'All set — thanks!'); });
    el.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
      k.mode = b.dataset.mode;
      paintWho(); resetIdle(); scan.focus();
    }));
    const qtyEl = el.querySelector('#k-qty');
    qtyEl?.addEventListener('change', () => { k.qty = Math.max(1, parseInt(qtyEl.value, 10) || 1); qtyEl.value = k.qty; });
    el.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
      k.qty = Math.max(1, k.qty + Number(b.dataset.step));
      qtyEl.value = k.qty;
      resetIdle();
    }));
  }

  // ---- Pop-up sheets (where is it going? / how many?) ----
  // Places are "loc:<name>" or "ev:<event id>"; the last one used is remembered
  // for the session and highlighted next time.
  const placeKey = () => (k.event ? `ev:${k.event.id}` : k.dest ? `loc:${k.dest}` : '');
  const setPlace = (key) => {
    k.event = key?.startsWith('ev:') ? events.find((e) => e.id === key.slice(3)) || null : null;
    k.dest = key?.startsWith('loc:') ? key.slice(4) : null;
  };
  const placeName = (key) => (key?.startsWith('ev:') ? events.find((e) => e.id === key.slice(3))?.name : key?.slice(4)) || '';
  const placeChips = (sel, attention) => `
    <div class="place-grid ${attention ? 'needs-pick' : ''}">
      ${locations.map((l) => `<button type="button" class="btn place ${sel === `loc:${l.name}` ? 'on primary' : ''}" data-place="loc:${esc(l.name)}">${esc(l.name)}</button>`).join('')}
      ${isAdmin() ? '<button type="button" class="btn place add" data-add-place>+ Add place</button>' : ''}
    </div>
    ${events.length ? `<div class="place-sub">Offsite events</div><div class="place-grid">
      ${events.map((e) => `<button type="button" class="btn place event ${sel === `ev:${e.id}` ? 'on primary' : ''}" data-place="ev:${e.id}">${esc(e.name)}${e.starts_on ? ` <span class="when">${new Date(`${e.starts_on}T12:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>` : ''}</button>`).join('')}
    </div>` : ''}`;
  const bindPlaceChips = (root, onPick) => {
    root.querySelectorAll('[data-place]').forEach((b) => b.addEventListener('click', () => onPick(b.dataset.place)));
    root.querySelector('[data-add-place]')?.addEventListener('click', async () => {
      const name = await askText('New place', { placeholder: 'e.g. Maintenance, Youth Room', ok: 'Add' });
      if (!name) return;
      try { await rpc('add_location', { p_name: name }); } catch (err) { return toast(errMsg(err), true); }
      if (!locations.some((l) => l.name === name)) locations.push({ name });
      locations.sort((a, b) => a.name.localeCompare(b.name));
      onPick(`loc:${name}`);
    });
  };

  let sheetEl = null;
  function openSheet() {
    if (!sheetEl) {
      sheetEl = document.createElement('div');
      sheetEl.className = 'modal-back kiosk-sheet';
      sheetEl.innerHTML = '<div class="modal sheet" role="dialog" aria-modal="true"></div>';
      document.body.appendChild(sheetEl);
    }
    return sheetEl.firstElementChild;
  }
  function closeSheet() {
    sheetEl?.remove();
    sheetEl = null;
    k.picker = null;
    k.toolSheet = null;
    k.paintSheet = null;
    if (document.body.contains(scan)) scan.focus();
  }

  // Tools: always ask where it's going, with the last place highlighted.
  function doCheckout(tool) {
    const sheet = openSheet();
    const sel = placeKey();
    sheet.innerHTML = `
      <div class="sheet-head">
        <div class="sheet-photo" id="pk-photo"></div>
        <div><div class="eyebrow">Signing out to ${esc(k.person.name)}</div>
          <h3>Where is <span class="accent">${esc(tool.name)}</span> going?</h3></div>
      </div>
      <div id="res-note"></div>
      ${placeChips(sel)}
      <p class="scan-hint">${sel ? `Press Enter or scan it again for <b>${esc(placeName(sel))}</b>.` : 'Tap where it\'s going.'}</p>
      <div class="modal-actions"><button type="button" class="btn" data-cancel>Cancel</button></div>`;
    const choose = (key) => { closeSheet(); setPlace(key); checkoutNow(tool); };
    const cancel = () => { closeSheet(); show('info', `Nothing signed out — <b>${esc(tool.name)}</b> is still here.`); };
    k.picker = { code: tool.code.toUpperCase(), onSame: () => (sel ? choose(sel) : undefined), cancel };
    bindPlaceChips(sheet, choose);
    sheet.querySelector('[data-cancel]').addEventListener('click', cancel);
    (sheet.querySelector('.place.on') || sheet.querySelector('.place'))?.focus();
    photoUrl(tool.photo_path).then((url) => { const ph = sheet.querySelector('#pk-photo'); if (url && ph) ph.innerHTML = `<img src="${esc(url)}" alt="">`; });
    showReservedNote(tool, sheet);
    resetIdle();
  }

  // Media gear: warn when someone else has it reserved today.
  async function showReservedNote(tool, sheet) {
    if (toolSiteOf(tool) !== 'media') return;
    const today = localDay();
    const res = (await loadReservations(tool.id).catch(() => [])).filter((r) => r.starts_on <= today && r.member_id !== k.person?.id);
    const el = sheet.querySelector('#res-note');
    if (!res.length || !el) return;
    const names = Object.fromEntries(crew.map((m) => [m.id, m.name]));
    el.innerHTML = `<div class="sheet-msg">Reserved today by ${res.map((r) => `<b>${esc(names[r.member_id] || 'someone')}</b>${r.qty > 1 ? ` (${r.qty})` : ''}`).join(', ')}${res[0].note ? ` — ${esc(res[0].note)}` : ''}. Check with them before taking it.</div>`;
  }

  async function checkoutNow(tool) {
    try {
      await rpc('checkout_tool', { p_code: tool.code, p_borrower: k.person.id, p_event: k.event?.id || null, p_destination: k.event ? null : k.dest, p_qty: 1 });
      beep(true);
      const where = whereText() ? ` for ${whereText()}` : '';
      show('ok', `<b>${esc(tool.name)}</b> signed out to <b>${esc(k.person.name)}</b>${esc(where)}.`);
      log('out', `${tool.name} → ${k.person.name}${where}`);
      showToolPhoto(tool);
    } catch (e) { beep(false); show('err', esc(errMsg(e))); }
  }

  async function doReturn(tool, checkout) {
    try {
      await rpc('return_tool', { p_code: tool.code, p_condition: 'good' });
    } catch (e) { beep(false); return show('err', esc(errMsg(e))); }
    beep(true);
    log('in', `${tool.name} returned`);
    show('ok', `<b>${esc(tool.name)}</b> returned (was out to ${esc(checkout.borrower_name)} for ${since(checkout.checked_out_at)}).`);
    askCondition(tool, 1, checkout.borrower_name);
  }

  // After a return: anything wrong? "No" is the default (Enter or scan it again).
  function askCondition(tool, n, borrower) {
    if (toolSiteOf(tool) === 'media') return askGearChecks(tool, n, borrower);
    const many = n > 1;
    const sheet = openSheet();
    sheet.innerHTML = `
      <div class="sheet-head">
        <div class="sheet-photo" id="pk-photo"></div>
        <div><div class="eyebrow">Returned${many ? ` ${n}` : ''} · was out to ${esc(borrower)}</div>
          <h3>Is anything wrong with ${many ? 'any of them' : `<span class="accent">${esc(tool.name)}</span>`}?</h3></div>
      </div>
      <div class="cond-grid">
        <button type="button" class="btn in big" data-cond="good">No, ${many ? "they're" : "it's"} fine</button>
        <button type="button" class="btn out big" data-cond="damaged">${many ? 'One is damaged' : 'Damaged'}</button>
        <button type="button" class="btn bad big" data-cond="needs_repair">${many ? 'One needs repair' : 'Needs repair'}</button>
      </div>
      <p class="scan-hint">Press Enter or scan it again for <b>No</b>.</p>`;
    const fine = () => closeSheet();
    const flag = async (cond) => {
      closeSheet();
      const note = (await askText("What's wrong with it?", { placeholder: 'Optional', required: false, ok: 'Save' })) || '';
      try {
        await rpc('report_tool_problem', { p_tool: tool.id, p_condition: cond, p_note: note, p_qty: 1 });
        show('info', many || (tool.quantity || 1) > 1
          ? `One <b>${esc(tool.name)}</b> flagged ${cond.replace('_', ' ')} — it's held back until it's fixed.`
          : `<b>${esc(tool.name)}</b> flagged ${cond.replace('_', ' ')} — it won't go out again until it's fixed.`);
        log('repair', `${tool.name} flagged ${cond.replace('_', ' ')}`);
      } catch (e) { show('err', esc(errMsg(e))); }
      showToolPhoto(tool);
      scan.focus();
    };
    k.picker = { code: tool.code.toUpperCase(), onSame: fine, cancel: fine };
    sheet.querySelectorAll('[data-cond]').forEach((b) => b.addEventListener('click', () => (b.dataset.cond === 'good' ? fine() : flag(b.dataset.cond))));
    sheet.querySelector('[data-cond="good"]').focus();
    photoUrl(tool.photo_path).then((url) => { const ph = sheet.querySelector('#pk-photo'); if (url && ph) ph.innerHTML = `<img src="${esc(url)}" alt="">`; });
  }

  // Media gear coming back: batteries charged? cards offloaded? anything wrong?
  function askGearChecks(tool, n, borrower) {
    const ans = { batteries: undefined, cards: undefined, cond: 'good' };
    const sheet = openSheet();
    const choice = (key, opts) => `<div class="cond-grid">${opts.map(([v, l, cls]) => `<button type="button" class="btn big ${cls} ${ans[key] === v ? 'on' : ''}" data-q="${key}" data-v="${v}">${l}</button>`).join('')}</div>`;
    const paint = () => {
      const ready = ans.batteries !== undefined && ans.cards !== undefined;
      sheet.innerHTML = `
        <div class="sheet-head">
          <div class="sheet-photo" id="pk-photo"></div>
          <div><div class="eyebrow">Returned${n > 1 ? ` ${n}` : ''} · was out to ${esc(borrower)}</div>
            <h3>Checking in <span class="accent">${esc(tool.name)}</span></h3></div>
        </div>
        <div class="qty-label">Batteries charged?</div>
        ${choice('batteries', [['yes', 'Yes', 'in'], ['no', 'No — needs charging', 'out'], ['na', 'No battery', '']])}
        <div class="qty-label" style="margin-top:14px">Cards offloaded?</div>
        ${choice('cards', [['yes', 'Yes', 'in'], ['no', 'No — still has footage', 'out'], ['na', 'No card', '']])}
        <div class="qty-label" style="margin-top:14px">Anything wrong with it?</div>
        ${choice('cond', [['good', 'No, it\'s fine', 'in'], ['damaged', 'Damaged', 'out'], ['needs_repair', 'Needs repair', 'bad']])}
        <div class="row item-actions"><button type="button" class="btn primary big" id="g-done" ${ready ? '' : 'disabled'}>${ready ? 'Done' : 'Answer the battery and card questions'}</button></div>`;
      sheet.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => { ans[b.dataset.q] = b.dataset.v; paint(); }));
      sheet.querySelector('#g-done').addEventListener('click', finish);
      photoUrl(tool.photo_path).then((url) => { const ph = sheet.querySelector('#pk-photo'); if (url && ph) ph.innerHTML = `<img src="${esc(url)}" alt="">`; });
      sheet.querySelector('#g-done:not([disabled])')?.focus();
    };
    const toBool = (v) => (v === 'yes' ? true : v === 'no' ? false : null);
    const finish = async () => {
      closeSheet();
      const notes = [];
      try {
        await rpc('record_gear_checks', { p_tool: tool.id, p_batteries: toBool(ans.batteries), p_cards: toBool(ans.cards) });
        if (ans.batteries === 'no') notes.push('needs charging');
        if (ans.cards === 'no') notes.push('card not offloaded');
        if (ans.cond !== 'good') {
          const note = (await askText("What's wrong with it?", { placeholder: 'Optional', required: false, ok: 'Save' })) || '';
          await rpc('report_tool_problem', { p_tool: tool.id, p_condition: ans.cond, p_note: note, p_qty: 1 });
          notes.push(`flagged ${ans.cond.replace('_', ' ')}`);
        }
      } catch (e) { return show('err', esc(errMsg(e))); }
      show(notes.length ? 'info' : 'ok', `<b>${esc(tool.name)}</b> checked in${notes.length ? ` — ${esc(notes.join(', '))}` : '. All good.'}`);
      if (notes.length) log('repair', `${tool.name}: ${notes.join(', ')}`);
      showToolPhoto(tool);
      scan.focus();
    };
    k.picker = { code: tool.code.toUpperCase(), onSame: () => {}, cancel: () => closeSheet() };
    paint();
  }

  // Tools with a quantity (e.g. Hammer x6): one pop-up shows who has some
  // (with Return buttons) and lets the person here take some.
  function openToolSheet(tool, checkouts, msg = '') {
    const ts = k.toolSheet && k.toolSheet.tool.id === tool.id ? k.toolSheet : { qty: 1, place: placeKey() };
    ts.tool = tool;
    ts.checkouts = checkouts;
    const out = checkouts.reduce((n, c) => n + c.qty, 0);
    const avail = Math.max(0, tool.quantity - out - (tool.repair_qty || 0));
    ts.qty = Math.min(Math.max(1, ts.qty), Math.max(avail, 1));
    const blocked = !tool.active || ['lost', 'retired'].includes(tool.status);
    const mine = k.person ? checkouts.filter((c) => c.borrower_id === k.person.id) : [];
    const rows = [...mine, ...checkouts.filter((c) => !mine.includes(c))];
    const sheet = openSheet();
    k.toolSheet = ts;
    sheet.innerHTML = `
      <div class="sheet-head">
        <div class="sheet-photo" id="pk-photo"></div>
        <div><div class="eyebrow">${TW_HEAD} · ${esc(tool.code)}</div>
          <h3>${esc(tool.name)}</h3>
          <div class="muted" style="font-size:15px"><b>${avail}</b> of ${tool.quantity} in${out ? ` · ${out} signed out` : ''}${tool.repair_qty ? ` · ${tool.repair_qty} in repair` : ''}</div></div>
        <button type="button" class="btn small" data-cancel>Close</button>
      </div>
      <div id="res-note"></div>
      ${rows.length ? `<div class="qty-label">Signed out</div><div class="co-list">${rows.map((c) => `
        <div class="co-row"><div><b>${esc(c.borrower_name)}</b> has <b>${c.qty}</b>
          <span class="muted">· ${since(c.checked_out_at)}${c.destination ? ` · ${esc(c.destination)}` : ''}</span></div>
          <div class="co-actions">${c.qty > 1 ? `<button type="button" class="btn small" data-ret="${c.id}" data-n="1">Return 1</button>` : ''}
            <button type="button" class="btn in small" data-ret="${c.id}" data-n="${c.qty}">Return${c.qty > 1 ? ` all ${c.qty}` : ''}</button></div></div>`).join('')}</div>` : ''}
      ${blocked ? `<div class="sheet-msg">${esc(tool.name)} is marked ${esc(tool.status)} and can't go out.</div>`
        : !k.person ? `<div class="qty-label" style="margin-top:16px">Taking some? Who are you?</div>
          <div class="people-pick">${crew.map((m) => `<button type="button" class="btn" data-sheet-person="${m.id}">${esc(m.name)}</button>`).join('')}</div>`
        : avail < 1 ? '<div class="sheet-msg">None left to take right now.</div>'
        : `<div class="qty-label" style="margin-top:16px">How many is ${esc(k.person.name)} taking?</div>
          <div class="stepper">
            <button type="button" class="btn" data-tstep="-1" aria-label="One less">−</button>
            <input id="t-qty" type="number" min="1" max="${avail}" value="${ts.qty}" inputmode="numeric" aria-label="Quantity">
            <button type="button" class="btn" data-tstep="1" aria-label="One more">+</button>
          </div>
          <div class="qty-label" style="margin-top:16px">Where are they going?</div>
          ${placeChips(ts.place, ts.needPlace)}
          <div class="row item-actions"><button type="button" class="btn out big" id="t-take"><span>Take <b class="n">${ts.qty}</b></span>${ts.place ? `<span class="sub">to ${esc(placeName(ts.place))}</span>` : ''}</button></div>`}
      ${msg ? `<div class="sheet-msg">${msg}</div>` : ''}
      ${k.person && avail > 0 && !blocked ? '<p class="scan-hint">Scan it again to add one more.</p>' : ''}`;

    const repaint = (m = '') => openToolSheet(tool, checkouts, m);
    const close = () => closeSheet();
    k.picker = {
      code: tool.code.toUpperCase(),
      onSame: () => { if (k.person && avail > 0) { ts.qty = Math.min(avail, ts.qty + 1); beep(true); repaint(); } },
      cancel: close,
    };
    sheet.querySelector('[data-cancel]').addEventListener('click', close);
    sheet.querySelectorAll('[data-sheet-person]').forEach((b) => b.addEventListener('click', () => {
      startSession(crew.find((m) => m.id === b.dataset.sheetPerson));
      repaint();
    }));
    const qtyEl = sheet.querySelector('#t-qty');
    const setQty = (v) => { ts.qty = Math.min(avail, Math.max(1, v)); qtyEl.value = ts.qty; sheet.querySelectorAll('.n').forEach((x) => (x.textContent = ts.qty)); resetIdle(); };
    qtyEl?.addEventListener('focus', () => qtyEl.select());
    qtyEl?.addEventListener('change', () => setQty(parseInt(qtyEl.value, 10) || 1));
    sheet.querySelectorAll('[data-tstep]').forEach((b) => b.addEventListener('click', () => setQty(ts.qty + Number(b.dataset.tstep))));
    bindPlaceChips(sheet, (key) => { ts.place = key; ts.needPlace = false; repaint(); });
    sheet.querySelector('#t-take')?.addEventListener('click', async () => {
      if (!ts.place) { ts.needPlace = true; beep(false); return repaint('Pick where they\'re going first.'); }
      setPlace(ts.place);
      try {
        await rpc('checkout_tool', { p_code: tool.code, p_borrower: k.person.id, p_event: k.event?.id || null, p_destination: k.event ? null : k.dest, p_qty: ts.qty });
      } catch (e) { beep(false); return repaint(esc(errMsg(e))); }
      beep(true);
      const n = ts.qty;
      closeSheet();
      show('ok', `Took ${n} × <b>${esc(tool.name)}</b> to ${esc(whereText())}. ${avail - n} of ${tool.quantity} left in.`);
      log('out', `${n} × ${tool.name} → ${k.person.name} (${whereText()})`);
      showToolPhoto(tool);
    });
    sheet.querySelectorAll('[data-ret]').forEach((b) => b.addEventListener('click', async () => {
      const c = checkouts.find((x) => String(x.id) === b.dataset.ret);
      const n = Number(b.dataset.n);
      try { await rpc('return_tool_checkout', { p_checkout: c.id, p_qty: n }); } catch (e) { beep(false); return repaint(esc(errMsg(e))); }
      beep(true);
      closeSheet();
      show('ok', `${n} × <b>${esc(tool.name)}</b> returned from ${esc(c.borrower_name)}.${c.qty > n ? ` They still have ${c.qty - n}.` : ''}`);
      log('in', `${n} × ${tool.name} returned (${c.borrower_name})`);
      askCondition(tool, n, c.borrower_name);
    }));
    sheet.querySelector('#t-take, .place.on, [data-ret], [data-sheet-person]')?.focus();
    showReservedNote(tool, sheet);
    photoUrl(tool.photo_path).then((url) => { const ph = sheet.querySelector('#pk-photo'); if (url && ph) ph.innerHTML = `<img src="${esc(url)}" alt="">`; });
    resetIdle();
  }

  // Paint: one pop-up to take a can (picked from what's on hand) or put one
  // back (size + how full), all adding up to the color's gallons.
  async function openPaintSheet(it, msg = '') {
    let ps = k.paintSheet && k.paintSheet.item.id === it.id ? k.paintSheet : null;
    if (!ps) {
      ps = { item: it, mode: 'out', qty: 1, size: 1, fill: 1, pick: null, place: placeKey() };
      ps.cans = await q(sb.from('paint_cans').select('size, fill').eq('item_id', it.id).is('removed_at', null));
    }
    const sum = paintSummary(ps.cans);
    if (ps.mode === 'out' && !sum.list.some((g) => `${g.size}|${g.fill}` === ps.pick)) ps.pick = sum.list[0] ? `${sum.list[0].size}|${sum.list[0].fill}` : null;
    const picked = sum.list.find((g) => `${g.size}|${g.fill}` === ps.pick);
    const max = ps.mode === 'out' ? (picked?.n || 1) : 99;
    ps.qty = Math.min(Math.max(1, ps.qty), max);
    const sheet = openSheet();
    k.paintSheet = ps;
    const what = ps.mode === 'out' ? (picked ? canLabel(picked.size, picked.fill) : '') : canLabel(ps.size, ps.fill);
    sheet.innerHTML = `
      <div class="sheet-head">
        <div class="sheet-photo" id="pk-photo"></div>
        <div><div class="eyebrow">Paint · ${esc(it.code)}${paintTags(it) ? ` · ${esc(paintTags(it))}` : ''}</div>
          <h3>${esc(it.name)}</h3>
          <div class="muted" style="font-size:15px"><b>${gal(sum.gallons)}</b> on hand${sum.text ? ` · ${sum.text}` : ''}</div></div>
        <button type="button" class="btn small" data-cancel>Close</button>
      </div>
      <div class="unit-pick">
        <button type="button" class="btn ${ps.mode === 'out' ? 'on primary' : ''}" data-pmode="out">Take</button>
        <button type="button" class="btn ${ps.mode === 'in' ? 'on primary' : ''}" data-pmode="in">Put back</button></div>
      ${ps.mode === 'out' ? (sum.list.length ? `
        <div class="qty-label">Which can?</div>
        <div class="place-grid">${sum.list.map((g) => `<button type="button" class="btn place ${`${g.size}|${g.fill}` === ps.pick ? 'on primary' : ''}" data-pick="${g.size}|${g.fill}">${canLabel(g.size, g.fill)} <span class="when">${g.n} on hand</span></button>`).join('')}</div>`
        : '<div class="sheet-msg">No cans of this color on hand.</div>') : `
        <div class="qty-label">Can size</div>
        <div class="place-grid">${PAINT_SIZES.map((z) => `<button type="button" class="btn place ${ps.size === z ? 'on primary' : ''}" data-psize="${z}">${z} gallon</button>`).join('')}</div>
        <div class="qty-label" style="margin-top:14px">How full is it?</div>
        <div class="place-grid">${PAINT_FILLS.map(([f, l]) => `<button type="button" class="btn place ${ps.fill === f ? 'on primary' : ''}" data-pfill="${f}">${l}</button>`).join('')}</div>`}
      ${ps.mode === 'out' && !picked ? '' : `
        <div class="qty-label" style="margin-top:14px">How many cans?</div>
        <div class="stepper">
          <button type="button" class="btn" data-pstep="-1" aria-label="One less">−</button>
          <input id="p-qty" type="number" min="1" max="${max}" value="${ps.qty}" inputmode="numeric" aria-label="Quantity">
          <button type="button" class="btn" data-pstep="1" aria-label="One more">+</button>
        </div>
        ${ps.mode === 'out' ? `<div class="qty-label" style="margin-top:14px">Where is it going?</div>${placeChips(ps.place, ps.needPlace)}` : ''}
        ${msg ? `<div class="sheet-msg">${msg}</div>` : ''}
        <div class="row item-actions"><button type="button" class="btn ${ps.mode === 'out' ? 'out' : 'in'} big" id="p-go">
          <span>${ps.mode === 'out' ? 'Take' : 'Put back'} <b class="n">${ps.qty}</b> × ${what}</span>${ps.mode === 'out' && ps.place ? `<span class="sub">to ${esc(placeName(ps.place))}</span>` : ''}</button></div>`}`;

    const repaint = (m = '') => openPaintSheet(it, m);
    k.picker = { code: it.code.toUpperCase(), onSame: () => { ps.qty = Math.min(max, ps.qty + 1); beep(true); repaint(); }, cancel: () => closeSheet() };
    sheet.querySelector('[data-cancel]').addEventListener('click', () => closeSheet());
    sheet.querySelectorAll('[data-pmode]').forEach((b) => b.addEventListener('click', () => { ps.mode = b.dataset.pmode; ps.qty = 1; repaint(); }));
    sheet.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => { ps.pick = b.dataset.pick; ps.qty = 1; repaint(); }));
    sheet.querySelectorAll('[data-psize]').forEach((b) => b.addEventListener('click', () => { ps.size = Number(b.dataset.psize); repaint(); }));
    sheet.querySelectorAll('[data-pfill]').forEach((b) => b.addEventListener('click', () => { ps.fill = Number(b.dataset.pfill); repaint(); }));
    const qtyEl = sheet.querySelector('#p-qty');
    const setQty = (v) => { ps.qty = Math.min(max, Math.max(1, v)); qtyEl.value = ps.qty; sheet.querySelectorAll('.n').forEach((x) => (x.textContent = ps.qty)); resetIdle(); };
    qtyEl?.addEventListener('focus', () => qtyEl.select());
    qtyEl?.addEventListener('change', () => setQty(parseInt(qtyEl.value, 10) || 1));
    sheet.querySelectorAll('[data-pstep]').forEach((b) => b.addEventListener('click', () => setQty(ps.qty + Number(b.dataset.pstep))));
    bindPlaceChips(sheet, (key) => { ps.place = key; ps.needPlace = false; repaint(); });
    sheet.querySelector('#p-go')?.addEventListener('click', async () => {
      if (ps.mode === 'out' && !ps.place) { ps.needPlace = true; beep(false); return repaint('Pick where it\'s going first.'); }
      const [size, fill] = ps.mode === 'out' ? ps.pick.split('|').map(Number) : [ps.size, ps.fill];
      if (ps.mode === 'out') setPlace(ps.place);
      const ev = ps.mode === 'out' ? k.event : (ps.place?.startsWith('ev:') ? events.find((e) => e.id === ps.place.slice(3)) : null);
      let res;
      try {
        res = await rpc('paint_move', { p_code: it.code, p_dir: ps.mode, p_size: size, p_fill: fill, p_qty: ps.qty, p_member: k.person.id,
          p_event: ev?.id || null, p_destination: ps.mode === 'out' && !k.event ? k.dest : null });
      } catch (e) { beep(false); return repaint(esc(errMsg(e))); }
      beep(true);
      const n = ps.qty;
      const where = ps.mode === 'out' ? ` (${placeName(ps.place)})` : '';
      closeSheet();
      show('ok', `${ps.mode === 'out' ? 'Took' : 'Put back'} ${n} × ${canLabel(size, fill)} of <b>${esc(it.name)}</b>${esc(where)}. ${gal(res.gallons)} on hand.`);
      log(ps.mode, `${n} × ${canLabel(size, fill)} ${it.name}${where} · ${k.person.name}`);
    });
    sheet.querySelector('#p-go, .place.on')?.focus();
    photoUrl(it.photo_path, 'item').then((url) => { const ph = sheet.querySelector('#pk-photo'); if (url && ph) ph.innerHTML = `<img src="${esc(url)}" alt="">`; });
    resetIdle();
  }

  // Stock: scan first, then a pop-up for how many, where, and which way.
  function paintItem(msg = '') {
    const p = k.pendingItem;
    if (!p) return closeSheet();
    const it = p.item;
    const pack = packOf(it);
    const packs = pack > 1 && p.unit === 'pack';
    const unitWord = (n) => (pack > 1 ? (packs ? (n === 1 ? 'box' : 'boxes') : (n === 1 ? 'single' : 'singles')) : '');
    const sheet = openSheet();
    sheet.innerHTML = `
      <div class="sheet-head">
        <div class="sheet-photo" id="pk-photo"></div>
        <div><div class="eyebrow">Scanned</div>
          <h3>${esc(it.name)}</h3>
          <div class="muted" style="font-size:14px"><span class="code">${esc(it.code)}</span> · ${it.quantity} on hand${esc(packNote(it))}${it.location ? ` · ${esc(it.location)}` : ''}</div></div>
        <button type="button" class="btn small" id="i-cancel">Cancel</button>
      </div>
      ${pack > 1 ? `<div class="unit-pick">
        <button type="button" class="btn ${packs ? 'on primary' : ''}" data-unit="pack">Box of ${pack}</button>
        <button type="button" class="btn ${packs ? '' : 'on primary'}" data-unit="each">Single</button></div>` : ''}
      <div class="qty-group"><div class="qty-label">How many${pack > 1 ? ` ${packs ? 'boxes' : 'singles'}` : ''}?</div><div class="stepper">
        <button type="button" class="btn" data-istep="-1" aria-label="One less">−</button>
        <input id="i-qty" type="number" min="1" value="${p.qty}" inputmode="numeric" aria-label="Quantity">
        <button type="button" class="btn" data-istep="1" aria-label="One more">+</button>
      </div></div>
      <div class="qty-label" style="margin-top:16px">Where is it going?</div>
      ${placeChips(p.place, p.needPlace)}
      ${msg ? `<div class="sheet-msg">${msg}</div>` : ''}
      <div class="row item-actions">
        <button type="button" class="btn in big" id="i-back"><span>Put back <b class="n">${p.qty}</b> <span class="u">${unitWord(p.qty)}</span></span></button>
        <button type="button" class="btn out big" id="i-take"><span>Take <b class="n">${p.qty}</b> <span class="u">${unitWord(p.qty)}</span></span>${p.place ? `<span class="sub">to ${esc(placeName(p.place))}</span>` : ''}</button>
      </div>
      <p class="scan-hint">${pack > 1 ? 'Scan the single label to add a single, or the box label to add a box.' : 'Scan it again to add one more.'}</p>`;
    const qtyEl = sheet.querySelector('#i-qty');
    // Keep the number on the buttons in step with the box.
    const showQty = () => {
      sheet.querySelectorAll('.n').forEach((n) => (n.textContent = p.qty));
      sheet.querySelectorAll('.u').forEach((u) => (u.textContent = unitWord(p.qty)));
    };
    sheet.querySelectorAll('[data-unit]').forEach((b) => b.addEventListener('click', () => {
      p.unit = b.dataset.unit;
      paintItem();
    }));
    qtyEl.addEventListener('focus', () => qtyEl.select());
    qtyEl.addEventListener('input', () => { const v = parseInt(qtyEl.value, 10); if (v >= 1) { p.qty = v; showQty(); } resetIdle(); });
    qtyEl.addEventListener('change', () => { p.qty = Math.max(1, parseInt(qtyEl.value, 10) || 1); qtyEl.value = p.qty; showQty(); });
    sheet.querySelectorAll('[data-istep]').forEach((b) => b.addEventListener('click', () => {
      p.qty = Math.max(1, p.qty + Number(b.dataset.istep));
      qtyEl.value = p.qty;
      showQty();
      resetIdle();
    }));
    bindPlaceChips(sheet, (key) => { p.place = key; p.needPlace = false; paintItem(); });
    sheet.querySelector('#i-take').addEventListener('click', () => doStock('out'));
    sheet.querySelector('#i-back').addEventListener('click', () => doStock('in'));
    sheet.querySelector('#i-cancel').addEventListener('click', () => { cancelItem(); show('info', 'Cancelled.'); });
    sheet.querySelector(p.place ? '#i-take' : '.place')?.focus();
    photoUrl(it.photo_path, 'item').then((url) => { const ph = sheet.querySelector('#pk-photo'); if (url && ph) ph.innerHTML = `<img src="${esc(url)}" alt="">`; });
    resetIdle();
  }

  function cancelItem() {
    k.pendingItem = null;
    closeSheet();
  }

  async function doStock(type) {
    const p = k.pendingItem;
    if (!p) return;
    if (type === 'out' && !p.place) { p.needPlace = true; beep(false); return paintItem('Pick where it\'s going first.'); }
    const qtyEl = document.querySelector('#i-qty');
    if (qtyEl) p.qty = Math.max(1, parseInt(qtyEl.value, 10) || p.qty);
    // Taking: remember the place for next time. Putting back: only an event matters (event returns).
    if (type === 'out') setPlace(p.place);
    const ev = p.place?.startsWith('ev:') ? events.find((e) => e.id === p.place.slice(3)) : null;
    try {
      const inPacks = packOf(p.item) > 1 && p.unit === 'pack';
      const res = await rpc('scan_item', { p_code: p.item.code, p_type: type, p_qty: p.qty, p_in_packs: inPacks, p_member: k.person.id,
        p_event: ev?.id || null, p_destination: type === 'out' && !ev ? k.dest : null });
      const it = res.item;
      const low = it.reorder_level > 0 && it.quantity <= it.reorder_level;
      const where = type === 'out' ? ` (${placeName(p.place)})` : ev ? ` (from ${ev.name})` : '';
      beep(true);
      k.pendingItem = null;
      closeSheet();
      const amount = packOf(it) > 1 ? `${p.qty} ${inPacks ? (p.qty === 1 ? 'box' : 'boxes') : (p.qty === 1 ? 'single' : 'singles')} of` : `${p.qty} ×`;
      show('ok', `${type === 'in' ? 'Put back' : 'Took'} ${amount} <b>${esc(it.name)}</b>${esc(where)}. ${it.quantity} left${esc(packNote(it))}.${low ? ' <span class="pill low">LOW — tell the office</span>' : ''}`);
      log(type, `${amount} ${it.name}${where} · ${k.person.name}`);
    } catch (e) { beep(false); paintItem(esc(errMsg(e))); }
    resetIdle();
  }

  // While a pop-up is open the scanner still works: keystrokes are collected
  // here and handed to onScan when Enter arrives.
  let sheetBuf = '';
  const sheetKeys = (e) => {
    if (!document.body.contains(scan)) return document.removeEventListener('keydown', sheetKeys, true);
    if (!sheetEl || document.querySelector('.modal-back:not(.kiosk-sheet)')) return;
    if (e.key === 'Escape') { e.preventDefault(); sheetBuf = ''; if (k.picker) k.picker.cancel(); else { cancelItem(); show('info', 'Cancelled.'); } return; }
    if (e.target.matches?.('input[type=number]') && /[0-9]/.test(e.key) && !sheetBuf) return; // typing a quantity
    if (e.key === 'Enter') {
      if (!sheetBuf) return; // Enter on the highlighted button
      e.preventDefault();
      const code = sheetBuf;
      sheetBuf = '';
      onScan(code);
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); sheetBuf += e.key; }
  };
  document.addEventListener('keydown', sheetKeys, true);

  async function onScan(scanned) {
    // A box label is the item code + "-BOX": same item, but it means a whole box.
    const boxScan = scanned.toUpperCase().endsWith(BOX_SUFFIX);
    const code = boxScan ? scanned.slice(0, -BOX_SUFFIX.length) : scanned;
    const upper = code.toUpperCase();
    resetIdle();
    // An open tool pop-up: scanning the same tool again is its shortcut; anything else closes it
    // (a name label keeps a quantity-tool pop-up open for that person).
    let reopen = null;
    if (k.picker) {
      const pk = k.picker;
      if (upper === pk.code) return pk.onSame();
      reopen = k.toolSheet;
      pk.cancel();
    }
    if (upper === CMD.DONE) {
      if (k.pendingItem) { cancelItem(); return show('info', 'Cancelled.'); }
      endSession();
      return show('ok', 'All set — thanks!');
    }
    if (upper === CMD.IN || upper === CMD.OUT) {
      if (!k.pendingItem) return show('info', 'Scan a stock item first, then Take or Put back.');
      return doStock(upper === CMD.IN ? 'in' : 'out');
    }

    let hit;
    try { hit = await rpc('lookup_code', { p_code: code }); } catch (e) { return show('err', esc(errMsg(e))); }

    if (hit.kind === 'person') {
      const m = crew.find((x) => x.id === hit.record.id);
      if (!m) { beep(false); return show('err', 'That person is inactive.'); }
      startSession(m);
      beep(true);
      if (reopen) return openToolSheet(reopen.tool, reopen.checkouts);
      if (k.pendingTool) { const t = k.pendingTool; k.pendingTool = null; return doCheckout(t); }
      return show('info', `Hi ${esc(m.name)} — scan what you're taking or returning.`);
    }

    // Each site handles its own things only.
    if (hit.kind === 'tool' && toolSiteOf(hit.record) !== TOOL_SITE) {
      beep(false);
      const where = { media: ['media gear', 'Media Gear'], events: ['Events decor', 'Events'], facilities: ['a Facilities tool', 'Facilities'] }[toolSiteOf(hit.record)];
      return show('err', `<b>${esc(hit.record.name)}</b> is ${where[0]} — sign it out on the ${where[1]} site.`);
    }
    if (hit.kind === 'item' && SITE === 'media') {
      beep(false);
      return show('err', `<b>${esc(hit.record.name)}</b> is stock — use the Facilities site.`);
    }
    if (hit.kind === 'item' && (SITE === 'events') !== (hit.record.category === 'events')) {
      beep(false);
      return show('err', `<b>${esc(hit.record.name)}</b> is ${SITE === 'events' ? 'Facilities stock — use the Facilities site' : 'event stock — use the Events site'}.`);
    }

    if (hit.kind === 'tool' && k.pendingItem) {
      beep(false);
      return paintItem(`Finish <b>${esc(k.pendingItem.item.name)}</b> first: tap Take or Put back, or Cancel.`);
    }

    if (hit.kind === 'tool' && (hit.record.quantity || 1) > 1) {
      beep(true);
      return openToolSheet(hit.record, hit.checkouts || []);
    }

    if (hit.kind === 'tool') {
      const tool = hit.record;
      const result = await (async () => {
        if (hit.checkout) return doReturn(tool, hit.checkout);
        if (!tool.active || tool.status !== 'available') { beep(false); return show('err', `${esc(tool.name)} is marked <b>${esc(tool.status)}</b> and can't go out.`); }
        if (!k.person) {
          k.pendingTool = tool;
          beep(false);
          return show('info', `Who's taking <b>${esc(tool.name)}</b>? Tap your name above.`);
        }
        return doCheckout(tool);
      })();
      showToolPhoto(tool);
      return result;
    }

    if (hit.kind === 'item') {
      if (!k.person) { beep(false); return show('err', 'Tap your name first.'); }
      const it = hit.record;
      if (!siteRole().scanStock.includes(it.category)) { beep(false); return show('err', "That isn't in your area — you can only scan your own things."); }
      if (it.category === 'paint' && !k.pendingItem) { beep(true); status.innerHTML = ''; return openPaintSheet(it); }
      if (k.pendingItem) {
        // Same item again = one more; a different item has to wait.
        if (k.pendingItem.item.id === it.id) {
          const unit = boxScan ? 'pack' : 'each';
          if (packOf(it) > 1 && k.pendingItem.unit !== unit) { k.pendingItem.unit = unit; k.pendingItem.qty = 1; } else k.pendingItem.qty += 1;
          beep(true);
          return paintItem();
        }
        beep(false);
        return paintItem(`Finish <b>${esc(k.pendingItem.item.name)}</b> first: tap Take or Put back, or Cancel.`);
      }
      beep(true);
      status.innerHTML = '';
      k.pendingItem = { item: it, qty: 1, place: placeKey(), unit: boxScan ? 'pack' : 'each' };
      return paintItem();
    }

    beep(false);
    if (hit.kind === 'hidden') return show('err', "That isn't in your area — you can only scan your own things.");
    show('err', `Unknown barcode: ${esc(code)}`);
  }

  bindScanner(scan, onScan);
  if (DEMO) {   // No scanner in the demo: tap a sample code instead.
    const tries = [['TL-0002', '12 ft ladder (tool)'], ['TL-0004', 'Drill kit (Rick has it)'], ['INV-0002', 'Paper towels (stock)'], ['INV-0007', 'AC filters (stock)']];
    app.querySelector('.scanrow').insertAdjacentHTML('afterend', `<div class="demo-try"><span>No scanner? Tap one:</span>${tries.map(([c, l]) => `<button type="button" class="chip-btn" data-try="${c}"><b>${c}</b> ${esc(l)}</button>`).join('')}</div>`);
    app.querySelectorAll('[data-try]').forEach((b) => b.addEventListener('click', () => onScan(b.dataset.try)));
  }
  app.querySelector('#cam')?.addEventListener('click', () => openCamera(async (code) => {
    await onScan(code);
    // A pop-up now needs an answer (where / how many): close the camera so it's visible.
    if (k.pendingItem || k.picker) return { close: true };
    const box = status.querySelector('.big-status');
    return { ok: !box?.classList.contains('err'), text: box?.textContent.replace(/\s+/g, ' ').trim() };
  }));
  if (SITE === 'events') bindFind();
  paintWho();
  paintLog();
  resetIdle();

  // Events: pick decor or stock by name instead of scanning; picking it works
  // exactly like scanning its barcode.
  async function bindFind() {
    const input = app.querySelector('#find');
    const out = app.querySelector('#find-results');
    let list = [];
    try {
      const [tools, items] = await Promise.all([loadSiteTools(), loadItems()]);
      list = [
        ...tools.filter((t) => t.active && !['lost', 'retired'].includes(t.status))
          .map((t) => ({ code: t.code, name: t.name, kind: 'Decor', sub: [t.category, t.location].filter(Boolean).join(' · ') })),
        ...items.filter((i) => i.active && i.category === 'events')
          .map((i) => ({ code: i.code, name: i.name, kind: 'Stock', sub: [`${i.quantity} on hand`, i.location].filter(Boolean).join(' · ') })),
      ].sort((a, b) => a.name.localeCompare(b.name));
    } catch { /* search just stays empty */ }
    const paint = () => {
      const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (!words.length) { out.innerHTML = ''; return; }
      const hits = list.filter((r) => words.every((w) => `${r.name} ${r.code} ${r.sub} ${r.kind}`.toLowerCase().includes(w))).slice(0, 8);
      out.innerHTML = hits.length
        ? hits.map((r) => `<button type="button" class="find-hit" data-code="${esc(r.code)}"><b>${esc(r.name)}</b><span>${r.kind} · ${esc(r.code)}${r.sub ? ` · ${esc(r.sub)}` : ''}</span></button>`).join('')
        : '<div class="muted find-none">Nothing matches.</div>';
    };
    input.addEventListener('input', () => { paint(); resetIdle(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); out.querySelector('.find-hit')?.click(); }
      if (e.key === 'Escape') { input.value = ''; paint(); scan.focus(); }
    });
    out.addEventListener('click', async (e) => {
      const b = e.target.closest('.find-hit');
      if (!b) return;
      input.value = ''; paint();
      await onScan(b.dataset.code);
    });
  }
}

// ---------------------------------------------------------------------------
// Events (offsite jobs)
// ---------------------------------------------------------------------------

const fmtDay = (d) => (d ? new Date(`${d}T12:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '');

function eventForm(ev = {}, locations = []) {
  return `
    <div class="row">
      <label style="flex:2;min-width:200px">Event name <input name="name" required value="${esc(ev.name)}" placeholder="County fair booth"></label>
      ${locationSelect(locations, ev.location)}
      <label>Starts <input name="starts_on" type="date" value="${esc(ev.starts_on)}"></label>
      <label>Ends <input name="ends_on" type="date" value="${esc(ev.ends_on)}"></label>
    </div>
    <label style="margin-top:10px">Notes <input name="notes" value="${esc(ev.notes)}"></label>`;
}

const eventFields = (f) => ({
  name: f.get('name').trim(), location: (f.get('location') || '').trim() || null,
  starts_on: f.get('starts_on') || null, ends_on: f.get('ends_on') || null, notes: f.get('notes').trim() || null,
});

// Facilities tasks shared with Events (0066): what Facilities is doing with us, read-only plus Updates.
async function sharedWithEvents() {
  const tasks = await q(sb.from('pm_tasks').select('*').eq('shared_events', true).eq('active', true)).catch(() => []);
  if (!tasks.length) return { html: '', bind: () => {} };
  const runs = await q(sb.from('pm_runs').select('*').in('task_id', tasks.map((t) => t.id)).in('status', ['open', 'missed', 'done']).order('due_on')).catch(() => []);
  const today = new Date().toISOString().slice(0, 10);
  const list = runs.filter((r) => r.status !== 'done' || r.due_on >= today);
  if (!list.length) return { html: '', bind: () => {} };
  const members = await loadMembers();
  const who = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const taskBy = Object.fromEntries(tasks.map((t) => [t.id, t]));
  const notes = await loadNotes(sb, 'maintenance', list.map((r) => r.id));
  const h12 = (v) => { const [h, m] = String(v).split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`; };
  const html = `<h2>With Facilities <span class="muted" style="font:400 14px var(--sans)">jobs we're doing together</span></h2>
    <div class="ev-shared">${list.map((r) => { const t = taskBy[r.task_id];
      const when = `${fmtDay(r.due_on)}${t.once_from ? `, ${h12(t.once_from)}${t.once_to ? `–${h12(t.once_to)}` : ''}` : ''}`;
      const ppl = (t.assignees || []).map((id) => who[id]).filter(Boolean);
      return `<div class="card ev-job"><div class="ev-job-top"><div><b>${esc(t.name)}</b>
          <span class="muted">${[when, t.location ? esc(t.location) : '', r.status === 'done' ? '<b style="color:var(--in)">Done ✓</b>' : r.timer_started_at ? '<b>Happening now</b>' : ''].filter(Boolean).join(' · ')}</span>
          ${ppl.length ? `<span class="muted">On it: ${ppl.map(esc).join(', ')}</span>` : ''}</div>
          ${noteButton('maintenance', r.id, (notes[r.id] || []).length)}</div>
        ${t.notes ? `<p class="muted" style="white-space:pre-line;margin:8px 0 0">${esc(t.notes)}</p>` : ''}
        ${notesList(notes[r.id], esc)}</div>`; }).join('')}</div>`;
  const bind = (root, reload) => bindNotes(root, { sb, toast, errMsg, esc, meId: state.me?.id, canDeleteAll: isOrgAdmin(), names: Object.fromEntries(list.map((r) => [`maintenance:${r.id}`, taskBy[r.task_id].name])) }, reload);
  return { html, bind };
}

async function renderEvents() {
  const [events, members, open, locations] = await Promise.all([
    q(sb.from('events').select('*').order('starts_on', { ascending: false, nullsFirst: true })),
    loadMembers(),
    q(sb.from('tool_checkouts').select('event_id').is('returned_at', null).not('event_id', 'is', null)),
    loadLocations(),
  ]);
  const crew = people(members);
  const shared = await sharedWithEvents();
  const outBy = {};
  open.forEach((c) => (outBy[c.event_id] = (outBy[c.event_id] || 0) + 1));
  const live = events.filter((e) => e.status !== 'closed');
  const closed = events.filter((e) => e.status === 'closed');
  const rows = (list) => list.map((e) => `<tr><td class="code">${esc(e.code)}</td><td><a href="#/event/${e.id}">${esc(e.name)}</a></td><td>${esc(e.location)}</td>
    <td>${fmtDay(e.starts_on)}${e.ends_on && e.ends_on !== e.starts_on ? ` – ${fmtDay(e.ends_on)}` : ''}</td><td><span class="pill ${e.status}">${e.status}</span></td>
    <td class="num">${outBy[e.id] ? `<b>${outBy[e.id]}</b> out` : ''}</td></tr>`).join('');

  app.innerHTML = `
    ${pageHead('Offsite', 'Events', 'Plan an offsite job, then pick it on the Check In / Out screen when loading the truck. Everything scanned goes on the event’s list.')}
    ${shared.html}
    <details class="card" ${live.length ? '' : 'open'} ${canManageEvents() ? '' : 'hidden'}><summary><b>New event</b></summary>
      <form id="add" style="margin-top:12px">${eventForm({}, locations)}
        <h2>Crew</h2><div class="people-pick">${crew.map((m) => `<label class="chip"><input type="checkbox" name="crew" value="${m.id}"> ${esc(m.name)}</label>`).join('')}</div>
        <div style="margin-top:12px"><button class="btn primary">Create event</button></div></form></details>
    <h2>Upcoming &amp; active</h2>
    <div class="table-wrap"><table><tr><th>Code</th><th>Event</th><th>Where</th><th>When</th><th>Status</th><th class="num">${TW.list}</th></tr>
      ${rows(live) || '<tr><td colspan="6" class="muted">No open events.</td></tr>'}</table></div>
    ${closed.length ? `<h2>Closed</h2><div class="table-wrap"><table><tr><th>Code</th><th>Event</th><th>Where</th><th>When</th><th>Status</th><th class="num">${TW.list}</th></tr>${rows(closed)}</table></div>` : ''}`;

  shared.bind(app, () => route());
  bindLocationSelects(app.querySelector('#add'));
  app.querySelector('#add').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const [ev] = await q(sb.from('events').insert(eventFields(f)).select());
      const ids = f.getAll('crew');
      if (ids.length) await q(sb.from('event_crew').insert(ids.map((member_id) => ({ event_id: ev.id, member_id }))).select());
      toast(`Created ${ev.name}`);
      location.hash = `#/event/${ev.id}`;
    } catch (err) { toast(errMsg(err), true); }
  });
}

async function renderEvent(id) {
  const [[ev], members, crewRows, checkouts, tx, tools, items, locations] = await Promise.all([
    q(sb.from('events').select('*').eq('id', id)),
    loadMembers(),
    q(sb.from('event_crew').select('member_id').eq('event_id', id)),
    q(sb.from('tool_checkouts').select('*').eq('event_id', id).order('checked_out_at')),
    q(sb.from('item_transactions').select('*').eq('event_id', id).order('created_at')),
    loadTools(),
    loadItems(),
    loadLocations(),
  ]);
  if (!ev) throw new Error('Event not found');
  const who = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const toolBy = Object.fromEntries(tools.map((t) => [t.id, t]));
  const itemBy = Object.fromEntries(items.map((i) => [i.id, i]));
  const crewIds = new Set(crewRows.map((c) => c.member_id));
  const notCrew = people(members).filter((m) => !crewIds.has(m.id));
  const stillOut = checkouts.filter((c) => !c.returned_at);
  const sumQty = (list) => list.reduce((n, c) => n + (c.qty || 1), 0);

  // Net stock per item: taken (out) vs brought back (in).
  const stock = {};
  tx.forEach((t) => {
    const s = (stock[t.item_id] ||= { taken: 0, back: 0 });
    if (t.type === 'out') s.taken += -t.qty;
    if (t.type === 'in') s.back += t.qty;
  });

  app.innerHTML = `
    <p><a href="#/events">← Events</a></p>
    <h1>${esc(ev.name)} <span class="code muted">${esc(ev.code)}</span> <span class="pill ${ev.status}">${ev.status}</span></h1>
    <p class="muted" style="margin-top:-6px">${esc(ev.location || '')}${ev.location && ev.starts_on ? ' · ' : ''}${fmtDay(ev.starts_on)}${ev.ends_on && ev.ends_on !== ev.starts_on ? ` – ${fmtDay(ev.ends_on)}` : ''}${ev.notes ? ` · ${esc(ev.notes)}` : ''}</p>
    <div class="stats">
      <div class="stat"><b>${crewIds.size}</b><span>crew</span></div>
      <div class="stat"><b>${sumQty(checkouts)}</b><span>${TW.list.toLowerCase()} sent</span></div>
      <div class="stat"><b style="color:${stillOut.length ? 'var(--out)' : 'var(--in)'}">${sumQty(stillOut)}</b><span>${TW.list.toLowerCase()} not back yet</span></div>
      <div class="stat"><b>${Object.keys(stock).length}</b><span>stock items used</span></div>
    </div>

    <h2>Crew</h2>
    <div class="card"><div class="people-pick">
      ${[...crewIds].map((mid) => `<span class="chip">${esc(who[mid])} ${ev.status !== 'closed' && canManageEvents() ? `<button class="x" data-remove="${mid}" title="Remove">×</button>` : ''}</span>`).join('') || '<span class="muted">No crew yet.</span>'}
      ${ev.status !== 'closed' && notCrew.length && canManageEvents() ? `<select id="add-crew"><option value="">+ Add person…</option>${notCrew.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>` : ''}
    </div></div>

    <h2>${TW.list}</h2>
    <div class="table-wrap"><table><tr><th>${TW_HEAD}</th><th>Signed out by</th><th>Out</th><th>Back</th><th></th></tr>
      ${checkouts.map((c) => { const t = toolBy[c.tool_id]; return `<tr class="${c.returned_at ? '' : 'overdue'}"><td><a href="#/tool/${t?.id}">${esc(t?.name)}</a>${xQty(c.qty)} <span class="code muted">${esc(t?.code)}</span></td><td>${esc(who[c.borrower_id])}</td><td>${fmtDate(c.checked_out_at)}</td>
        <td>${c.returned_at ? `${fmtDate(c.returned_at)}${c.return_condition && c.return_condition !== 'good' ? ` <span class="pill ${c.return_condition}">${c.return_condition.replace('_', ' ')}</span>` : ''}` : '<span class="pill out">NOT BACK</span>'}</td>
        <td>${c.returned_at || !canManageEvents() ? '' : `<button class="btn small bad" data-lost="${c.id}">Mark lost</button>`}</td></tr>`; }).join('')
      || `<tr><td colspan="5" class="muted">No ${TW.list.toLowerCase()} signed out to this event yet. Pick this event on the Check In/Out screen and scan.</td></tr>`}</table></div>

    <h2>Stock</h2>
    <div class="table-wrap"><table><tr><th>Item</th><th class="num">Taken</th><th class="num">Brought back</th><th class="num">Used</th></tr>
      ${Object.entries(stock).map(([iid, s]) => { const it = itemBy[iid]; return `<tr><td>${esc(it?.name)} <span class="code muted">${esc(it?.code)}</span></td><td class="num">${s.taken}</td><td class="num">${s.back}</td><td class="num"><b>${s.taken - s.back}</b></td></tr>`; }).join('')
      || '<tr><td colspan="4" class="muted">No stock scanned for this event.</td></tr>'}</table></div>

    <div class="row" style="margin-top:18px">
      ${!canManageEvents() ? '' : ev.status !== 'closed' ? '<button class="btn primary" id="close">Close event</button>' : '<button class="btn" id="reopen">Reopen event</button>'}
      <button class="btn" id="csv">Export CSV</button>
    </div>
    ${ev.status !== 'closed' && canManageEvents() ? `<details class="card" style="margin-top:16px"><summary><b>Edit event details</b></summary><form id="edit" style="margin-top:12px">${eventForm(ev, locations)}<div style="margin-top:12px"><button class="btn primary">Save</button></div></form></details>` : ''}`;

  const reload = () => route();
  app.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', async () => {
    try { await q(sb.from('event_crew').delete().eq('event_id', id).eq('member_id', b.dataset.remove).select()); reload(); } catch (e) { toast(errMsg(e), true); }
  }));
  app.querySelector('#add-crew')?.addEventListener('change', async (e) => {
    if (!e.target.value) return;
    try { await q(sb.from('event_crew').insert({ event_id: id, member_id: e.target.value }).select()); reload(); } catch (err) { toast(errMsg(err), true); }
  });
  app.querySelectorAll('[data-lost]').forEach((b) => b.addEventListener('click', async () => {
    const c = checkouts.find((x) => String(x.id) === b.dataset.lost);
    const t = toolBy[c.tool_id];
    const n = c.qty || 1;
    const partOfSet = (t?.quantity || 1) > n;
    if (!(await askConfirm(n > 1 ? `Mark ${n} × ${t?.name} as lost?` : `Mark ${t?.name} as lost?`, {
      message: partOfSet ? `The quantity of ${t?.name} goes down by ${n}.` : 'It will be taken off the available list.', ok: 'Mark lost', danger: true }))) return;
    try { await rpc('mark_checkout_lost', { p_checkout: c.id, p_note: `Not returned from ${ev.name}` }); reload(); } catch (e) { toast(errMsg(e), true); }
  }));
  app.querySelector('#close')?.addEventListener('click', async () => {
    if (stillOut.length && !(await askConfirm('Close the event anyway?', { message: `${sumQty(stillOut)} ${TW.one === 'tool' ? 'tool(s)' : TW.list.toLowerCase()} still aren't back. They'll stay signed out to the person who took them.`, ok: 'Close event' }))) return;
    try { await q(sb.from('events').update({ status: 'closed' }).eq('id', id).select()); toast('Event closed'); reload(); } catch (e) { toast(errMsg(e), true); }
  });
  app.querySelector('#reopen')?.addEventListener('click', async () => {
    try { await q(sb.from('events').update({ status: 'active' }).eq('id', id).select()); reload(); } catch (e) { toast(errMsg(e), true); }
  });
  if (app.querySelector('#edit')) bindLocationSelects(app.querySelector('#edit'));
  app.querySelector('#edit')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await q(sb.from('events').update(eventFields(new FormData(e.target))).eq('id', id).select()); toast('Saved'); reload(); } catch (err) { toast(errMsg(err), true); }
  });
  app.querySelector('#csv').addEventListener('click', () => downloadCsv(`${ev.code}-${ev.name}.csv`, [
    ...checkouts.map((c) => ({ kind: TW.one, code: toolBy[c.tool_id]?.code, name: toolBy[c.tool_id]?.name, who: who[c.borrower_id], out: fmtDate(c.checked_out_at), back: c.returned_at ? fmtDate(c.returned_at) : 'NOT BACK', qty: '', condition: c.return_condition || '' })),
    ...Object.entries(stock).map(([iid, s]) => ({ kind: 'stock', code: itemBy[iid]?.code, name: itemBy[iid]?.name, who: '', out: s.taken, back: s.back, qty: s.taken - s.back, condition: '' })),
  ]));
}

// ---------------------------------------------------------------------------
// Who has what
// ---------------------------------------------------------------------------

async function renderOut() {
  const [tools, members, allOpen, events] = await Promise.all([
    loadSiteTools(), loadMembers(), q(sb.from('tool_checkouts').select('*').is('returned_at', null).order('checked_out_at')),
    q(sb.from('events').select('id, name')),
  ]);
  const siteIds = new Set(tools.map((t) => t.id));
  const open = allOpen.filter((c) => siteIds.has(c.tool_id));
  const evName = Object.fromEntries(events.map((e) => [e.id, e.name]));
  const byId = Object.fromEntries(tools.map((t) => [t.id, t]));
  const who = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const active = tools.filter((t) => t.active);
  const counts = active.map((t) => toolCounts(t, open));
  const overdue = open.filter((c) => c.due_at && new Date(c.due_at) < new Date());
  const flagged = active.filter((t) => ['repair', 'lost'].includes(t.status));

  const groups = {};
  open.forEach((c) => (groups[who[c.borrower_id] || '?'] ||= []).push(c));

  app.innerHTML = `
    ${pageHead('Right now', 'Who has <span class="accent">what</span>')}
    <div class="stats">
      <div class="stat"><b>${counts.reduce((n, c) => n + c.qty, 0)}</b><span>${TW.many} total</span></div>
      <div class="stat"><b>${counts.reduce((n, c) => n + c.inQty, 0)}</b><span>${SITE === 'facilities' ? 'in the crib' : 'checked in'}</span></div>
      <div class="stat"><b>${open.reduce((n, c) => n + (c.qty || 1), 0)}</b><span>signed out</span></div>
      <div class="stat"><b style="color:${overdue.length ? 'var(--bad)' : 'inherit'}">${overdue.length}</b><span>overdue</span></div>
      <div class="stat"><b>${flagged.length}</b><span>repair / lost</span></div>
    </div>
    ${Object.keys(groups).sort().map((name) => `
      <h2>${esc(name)} <span class="muted">(${groups[name].reduce((n, c) => n + (c.qty || 1), 0)})</span></h2>
      <div class="table-wrap"><table><tr><th>${TW_HEAD}</th><th>Code</th><th>For</th><th>Out since</th><th>Due</th><th>Note</th></tr>
      ${groups[name].map((c) => {
        const t = byId[c.tool_id];
        const late = c.due_at && new Date(c.due_at) < new Date();
        return `<tr class="${late ? 'overdue' : ''}"><td><a href="#/tool/${t?.id}">${esc(t?.name)}</a>${xQty(c.qty)}</td><td class="code">${esc(t?.code)}</td><td>${c.event_id ? `<a href="#/event/${c.event_id}">${esc(evName[c.event_id])}</a>` : c.destination ? esc(c.destination) : '<span class="muted">shop</span>'}</td><td>${fmtDate(c.checked_out_at)} <span class="muted">(${since(c.checked_out_at)})</span></td><td>${c.due_at ? new Date(c.due_at).toLocaleDateString() : ''}${late ? ' <span class="pill overdue">OVERDUE</span>' : ''}</td><td>${esc(c.out_note)}</td></tr>`;
      }).join('')}</table></div>`).join('') || '<div class="card muted">Every tool is in.</div>'}
    ${flagged.length ? `<h2>Needs attention</h2><div class="table-wrap"><table><tr><th>${TW_HEAD}</th><th>Code</th><th>Status</th></tr>
      ${flagged.map((t) => `<tr><td><a href="#/tool/${t.id}">${esc(t.name)}</a></td><td class="code">${esc(t.code)}</td><td><span class="pill ${t.status}">${t.status}</span></td></tr>`).join('')}</table></div>` : ''}`;
}

// ---------------------------------------------------------------------------
// Stock (Facilities / Event) lists & item detail
// ---------------------------------------------------------------------------

const STOCK = {
  facilities: { title: 'Facilities <span class="accent">stock</span>', plain: 'Facilities stock', eyebrow: 'Stock room', hash: '#/items/facilities' },
  maintenance: { title: 'Maintenance <span class="accent">stock</span>', plain: 'Maintenance stock', eyebrow: 'Stock room', hash: '#/items/maintenance' },
  paint: { title: '<span class="accent">Paint</span>', plain: 'Paint', eyebrow: 'Stock room', hash: '#/items/paint' },
  events: { title: 'Event <span class="accent">stock</span>', plain: 'Event stock', eyebrow: 'Stock room', hash: '#/items/events' },
};
const stockKind = (c) => (STOCK[c] ? c : 'facilities');
// Switch between the stock areas this person can see, at the top of each stock page.
const stockTabs = (kind) => {
  const kinds = Object.keys(STOCK).filter((k) => sitePages().includes(`items/${k}`));
  return kinds.length > 1 ? `<div class="seg">${kinds.map((k) => `<a href="${STOCK[k].hash}" class="${k === kind ? 'on' : ''}">${STOCK[k].plain.replace(/ stock$/, '')}</a>`).join('')}</div>` : '';
};

// Archived stock at the bottom of a stock list: closed until opened.
function archivedStock(list, noun = 'items') {
  if (!list.length) return '';
  const rows = [...list].sort((a, b) => a.name.localeCompare(b.name));
  return `<details class="card archived-list"><summary><b>Archived (${rows.length})</b> <span class="muted">${noun} taken off this list; open one to restore it</span></summary>
    <div class="table-wrap" style="margin-top:12px"><table><tr><th>Code</th><th>Item</th><th>Location</th><th class="num">On hand</th></tr>
      ${rows.map((i) => `<tr><td class="code">${esc(i.code)}</td><td><a href="#/item/${i.id}">${esc(i.name)}</a></td><td>${esc(i.location || '')}</td><td class="num">${i.quantity}</td></tr>`).join('')}</table></div></details>`;
}

// Paint: one item per color; every can (1 or 5 gallons, full or partly used)
// counts toward that color's total gallons.
const PAINT_SIZES = [5, 1];
const SHEENS = ['Flat', 'Matte', 'Eggshell', 'Satin', 'Semi-Gloss', 'Gloss'];
const PAINT_USE = { interior: 'Interior', exterior: 'Exterior', roof: 'Roof' };
const paintTags = (i) => [i.paint_use ? PAINT_USE[i.paint_use] : '', i.sheen || ''].filter(Boolean).join(' · ');
const PAINT_FILLS = [[1, 'Full'], [0.75, '¾ full'], [0.5, '½ full'], [0.25, '¼ full']];
const canLabel = (size, fill) => `${Number(size)} gal ${Number(fill) === 1 ? 'full' : `${{ 0.75: '¾', 0.5: '½', 0.25: '¼' }[Number(fill)]} full`}`;
const gal = (n) => `${Number(Number(n).toFixed(2))} gal`;
const loadPaintCans = () => q(sb.from('paint_cans').select('item_id, size, fill').is('removed_at', null));
function paintSummary(cans) {
  const groups = {};
  cans.forEach((c) => { const k = `${Number(c.size)}|${Number(c.fill)}`; groups[k] = (groups[k] || 0) + 1; });
  const list = Object.entries(groups).map(([k, n]) => { const [size, fill] = k.split('|').map(Number); return { size, fill, n }; })
    .sort((a, b) => b.size - a.size || b.fill - a.fill);
  const gallons = cans.reduce((t, c) => t + Number(c.size) * Number(c.fill), 0);
  return { gallons, cans: cans.length, list, text: list.map((g) => `${g.n} × ${canLabel(g.size, g.fill)}`).join(' · ') };
}
// Cost is tracked for facilities and maintenance stock; categories for maintenance.
const HAS_COST = ['facilities', 'maintenance'];
const HAS_SUBCAT = ['maintenance'];
// Categories (tools, maintenance stock) are an editable list on the Categories page.
const catList = { tool: [], maintenance: [], media: [], decor: [] };
async function refreshCategories() {
  const rows = await q(sb.from('categories').select('kind, name').eq('active', true).order('name'));
  catList.tool = rows.filter((r) => r.kind === 'tool').map((r) => r.name);
  catList.maintenance = rows.filter((r) => r.kind === 'maintenance').map((r) => r.name);
  catList.media = rows.filter((r) => r.kind === 'media').map((r) => r.name);
  catList.decor = rows.filter((r) => r.kind === 'decor').map((r) => r.name);
}
const CAT_SITE = { media: 'media', decor: 'events' };
const canEditCategory = (kind) => isOrgAdmin() || (CAT_SITE[kind] ? canEditTool(CAT_SITE[kind]) : isAdmin());
const CAT_EXAMPLE = { tool: 'e.g. Power Tools', media: 'e.g. Cameras', maintenance: 'e.g. Plumbing', decor: 'e.g. Centerpieces' };
function categorySelect(kind, current, field) {
  const names = [...catList[kind]];
  if (current && !names.includes(current)) names.push(current);
  return `<select name="${field}" data-category="${kind}">
      <option value="">— None —</option>
      ${names.map((n) => `<option ${n === current ? 'selected' : ''}>${esc(n)}</option>`).join('')}
      ${canEditCategory(kind) ? '<option value="__new">+ Add new category…</option><option value="__manage">Manage categories…</option>' : ''}
    </select>`;
}
function bindCategorySelects(root) {
  root.querySelectorAll('select[data-category]').forEach((sel) => {
    let last = sel.value;
    sel.addEventListener('change', async () => {
      if (sel.value === '__manage') { sel.value = last; location.hash = '#/categories'; return; }
      if (sel.value !== '__new') { last = sel.value; return; }
      const name = await askText('New category', { placeholder: CAT_EXAMPLE[sel.dataset.category], ok: 'Add' });
      if (!name) { sel.value = last; return; }
      try { await rpc('add_category', { p_kind: sel.dataset.category, p_name: name }); } catch (err) { toast(errMsg(err), true); sel.value = last; return; }
      if (!catList[sel.dataset.category].includes(name)) catList[sel.dataset.category].push(name);
      if (![...sel.options].some((o) => o.value === name)) sel.querySelector('option[value="__new"]').insertAdjacentHTML('beforebegin', `<option>${esc(name)}</option>`);
      sel.value = name;
      last = name;
      toast(`Added category ${name}`);
    });
  });
}
const money = (n) => `$${Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// Cost is per box/pack (or per item when it isn't sold in packs).
const stockValue = (i) => (i.unit_cost == null ? 0 : (i.quantity / packOf(i)) * Number(i.unit_cost));
// Total pieces: e.g. 3 boxes × 6 rolls = 18.
// Stock is counted in single pieces; pack_size is how many make one box/pack.
const packOf = (i) => Math.max(1, i.pack_size || 1);
const boxesText = (n, pack) => {
  const b = Math.floor(n / pack);
  const r = n % pack;
  return [b ? `${b} box${b === 1 ? '' : 'es'}` : '', r ? `${b ? '+ ' : ''}${r} single${r === 1 ? '' : 's'}` : ''].filter(Boolean).join(' ') || '0 boxes';
};
const packNote = (i, n = i.quantity) => (packOf(i) > 1 ? ` (${boxesText(n, packOf(i))})` : '');
const loadLocations = () => q(sb.from('locations').select('name').eq('active', true).order('name'));

// Location dropdown shared by item and tool forms. Admins can add new ones inline.
function locationSelect(locations, current, label = 'Location') {
  const names = locations.map((l) => l.name);
  if (current && !names.includes(current)) names.push(current);
  return `<label style="flex:1;min-width:170px">${label}
    <select name="location" data-location>
      <option value="">— None —</option>
      ${names.map((n) => `<option ${n === current ? 'selected' : ''}>${esc(n)}</option>`).join('')}
      ${isAdmin() || isSiteAdmin() ? '<option value="__new">+ Add new location…</option>' : ''}${isAdmin() ? '<option value="__manage">Manage locations…</option>' : ''}
    </select></label>`;
}

function bindLocationSelects(root) {
  root.querySelectorAll('select[data-location]').forEach((sel) => {
    let last = sel.value;
    sel.addEventListener('change', async () => {
      if (sel.value === '__manage') { sel.value = last; location.hash = '#/locations'; return; }
      if (sel.value !== '__new') { last = sel.value; return; }
      const name = (await askText('New location', { placeholder: 'e.g. Shelf A3, Trailer 2', ok: 'Add' })) || '';
      if (!name) { sel.value = last; return; }
      try {
        await rpc('add_location', { p_name: name });
      } catch (err) { toast(errMsg(err), true); sel.value = last; return; }
      // Add it to every location dropdown on the page and pick it here.
      root.querySelectorAll('select[data-location]').forEach((s) => {
        if (![...s.options].some((o) => o.value === name)) {
          s.querySelector('option[value="__new"]').insertAdjacentHTML('beforebegin', `<option>${esc(name)}</option>`);
        }
      });
      sel.value = name;
      last = name;
      toast(`Added location ${name}`);
    });
  });
}

function itemForm(it = {}, locations = []) {
  const cat = it.category || 'facilities';
  return `
    <div class="row">
      <label style="flex:2;min-width:200px">Name <input name="name" required value="${esc(it.name)}"></label>
      ${locationSelect(locations, it.location)}
      ${SITE === 'events' ? '<input type="hidden" name="category" value="events">' : `<label style="width:150px">Stock type <select name="category">
        ${isAdmin() ? `<option value="facilities" ${cat === 'facilities' ? 'selected' : ''}>Facilities</option>
        <option value="maintenance" ${cat === 'maintenance' ? 'selected' : ''}>Maintenance</option>` : ''}
        <option value="paint" ${cat === 'paint' ? 'selected' : ''}>Paint</option>
        ${isOrgAdmin() && cat === 'events' ? '<option value="events" selected>Event</option>' : ''}</select></label>`}
      <label style="width:130px" data-for="facilities maintenance events" title="How many pieces one box/pack holds, e.g. 6 rolls in a box of paper towels. Leave 1 for single items.">Per box/pack <input name="pack_size" type="number" min="1" value="${it.pack_size ?? 1}"></label>
      <label style="width:120px" title="Counted in single pieces (e.g. 6 = two boxes of 3); for paint, in gallons">Reorder at <input name="reorder_level" type="number" min="0" value="${it.reorder_level ?? 0}"></label>
      ${it.id ? '' : '<label style="width:150px" data-for="facilities maintenance events" title="How many boxes/packs you have now; singles can be counted later">Starting boxes <input name="start" type="number" min="0" value="0"></label>'}
      <label style="width:140px" data-for="${HAS_COST.join(' ')}" title="What one box/pack costs (or one item, if it isn't sold in packs)">Cost ($) <input name="unit_cost" type="number" min="0" step="0.01" placeholder="per box/pack" value="${it.unit_cost ?? ''}"></label>
      <label style="flex:1;min-width:180px" data-for="${HAS_SUBCAT.join(' ')}">Category ${categorySelect('maintenance', it.subcategory, 'subcategory')}</label>
      <label style="width:150px" data-for="paint">Use <select name="paint_use"><option value="">—</option>${Object.entries(PAINT_USE).map(([v, l]) => `<option value="${v}" ${it.paint_use === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label style="width:150px" data-for="paint">Sheen <select name="sheen"><option value="">—</option>${SHEENS.map((x) => `<option ${it.sheen === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    </div>
    <label style="margin-top:12px">Description <input name="description" value="${esc(it.description)}"></label>`;
}

// Show the cost / category fields only for stock types that use them.
function bindItemForm(form) {
  const type = form.querySelector('[name="category"]');
  const sync = () => form.querySelectorAll('[data-for]').forEach((el) => { el.hidden = !el.dataset.for.split(' ').includes(type.value); });
  type.addEventListener('change', sync);
  sync();
}

const itemFields = (f) => ({
  name: f.get('name').trim(), location: f.get('location') || null, category: f.get('category'),
  reorder_level: parseInt(f.get('reorder_level'), 10) || 0, description: f.get('description').trim() || null,
  pack_size: Math.max(1, parseInt(f.get('pack_size'), 10) || 1),
  unit_cost: HAS_COST.includes(f.get('category')) && f.get('unit_cost') !== '' ? Number(f.get('unit_cost')) : null,
  subcategory: HAS_SUBCAT.includes(f.get('category')) ? f.get('subcategory') || null : null,
  sheen: f.get('category') === 'paint' ? f.get('sheen') || null : null,
  paint_use: f.get('category') === 'paint' ? f.get('paint_use') || null : null,
});

async function renderItems(category, sub) {
  const kind = stockKind(category);
  if (kind === 'paint') return sub === 'where' ? PAINTSPOTS.renderPaintSpots() : renderPaint();
  const meta = STOCK[kind];
  const [all, locations] = await Promise.all([loadItems(), loadLocations()]);
  const items = all.filter((i) => i.category === kind);
  const show = items.filter((i) => i.active);
  const low = show.filter((i) => i.reorder_level > 0 && i.quantity <= i.reorder_level);
  const total = show.reduce((s, i) => s + i.quantity, 0);
  const hasPacks = show.some((i) => (i.pack_size || 1) > 1);
  const hasCost = HAS_COST.includes(kind);
  const hasSubcat = HAS_SUBCAT.includes(kind);
  const value = show.reduce((s, i) => s + stockValue(i), 0);
  await refreshCategories();
  const subcats = [...new Set(show.map((i) => i.subcategory).filter(Boolean))].sort((a, b) => a.localeCompare(b));

  app.innerHTML = `
    ${stockTabs(kind)}
    ${pageHead(meta.eyebrow, meta.title)}
    <div class="stats">
      <div class="stat"><b>${show.length}</b><span>items</span></div>
      <div class="stat"><b>${total.toLocaleString()}</b><span>${hasPacks ? 'pieces on hand in total' : 'on hand in total'}</span></div>
      <div class="stat"><b style="color:${low.length ? 'var(--warn)' : 'inherit'}">${low.length}</b><span>at or below reorder level</span></div>
      ${hasCost ? `<div class="stat"><b>${value ? money(value) : '—'}</b><span>value on hand</span></div>` : ''}
    </div>
    ${canEditItem(kind) ? `<details class="card"><summary><b>Add ${meta.plain.toLowerCase()}</b></summary><form id="add" style="margin-top:14px">${itemForm({ category: kind }, locations)}
      <label style="margin-top:12px">Photo (optional) <input name="photo" type="file" accept="image/*"></label>
      <div style="margin-top:14px"><button class="btn primary">Add item</button></div></form></details>` : ''}
    <div class="row" style="margin-bottom:12px">
      <input id="filter" placeholder="Search name, code or location…" style="flex:1;min-width:200px">
      ${hasSubcat ? `<select id="catfilter"><option value="">All categories</option>${subcats.map((c) => `<option>${esc(c)}</option>`).join('')}${show.some((i) => !i.subcategory) ? '<option value="__none">No category</option>' : ''}</select>` : ''}
      <select id="locfilter"><option value="">All locations</option>${locations.map((l) => `<option>${esc(l.name)}</option>`).join('')}</select>
      <label class="row" style="flex-direction:row;align-items:center"><input type="checkbox" id="lowonly"> Low only</label>
      <button class="btn" id="csv">Export CSV</button>
      <button class="btn" id="sheet" title="Every ${meta.plain.toLowerCase()} label on letter paper, in alphabetical order">Print sheet</button>
    </div>
    <div class="table-wrap"><table id="tbl"></table></div>
    ${archivedStock(items.filter((i) => !i.active))}`;

  let photos = {};
  const paint = () => {
    const f = app.querySelector('#filter').value.toLowerCase();
    const loc = app.querySelector('#locfilter').value;
    const lowOnly = app.querySelector('#lowonly').checked;
    const cat = app.querySelector('#catfilter')?.value || '';
    const rows = show.filter((i) => (!f || `${i.name} ${i.code} ${i.location} ${i.description} ${i.subcategory || ''}`.toLowerCase().includes(f))
      && (!loc || i.location === loc) && (!lowOnly || low.includes(i))
      && (!cat || (cat === '__none' ? !i.subcategory : i.subcategory === cat)));
    const cols = 5 + (hasSubcat ? 1 : 0) + (hasPacks ? 2 : 0) + (hasCost ? 2 : 0);
    app.querySelector('#tbl').innerHTML = `<tr><th>Code</th><th>Item</th>${hasSubcat ? '<th>Category</th>' : ''}<th>Location</th><th class="num">On hand</th>${hasPacks ? '<th class="num">Per pack</th><th class="num">In boxes</th>' : ''}${hasCost ? '<th class="num">Cost</th><th class="num">Value</th>' : ''}<th class="num">Reorder at</th></tr>
      ${rows.map((i) => `<tr class="${low.includes(i) ? 'low' : ''}"><td class="code">${esc(i.code)}</td><td><a class="tool-name" href="#/item/${i.id}">${thumb(photos[i.photo_path])}${esc(i.name)}</a>${low.includes(i) ? ' <span class="pill low">LOW</span>' : ''}${i.label_printed_at ? '' : ' <span class="pill closed">No label</span>'}</td>${hasSubcat ? `<td>${esc(i.subcategory || '')}</td>` : ''}<td>${esc(i.location)}</td><td class="num"><b>${i.quantity}</b></td>${hasPacks ? `<td class="num">${packOf(i) > 1 ? `× ${i.pack_size}` : ''}</td><td class="num">${packOf(i) > 1 ? boxesText(i.quantity, packOf(i)) : ''}</td>` : ''}${hasCost ? `<td class="num">${i.unit_cost != null ? money(i.unit_cost) : ''}</td><td class="num">${i.unit_cost != null ? money(stockValue(i)) : ''}</td>` : ''}<td class="num">${i.reorder_level || ''}</td></tr>`).join('')
      || `<tr><td colspan="${cols}" class="muted">No ${meta.plain.toLowerCase()} yet.</td></tr>`}`;
  };
  app.querySelector('#catfilter')?.addEventListener('change', paint);
  photoUrlsFor(show.map((i) => i.photo_path), 'item').then((p) => { photos = p; if (app.querySelector('#tbl')) paint(); });
  app.querySelector('#filter').addEventListener('input', paint);
  app.querySelector('#locfilter').addEventListener('change', paint);
  app.querySelector('#lowonly').addEventListener('change', paint);
  app.querySelector('#sheet').addEventListener('click', () => {
    if (!show.length) return toast('Nothing to print yet');
    if (!window.jspdf || !window.JsBarcode) return toast('Still loading — try again in a second', true);
    openPdf(buildSheetPdf(stockSheetRows(all, kind), meta.plain.charAt(0).toUpperCase() + meta.plain.slice(1)));
  });
  app.querySelector('#csv').addEventListener('click', () => downloadCsv(`${kind}-stock.csv`, show.map((i) => ({
    code: i.code, name: i.name, ...(hasSubcat ? { category: i.subcategory || '' } : {}), location: i.location, on_hand: i.quantity, per_pack: packOf(i), in_boxes: packOf(i) > 1 ? boxesText(i.quantity, packOf(i)) : '',
    ...(hasCost ? { cost: i.unit_cost ?? '', value: i.unit_cost != null ? stockValue(i).toFixed(2) : '' } : {}), reorder_at: i.reorder_level, description: i.description,
  }))));
  const add = app.querySelector('#add');
  if (add) {
    bindLocationSelects(add);
    bindCategorySelects(add);
    bindItemForm(add);
    add.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        const [row] = await q(sb.from('items').insert(itemFields(f)).select());
        const photo = f.get('photo');
        if (photo?.size) await setPhoto('item', row, photo).catch((err) => toast(`Added ${row.name}, but the photo didn't upload: ${errMsg(err)}`, true));
        const start = parseInt(f.get('start'), 10) || 0;
        if (start > 0) await rpc('scan_item', { p_code: row.code, p_type: 'adjust', p_qty: start, p_in_packs: true, p_note: 'Starting count' });
        toast(`Added ${row.name} as ${row.code}`);
        if (row.category !== kind) location.hash = STOCK[row.category].hash; else route();
      } catch (err) { toast(errMsg(err), true); }
    });
  }
  paint();
}

async function renderPaint() {
  const meta = STOCK.paint;
  const [all, locations, cans] = await Promise.all([loadItems(), loadLocations(), loadPaintCans()]);
  await refreshCategories();
  const show = all.filter((i) => i.category === 'paint' && i.active);
  const sum = Object.fromEntries(show.map((i) => [i.id, paintSummary(cans.filter((c) => c.item_id === i.id))]));
  const low = show.filter((i) => i.reorder_level > 0 && sum[i.id].gallons <= i.reorder_level);
  const totalGal = show.reduce((t, i) => t + sum[i.id].gallons, 0);

  app.innerHTML = `
    ${stockTabs('paint')}
    ${pageHead(meta.eyebrow, meta.title, 'One entry per color. Full and used cans all count toward the color\'s gallons.')}
    <div class="seg ps-seg"><a href="#/items/paint" class="on">Cans on hand</a><a href="#/items/paint/where">Where it goes</a></div>
    <div class="stats">
      <div class="stat"><b>${show.length}</b><span>colors</span></div>
      <div class="stat"><b>${gal(totalGal)}</b><span>on hand in total</span></div>
      <div class="stat"><b>${show.reduce((t, i) => t + sum[i.id].cans, 0)}</b><span>cans</span></div>
      <div class="stat"><b style="color:${low.length ? 'var(--warn)' : 'inherit'}">${low.length}</b><span>at or below reorder level</span></div>
    </div>
    ${canEditItem('paint') ? `<details class="card"><summary><b>Add a paint color</b></summary><form id="add" style="margin-top:14px">${itemForm({ category: 'paint' }, locations)}
      <label style="margin-top:12px">Photo (optional) <input name="photo" type="file" accept="image/*"></label>
      <p class="muted" style="font-size:13px;margin:10px 0 0">Name it by color, brand and sheen (e.g. "Agreeable Gray SW 7029 · Eggshell"). After adding, enter the cans you have on its page.</p>
      <div style="margin-top:14px"><button class="btn primary">Add color</button></div></form></details>` : ''}
    <div class="row" style="margin-bottom:12px">
      <input id="filter" placeholder="Search color, code or location…" style="flex:1;min-width:200px">
      <select id="usefilter"><option value="">All uses</option>${Object.entries(PAINT_USE).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
      <select id="sheenfilter"><option value="">All sheens</option>${SHEENS.map((x) => `<option>${x}</option>`).join('')}</select>
      <label class="row" style="flex-direction:row;align-items:center"><input type="checkbox" id="lowonly"> Low only</label>
      <button class="btn" id="csv">Export CSV</button>
      <button class="btn" id="sheet" title="Every paint label on letter paper, in alphabetical order">Print sheet</button>
    </div>
    <div class="table-wrap"><table id="tbl"></table></div>
    ${archivedStock(all.filter((i) => i.category === 'paint' && !i.active), 'colors')}`;

  let photos = {};
  const paint = () => {
    const f = app.querySelector('#filter').value.toLowerCase();
    const lowOnly = app.querySelector('#lowonly').checked;
    const use = app.querySelector('#usefilter').value;
    const sheen = app.querySelector('#sheenfilter').value;
    const rows = show.filter((i) => (!f || `${i.name} ${i.code} ${i.location} ${i.description} ${i.sheen || ''}`.toLowerCase().includes(f)) && (!lowOnly || low.includes(i))
      && (!use || i.paint_use === use) && (!sheen || i.sheen === sheen));
    app.querySelector('#tbl').innerHTML = `<tr><th>Code</th><th>Color</th><th>Use</th><th>Sheen</th><th>Location</th><th class="num">Gallons</th><th>Cans</th><th class="num">Reorder at</th></tr>
      ${rows.map((i) => `<tr class="${low.includes(i) ? 'low' : ''}"><td class="code">${esc(i.code)}</td><td><a class="tool-name" href="#/item/${i.id}">${thumb(photos[i.photo_path])}${esc(i.name)}</a>${low.includes(i) ? ' <span class="pill low">LOW</span>' : ''}${i.label_printed_at ? '' : ' <span class="pill closed">No label</span>'}</td>
        <td>${i.paint_use ? PAINT_USE[i.paint_use] : ''}</td><td>${esc(i.sheen || '')}</td>
        <td>${esc(i.location)}</td><td class="num"><b>${gal(sum[i.id].gallons)}</b></td><td class="muted" style="font-size:14px">${sum[i.id].text || '—'}</td><td class="num">${i.reorder_level ? gal(i.reorder_level) : ''}</td></tr>`).join('')
      || '<tr><td colspan="8" class="muted">No paint yet.</td></tr>'}`;
  };
  photoUrlsFor(show.map((i) => i.photo_path), 'item').then((p) => { photos = p; if (app.querySelector('#tbl')) paint(); });
  app.querySelector('#filter').addEventListener('input', paint);
  app.querySelector('#lowonly').addEventListener('change', paint);
  app.querySelector('#usefilter').addEventListener('change', paint);
  app.querySelector('#sheenfilter').addEventListener('change', paint);
  app.querySelector('#csv').addEventListener('click', () => downloadCsv('paint.csv', show.map((i) => ({
    code: i.code, color: i.name, use: i.paint_use ? PAINT_USE[i.paint_use] : '', sheen: i.sheen || '', location: i.location, gallons: Number(sum[i.id].gallons.toFixed(2)), cans: sum[i.id].text, reorder_at_gallons: i.reorder_level, description: i.description,
  }))));
  app.querySelector('#sheet').addEventListener('click', () => {
    if (!show.length) return toast('Nothing to print yet');
    if (!window.jspdf || !window.JsBarcode) return toast('Still loading — try again in a second', true);
    openPdf(buildSheetPdf(stockSheetRows(all, 'paint'), 'Paint'));
  });
  const add = app.querySelector('#add');
  if (add) {
    bindLocationSelects(add);
    bindCategorySelects(add);
    bindItemForm(add);
    add.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        const [row] = await q(sb.from('items').insert(itemFields(f)).select());
        const photo = f.get('photo');
        if (photo?.size) await setPhoto('item', row, photo).catch((err) => toast(`Added ${row.name}, but the photo didn't upload: ${errMsg(err)}`, true));
        toast(`Added ${row.name} as ${row.code}`);
        location.hash = `#/item/${row.id}`;
      } catch (err) { toast(errMsg(err), true); }
    });
  }
  paint();
}

async function renderItem(id) {
  const [[it], tx, members, locations, allItems] = await Promise.all([
    q(sb.from('items').select('*').eq('id', id)),
    q(sb.from('item_transactions').select('*').eq('item_id', id).order('created_at', { ascending: false }).limit(300)),
    loadMembers(),
    loadLocations(),
    loadItems(),
  ]);
  if (!it) throw new Error('Item not found');
  await refreshCategories();
  const who = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const meta = STOCK[stockKind(it.category)];
  const photo = await photoUrl(it.photo_path, 'item');
  const isPaint = it.category === 'paint';
  const paint = isPaint ? paintSummary((await loadPaintCans()).filter((c) => c.item_id === it.id)) : null;

  app.innerHTML = `
    <p><a href="${meta.hash}">← ${meta.plain}</a></p>
    <h1>${esc(it.name)} <span class="code muted">${esc(it.code)}</span></h1>
    ${!it.active ? `<div class="archived-banner"><span><b>Archived.</b> This item doesn't show on the ${esc(meta.plain)} list or scan. Its count and history are kept.</span>
      ${canEditItem(it.category) ? '<button class="btn primary" id="restore" type="button">Restore</button>' : ''}</div>` : ''}
    ${photoBlock(it, photo, canEditItem(it.category))}
    ${isPaint ? `<div class="stats">
      <div class="stat"><b>${gal(paint.gallons)}</b><span>on hand</span></div>
      <div class="stat"><b>${paint.cans}</b><span>can${paint.cans === 1 ? '' : 's'}</span></div>
      <div class="stat"><b>${it.paint_use ? PAINT_USE[it.paint_use] : '—'}</b><span>use</span></div>
      <div class="stat"><b>${esc(it.sheen || '—')}</b><span>sheen</span></div>
      <div class="stat"><b>${it.reorder_level ? gal(it.reorder_level) : '—'}</b><span>reorder at</span></div>
      <div class="stat"><b>${esc(it.location || '—')}</b><span>location</span></div>
    </div>
    <div class="table-wrap" style="margin-bottom:16px"><table><tr><th>Can</th><th class="num">How many</th><th class="num">Gallons</th></tr>
      ${paint.list.map((g) => `<tr><td>${canLabel(g.size, g.fill)}</td><td class="num"><b>${g.n}</b></td><td class="num">${gal(g.n * g.size * g.fill)}</td></tr>`).join('')
        || '<tr><td colspan="3" class="muted">No cans on hand.</td></tr>'}</table></div>
    ${canEditItem('paint') ? `<form class="card row" id="paint-adjust" style="align-items:flex-end">
      <label>Can <select name="size">${PAINT_SIZES.map((z) => `<option value="${z}">${z} gal</option>`).join('')}</select></label>
      <label>How full <select name="fill">${PAINT_FILLS.map(([f, l]) => `<option value="${f}">${l}</option>`).join('')}</select></label>
      <label style="width:90px">How many <input name="n" type="number" min="1" value="1"></label>
      <button class="btn in" data-dir="in">Add cans</button><button class="btn" data-dir="out">Remove</button>
      <span class="muted" style="font-size:13px;flex-basis:100%">For counting and corrections. People taking or returning paint scan it on Check In / Out.</span></form>` : ''}` : `
    <div class="stats">
      <div class="stat"><b>${it.quantity}</b><span>on hand${packOf(it) > 1 ? ` (${it.pack_size} per box)` : ''}</span></div>
      ${packOf(it) > 1 ? `<div class="stat"><b>${boxesText(it.quantity, packOf(it))}</b><span>in boxes</span></div>` : ''}
      <div class="stat"><b>${it.reorder_level || '—'}</b><span>reorder at</span></div>
      <div class="stat"><b>${esc(it.location || '—')}</b><span>location</span></div>
      ${HAS_SUBCAT.includes(it.category) ? `<div class="stat"><b>${esc(it.subcategory || '—')}</b><span>category</span></div>` : ''}
      ${HAS_COST.includes(it.category) ? `<div class="stat"><b>${it.unit_cost != null ? money(it.unit_cost) : '—'}</b><span>cost${(it.pack_size || 1) > 1 ? ' per pack' : ''}</span></div>
      <div class="stat"><b>${it.unit_cost != null ? money(stockValue(it)) : '—'}</b><span>value on hand</span></div>` : ''}
    </div>`}
    <div class="row" style="margin-bottom:16px">${canAct() ? `<a class="btn" href="#/labels/${stockKind(it.category)}/${it.id}">Print label</a>` : ''}
      <span class="muted" style="align-self:center;font-size:14px">${it.label_printed_at ? `Label printed ${fmtDate(it.label_printed_at)}` : 'Label not printed yet'}</span>
      ${canEditItem(it.category) && it.active ? '<button class="btn bad" id="archive" type="button">Archive</button>' : ''}</div>
    ${canEditItem(it.category) ? `<details class="card"><summary><b>Edit item</b></summary><form id="edit" style="margin-top:14px">${itemForm(it, locations)}
      <div class="row" style="margin-top:14px"><button class="btn primary">Save</button></div></form></details>` : ''}
    <h2>History</h2>
    <div class="table-wrap"><table><tr><th>When</th><th>Type</th><th class="num">${isPaint ? 'Cans' : 'Change'}</th><th class="num">${isPaint ? 'Cans after' : 'After'}</th><th>Who</th><th>Note</th></tr>
      ${tx.map((t) => `<tr><td>${fmtDate(t.created_at)}</td><td><span class="pill ${t.type}">${t.type}</span></td><td class="num">${t.qty > 0 ? '+' : ''}${t.qty}</td><td class="num">${t.qty_after}</td><td>${esc(who[t.member_id])}</td><td>${esc(t.note)}</td></tr>`).join('')
      || '<tr><td colspan="6" class="muted">No activity yet.</td></tr>'}</table></div>`;

  bindPhotoBlock('item', it);
  app.querySelectorAll('#paint-adjust [data-dir]').forEach((b) => b.addEventListener('click', async (e) => {
    e.preventDefault();
    const f = new FormData(app.querySelector('#paint-adjust'));
    try {
      await rpc('paint_move', { p_code: it.code, p_dir: b.dataset.dir, p_size: Number(f.get('size')), p_fill: Number(f.get('fill')),
        p_qty: Math.max(1, parseInt(f.get('n'), 10) || 1), p_note: b.dataset.dir === 'in' ? 'Added' : 'Removed (count correction)' });
      toast(b.dataset.dir === 'in' ? 'Cans added' : 'Cans removed');
      route();
    } catch (err) { toast(errMsg(err), true); }
  }));
  const edit = app.querySelector('#edit');
  if (edit) {
    bindLocationSelects(edit);
    bindCategorySelects(edit);
    bindItemForm(edit);
    edit.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await q(sb.from('items').update(itemFields(new FormData(e.target))).eq('id', it.id).select());
        toast('Saved');
        route();
      } catch (err) { toast(errMsg(err), true); }
    });
  }
  app.querySelector('#archive')?.addEventListener('click', async () => {
    if (!(await askConfirm(`Archive ${it.name}?`, { message: `It moves to the Archived list at the bottom of ${meta.plain}, stops scanning, and keeps its count and history. You can restore it any time.`, ok: 'Archive', danger: true }))) return;
    try { await q(sb.from('items').update({ active: false }).eq('id', it.id).select()); toast(`Archived ${it.name}`); location.hash = meta.hash; } catch (err) { toast(errMsg(err), true); }
  });
  app.querySelector('#restore')?.addEventListener('click', async () => {
    try { await q(sb.from('items').update({ active: true }).eq('id', it.id).select()); toast(`Restored ${it.name}`); route(); } catch (err) { toast(errMsg(err), true); }
  });
}

// ---------------------------------------------------------------------------
// Tool list & tool detail
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Tool photos (private Storage bucket, viewed through short-lived signed URLs)
// ---------------------------------------------------------------------------

// Tools and stock items each have their own private bucket.
const PHOTO_KIND = { tool: { bucket: 'tool-photos', table: 'tools' }, item: { bucket: 'item-photos', table: 'items' } };
const photoUrls = new Map(); // "bucket:path" -> { url, until }

async function photoUrlsFor(paths, kind = 'tool') {
  const { bucket } = PHOTO_KIND[kind];
  const now = Date.now();
  const need = [...new Set(paths.filter((p) => p && !(photoUrls.get(`${bucket}:${p}`)?.until > now)))];
  if (need.length) {
    const { data, error } = await sb.storage.from(bucket).createSignedUrls(need, 3600);
    if (!error) data.forEach((d) => d.signedUrl && photoUrls.set(`${bucket}:${d.path}`, { url: d.signedUrl, until: now + 50 * 60e3 }));
  }
  return Object.fromEntries(paths.filter(Boolean).map((p) => [p, photoUrls.get(`${bucket}:${p}`)?.url]));
}
const photoUrl = async (path, kind = 'tool') => (path ? (await photoUrlsFor([path], kind))[path] : null);

// Phone and iPad photos are several MB; shrink to a sharp ~1280px JPEG first.
async function shrinkImage(file, max = 1280) {
  const src = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = src;
    await img.decode().catch(() => { throw new Error("That file isn't a photo this browser can read. Try a JPEG or PNG."); });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not process the photo'))), 'image/jpeg', 0.85));
  } finally {
    URL.revokeObjectURL(src);
  }
}

async function setPhoto(kind, rec, file) {
  const { bucket, table } = PHOTO_KIND[kind];
  const old = rec.photo_path;
  const path = `${rec.id}/${Date.now()}.jpg`;
  const blob = await shrinkImage(file);
  const { error } = await sb.storage.from(bucket).upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw new Error(error.message);
  await q(sb.from(table).update({ photo_path: path }).eq('id', rec.id).select());
  if (old) await sb.storage.from(bucket).remove([old]);
}

async function clearPhoto(kind, rec) {
  const { bucket, table } = PHOTO_KIND[kind];
  const old = rec.photo_path;
  await q(sb.from(table).update({ photo_path: null }).eq('id', rec.id).select());
  if (old) await sb.storage.from(bucket).remove([old]);
}

// The photo area on a tool or item page, with admin buttons to change it.
const photoBlock = (rec, url, editable = isAdmin()) => `
    <div class="tool-photo-block">
      ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener"><img class="tool-photo" src="${esc(url)}" alt="Photo of ${esc(rec.name)}"></a>`
        : `<div class="tool-photo empty">${PHOTO_ICON}<span>No photo yet</span></div>`}
      ${editable ? `<div class="row">
        <label class="btn small file-btn">${PHOTO_ICON}<span>${url ? 'Change photo' : 'Add photo'}</span><input type="file" id="photo" accept="image/*" hidden></label>
        ${rec.photo_path ? '<button class="btn small" id="photo-remove">Remove photo</button>' : ''}</div>` : ''}
    </div>`;
function bindPhotoBlock(kind, rec) {
  app.querySelector('#photo')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const label = e.target.closest('label');
    label.classList.add('busy');
    label.querySelector('span').textContent = 'Uploading…';
    try { await setPhoto(kind, rec, file); toast('Photo saved'); route(); } catch (err) { toast(errMsg(err), true); route(); }
  });
  app.querySelector('#photo-remove')?.addEventListener('click', async () => {
    if (!(await askConfirm(`Remove the photo of ${rec.name}?`, { ok: 'Remove', danger: true }))) return;
    try { await clearPhoto(kind, rec); toast('Photo removed'); route(); } catch (err) { toast(errMsg(err), true); }
  });
}
const thumb = (url) => (url ? `<img class="thumb" src="${esc(url)}" alt="">` : '<span class="thumb empty"></span>');

const PHOTO_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';

// How many of a tool are signed out / in, from its open sign-outs.
const toolCounts = (t, open) => {
  const outQty = open.filter((c) => c.tool_id === t.id && !c.returned_at).reduce((n, c) => n + (c.qty || 1), 0);
  const qty = t.quantity || 1;
  const inQty = ['lost', 'retired'].includes(t.status) ? 0 : Math.max(0, qty - outQty - (t.repair_qty || 0));
  return { qty, outQty, inQty, multi: qty > 1 };
};
const xQty = (n) => (n > 1 ? ` <span class="muted">×${n}</span>` : '');

function toolForm(t = {}, locations = []) {
  return `
    <div class="row">
      <label style="flex:2;min-width:200px">Name <input name="name" required value="${esc(t.name)}" placeholder="${{ media: 'Sony FX3', events: 'Gold charger plates' }[TOOL_SITE] || 'Hilti TE 30 hammer drill'}"></label>
      <label style="flex:1;min-width:180px">Category ${categorySelect(TW.cat, t.category, 'category')}</label>
      <label style="width:110px" title="How many you have under this one barcode (e.g. 6 hammers, 40 charger plates)">Quantity <input name="quantity" type="number" min="1" value="${t.quantity ?? 1}"></label>
      ${locationSelect(locations, t.location, 'Home location')}
      ${SHOW_VALUE ? `<label style="width:120px">Value ($) <input name="value" type="number" min="0" step="0.01" value="${t.value ?? ''}"></label>` : ''}
    </div>
    <label style="margin-top:12px">Description <input name="description" value="${esc(t.description)}"></label>`;
}

const toolFields = (f) => ({
  name: f.get('name').trim(), category: f.get('category') || null, quantity: Math.max(1, parseInt(f.get('quantity'), 10) || 1), location: f.get('location') || null,
  ...(SHOW_VALUE ? { value: f.get('value') ? Number(f.get('value')) : null } : {}), description: f.get('description').trim() || null,
});

async function renderToolList() {
  const [tools, members, open, locations] = await Promise.all([loadSiteTools(), loadMembers(), q(sb.from('tool_checkouts').select('tool_id, borrower_id, checked_out_at, qty, returned_at').is('returned_at', null)), loadLocations()]);
  const who = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const openBy = {};
  open.forEach((c) => (openBy[c.tool_id] ||= []).push(c));
  const statusCell = (t) => {
    if (isArchived(t)) return '<span class="pill closed">archived</span>';
    const n = toolCounts(t, open);
    if (!n.multi || ['lost', 'retired'].includes(t.status)) return `<span class="pill ${t.status}">${t.status}</span>`;
    return `<span class="pill ${n.inQty ? 'available' : t.status}">${n.inQty} of ${n.qty} in</span>`;
  };
  const withCell = (t) => (openBy[t.id] || []).map((c) => `${esc(who[c.borrower_id])}${xQty(c.qty)}${(t.quantity || 1) > 1 ? '' : ` <span class="muted">(${since(c.checked_out_at)})</span>`}`).join(', ');
  // Media gear: flag what came back with flat batteries or footage still on the card.
  const lastChecks = {};
  if (SITE === 'media') {
    const recent = await q(sb.from('tool_checkouts').select('tool_id, returned_at, batteries_ok, cards_offloaded').order('returned_at', { ascending: false }).limit(2000));
    recent.forEach((c) => { if (c.returned_at && !lastChecks[c.tool_id]) lastChecks[c.tool_id] = c; });
  }
  const checkPills = (t) => {
    const c = lastChecks[t.id];
    if (!c || openBy[t.id]?.length) return '';
    return `${c.batteries_ok === false ? ' <span class="pill low">Needs charging</span>' : ''}${c.cards_offloaded === false ? ' <span class="pill low">Card not offloaded</span>' : ''}`;
  };
  const current = tools.filter((t) => !isArchived(t));
  const archived = tools.filter(isArchived);
  const tab = state.toolTab === 'archived' ? 'archived' : 'current';
  const show = tab === 'archived' ? archived : current;
  const total = current.reduce((s, t) => s + Number(t.value || 0), 0);
  await refreshCategories();
  const cats = [...new Set(show.map((t) => t.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));

  app.innerHTML = `
    ${pageHead(TW.eyebrow, TW.list)}
    <div class="stats">
      <div class="stat"><b>${current.length}</b><span>${TW.many}</span></div>
      ${SHOW_VALUE ? `<div class="stat"><b>${total ? `$${total.toLocaleString(undefined, { maximumFractionDigits: 0 })}` : '—'}</b><span>total value</span></div>` : ''}
    </div>
    ${canEditTool() ? `<details class="card"><summary><b>${TW.add}</b></summary><form id="add" style="margin-top:14px">${toolForm({}, locations)}
      <label style="margin-top:12px">Photo (optional) <input name="photo" type="file" accept="image/*"></label>
      <div style="margin-top:12px"><button class="btn primary">${TW.add}</button></div></form></details>` : ''}
    <div class="seg tool-tabs" role="tablist">
      <a href="#/toollist" role="tab" data-tab="current" class="${tab === 'current' ? 'on' : ''}">In use (${current.length})</a>
      <a href="#/toollist" role="tab" data-tab="archived" class="${tab === 'archived' ? 'on' : ''}">Archived (${archived.length})</a></div>
    ${tab === 'archived' ? `<p class="muted" style="margin:0 0 10px">Archived ${TW.list.toLowerCase()} don't show on the list or scan at Check In / Out. Their history is kept. Open one to restore it.</p>` : ''}
    <div class="row" style="margin-bottom:10px"><input id="filter" placeholder="Search…" style="flex:1;min-width:200px">
      <select id="catfilter"><option value="">All categories</option>${cats.map((c) => `<option>${esc(c)}</option>`).join('')}${show.some((t) => !t.category) ? '<option value="__none">No category</option>' : ''}</select>
      <button class="btn" id="csv">Export CSV</button></div>
    <div class="table-wrap"><table id="tbl"></table></div>`;

  let photos = {};
  const paint = () => {
    const f = app.querySelector('#filter').value.toLowerCase();
    const cat = app.querySelector('#catfilter').value;
    const rows = show.filter((t) => (!f || `${t.name} ${t.code} ${t.location} ${t.category || ''}`.toLowerCase().includes(f))
      && (!cat || (cat === '__none' ? !t.category : t.category === cat)));
    app.querySelector('#tbl').innerHTML = `<tr><th>Code</th><th>${TW_HEAD}</th><th>Category</th><th>Status</th><th>With</th></tr>
      ${rows.map((t) => `<tr><td class="code">${esc(t.code)}</td><td><a class="tool-name" href="#/tool/${t.id}">${thumb(photos[t.photo_path])}${esc(t.name)}</a>${t.label_printed_at ? '' : ' <span class="pill closed">No label</span>'}${checkPills(t)}</td><td>${esc(t.category || '')}</td><td>${statusCell(t)}</td><td>${withCell(t)}</td></tr>`).join('')
      || `<tr><td colspan="5" class="muted">${tab === 'archived' ? 'Nothing archived.' : `No ${TW.list.toLowerCase()} yet.`}</td></tr>`}`;
  };
  app.querySelectorAll('.tool-tabs [data-tab]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    state.toolTab = a.dataset.tab;
    route();
  }));
  app.querySelector('#catfilter').addEventListener('change', paint);
  photoUrlsFor(show.map((t) => t.photo_path)).then((p) => { photos = p; if (app.querySelector('#tbl')) paint(); });
  app.querySelector('#filter').addEventListener('input', paint);
  app.querySelector('#csv').addEventListener('click', () => downloadCsv(`${TW.list.toLowerCase().replace(/\s+/g, '-')}${tab === 'archived' ? '-archived' : ''}.csv`, show.map((t) => ({
    code: t.code, name: t.name, category: t.category || '', quantity: t.quantity || 1, in: toolCounts(t, open).inQty, status: t.status,
    with: (openBy[t.id] || []).map((c) => `${who[c.borrower_id]}${c.qty > 1 ? ` x${c.qty}` : ''}`).join('; '), location: t.location, ...(SHOW_VALUE ? { value: t.value } : {}),
  }))));
  if (app.querySelector('#add')) { bindLocationSelects(app.querySelector('#add')); bindCategorySelects(app.querySelector('#add')); }
  app.querySelector('#add')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const f = new FormData(e.target);
      const [row] = await q(sb.from('tools').insert({ ...toolFields(f), site: TOOL_SITE }).select());
      const photo = f.get('photo');
      if (photo?.size) {
        try { await setPhoto('tool', row, photo); } catch (err) { toast(`Added ${row.name}, but the photo didn't upload: ${errMsg(err)}`, true); return route(); }
      }
      toast(`Added ${row.name} as ${row.code}`);
      route();
    } catch (err) { toast(errMsg(err), true); }
  });
  paint();
}

async function renderTool(id) {
  const [[t], hist, members, locations, allTools] = await Promise.all([
    q(sb.from('tools').select('*').eq('id', id)),
    q(sb.from('tool_checkouts').select('*').eq('tool_id', id).order('checked_out_at', { ascending: false }).limit(300)),
    loadMembers(),
    loadLocations(),
    loadTools(),
  ]);
  await refreshCategories();
  if (!t) throw new Error('Tool not found');
  const who = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const photo = await photoUrl(t.photo_path);

  app.innerHTML = `
    <p><a href="#/toollist">← ${TW.list}</a></p>
    <h1>${esc(t.name)} <span class="code muted">${esc(t.code)}</span></h1>
    ${isArchived(t) ? `<div class="archived-banner"><span><b>Archived.</b> This ${esc(TW.one)} doesn't show on the ${esc(TW.list)} list or scan at Check In / Out. Its history is kept.</span>
      ${canEditTool(toolSiteOf(t)) ? '<button class="btn primary" id="restore" type="button">Restore</button>' : ''}</div>` : ''}
    ${photoBlock(t, photo, canEditTool(toolSiteOf(t)))}
    <div class="stats">
      <div class="stat"><b>${isArchived(t) ? '<span class="pill closed">archived</span>' : `<span class="pill ${t.status}">${t.status}</span>`}</b><span>status</span></div>
      <div class="stat"><b>${esc(t.category || '—')}</b><span>category</span></div>
      ${SHOW_VALUE ? `<div class="stat"><b>${t.value ? `$${Number(t.value).toLocaleString()}` : '—'}</b><span>value</span></div>` : ''}
      ${(t.quantity || 1) > 1 ? (() => { const n = toolCounts(t, hist); return `<div class="stat"><b>${n.inQty} of ${n.qty}</b><span>in right now${n.outQty ? ` · ${n.outQty} out` : ''}${t.repair_qty ? ` · ${t.repair_qty} in repair` : ''}</span></div>`; })() : ''}
      <div class="stat"><b>${hist.length}</b><span>times signed out</span></div>
    </div>
    ${toolSiteOf(t) === 'media' ? await gearExtras(t, hist, members) : ''}
    <div class="row" style="margin-bottom:16px">${canAct() || canEditTool(toolSiteOf(t)) ? `<a class="btn" href="#/labels/tool/${t.id}">Print label</a>` : ''}
      <span class="muted" style="align-self:center;font-size:14px">${t.label_printed_at ? `Label printed ${fmtDate(t.label_printed_at)}` : 'Label not printed yet'}</span>
      ${canEditTool(toolSiteOf(t)) && !isArchived(t) && (t.status !== 'out' || (t.quantity || 1) > 1) ? `<select id="status">${['available', 'repair', 'lost'].map((s) => `<option ${s === t.status ? 'selected' : ''}>${s}</option>`).join('')}</select><button class="btn" id="set-status">Set status</button>` : ''}
      ${canEditTool(toolSiteOf(t)) && !isArchived(t) ? '<button class="btn bad" id="archive" type="button">Archive</button>' : ''}
    </div>
    ${canEditTool(toolSiteOf(t)) ? `<details class="card"><summary><b>${TW.edit}</b></summary><form id="edit" style="margin-top:14px">${toolForm(t, locations)}
      <div class="row" style="margin-top:12px"><button class="btn primary">Save</button></div></form></details>` : ''}
    <h2>Sign-out history</h2>
    <div class="table-wrap"><table><tr><th>Who</th><th>Out</th><th>Returned</th><th>Condition</th><th>Notes</th></tr>
      ${hist.map((c) => `<tr><td>${esc(who[c.borrower_id])}${xQty(c.qty)}</td><td>${fmtDate(c.checked_out_at)}</td><td>${c.returned_at ? fmtDate(c.returned_at) : '<span class="pill out">still out</span>'}</td><td>${c.return_condition ? `<span class="pill ${c.return_condition}">${c.return_condition.replace('_', ' ')}</span>` : ''}</td><td>${esc([c.out_note, c.return_note].filter(Boolean).join(' / '))}</td></tr>`).join('')
      || '<tr><td colspan="5" class="muted">Never signed out.</td></tr>'}</table></div>`;

  bindPhotoBlock('tool', t);
  bindGearExtras(t);
  app.querySelector('#set-status')?.addEventListener('click', async () => {
    try { await rpc('set_tool_status', { p_tool: t.id, p_status: app.querySelector('#status').value }); toast('Status updated'); route(); } catch (err) { toast(errMsg(err), true); }
  });
  if (app.querySelector('#edit')) { bindLocationSelects(app.querySelector('#edit')); bindCategorySelects(app.querySelector('#edit')); }
  app.querySelector('#edit')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await q(sb.from('tools').update(toolFields(new FormData(e.target))).eq('id', t.id).select()); toast('Saved'); route(); } catch (err) { toast(errMsg(err), true); }
  });
  app.querySelector('#archive')?.addEventListener('click', async () => {
    const out = hist.filter((c) => !c.returned_at).reduce((n, c) => n + (c.qty || 1), 0);
    if (out) return toast(`${out} still signed out. Return ${out > 1 ? 'them' : 'it'} before archiving.`, true);
    if (!(await askConfirm(`Archive ${t.name}?`, { message: `It moves to the Archived tab on ${TW.list}, stops scanning, and keeps its history. You can restore it any time.`, ok: 'Archive', danger: true }))) return;
    try { await q(sb.from('tools').update({ active: false }).eq('id', t.id).select()); toast(`Archived ${t.name}`); location.hash = '#/toollist'; } catch (err) { toast(errMsg(err), true); }
  });
  app.querySelector('#restore')?.addEventListener('click', async () => {
    try {
      if (!t.active) await q(sb.from('tools').update({ active: true }).eq('id', t.id).select());
      if (t.status === 'retired') await rpc('set_tool_status', { p_tool: t.id, p_status: 'available' });
      toast(`Restored ${t.name}`);
      route();
    } catch (err) { toast(errMsg(err), true); }
  });
}

// ---------------------------------------------------------------------------
// Media gear: reservations and return checks
// ---------------------------------------------------------------------------

const localDay = (d = new Date()) => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const dayLabel = (iso) => new Date(`${iso}T12:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
const dateRange = (r) => (r.starts_on === r.ends_on ? dayLabel(r.starts_on) : `${dayLabel(r.starts_on)} – ${dayLabel(r.ends_on)}`);
const canCancelRes = (r) => r.member_id === state.me?.id || r.created_by === state.me?.id || canEditTool('media');
const loadReservations = (toolId) => {
  let query = sb.from('gear_reservations').select('*').is('cancelled_at', null).gte('ends_on', localDay()).order('starts_on');
  if (toolId) query = query.eq('tool_id', toolId);
  return q(query);
};

// A form to reserve gear; pass `tool` to fix the gear, or a list to pick from.
function reserveForm(gear, members, tool = null) {
  const lead = canEditTool('media');
  return `<form class="card" id="reserve">
    <div class="row" style="align-items:flex-end">
      ${tool ? '' : `<label style="flex:2;min-width:200px">Gear <select name="tool" required><option value="">Choose…</option>${gear.map((t) => `<option value="${t.id}">${esc(t.name)}${(t.quantity || 1) > 1 ? ` (×${t.quantity})` : ''}</option>`).join('')}</select></label>`}
      <label>From <input type="date" name="start" required value="${localDay()}"></label>
      <label>To <input type="date" name="end" required value="${localDay()}"></label>
      <label style="width:90px">How many <input type="number" name="qty" min="1" value="1"></label>
      ${lead ? `<label>For <select name="member">${people(members).map((m) => `<option value="${m.id}" ${m.id === state.me.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>` : ''}
      <label style="flex:1;min-width:160px">Note <input name="note" placeholder="Shoot, event…"></label>
      <button class="btn primary">Reserve</button>
    </div></form>`;
}
function bindReserveForm(tool = null) {
  app.querySelector('#reserve')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await rpc('reserve_gear', { p_tool: tool?.id || f.get('tool'), p_member: f.get('member') || state.me.id,
        p_start: f.get('start'), p_end: f.get('end'), p_qty: Math.max(1, parseInt(f.get('qty'), 10) || 1), p_note: f.get('note') });
      toast('Reserved');
      route();
    } catch (err) { toast(errMsg(err), true); }
  });
  app.querySelectorAll('[data-cancel-res]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await askConfirm('Cancel this reservation?', { ok: 'Cancel reservation', danger: true }))) return;
    try { await rpc('cancel_reservation', { p_id: Number(b.dataset.cancelRes) }); toast('Reservation cancelled'); route(); } catch (err) { toast(errMsg(err), true); }
  }));
}
const resRows = (list, who, toolBy = null) => list.map((r) => `<tr><td>${dateRange(r)}</td>${toolBy ? `<td><a href="#/tool/${r.tool_id}">${esc(toolBy[r.tool_id]?.name)}</a></td>` : ''}
  <td>${esc(who[r.member_id])}</td><td class="num">${r.qty}</td><td>${esc(r.note)}</td>
  <td style="text-align:right">${canCancelRes(r) ? `<button class="btn small" data-cancel-res="${r.id}">Cancel</button>` : ''}</td></tr>`).join('');

// On a piece of gear's page: last return's checks, then its reservations.
async function gearExtras(t, hist, members) {
  const res = await loadReservations(t.id);
  const who = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const last = hist.find((c) => c.returned_at);
  const warns = [last?.batteries_ok === false && 'Batteries need charging', last?.cards_offloaded === false && 'Card still has footage'].filter(Boolean);
  return `${warns.length && !hist.some((c) => !c.returned_at) ? `<div class="big-status info">${warns.join(' · ')} <span class="muted" style="font-size:14px">(from the last return${last ? `, ${fmtDate(last.returned_at)}` : ''})</span></div>` : ''}
    <h2>Reservations</h2>
    <div class="table-wrap"><table><tr><th>When</th><th>For</th><th class="num">How many</th><th>Note</th><th></th></tr>
      ${resRows(res, who) || '<tr><td colspan="5" class="muted">No upcoming reservations.</td></tr>'}</table></div>
    ${mediaRole() ? reserveForm([], members, t) : ''}`;
}
function bindGearExtras(t) {
  if (toolSiteOf(t) === 'media') bindReserveForm(t);
}

async function renderReservations() {
  const [gear, members, res] = await Promise.all([loadSiteTools(), loadMembers(), loadReservations()]);
  const who = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const toolBy = Object.fromEntries(gear.map((t) => [t.id, t]));
  const mine = res.filter((r) => r.member_id === state.me.id);
  app.innerHTML = `
    ${pageHead('Media', 'Reservations', 'Book gear ahead so two shoots don\'t plan on the same camera.')}
    ${mediaRole() ? reserveForm(gear.filter((t) => t.active), members) : ''}
    ${mine.length ? `<h2>Yours</h2><div class="table-wrap"><table><tr><th>When</th><th>Gear</th><th>For</th><th class="num">How many</th><th>Note</th><th></th></tr>${resRows(mine, who, toolBy)}</table></div>` : ''}
    <h2>Everything coming up</h2>
    <div class="table-wrap"><table><tr><th>When</th><th>Gear</th><th>For</th><th class="num">How many</th><th>Note</th><th></th></tr>
      ${resRows(res, who, toolBy) || '<tr><td colspan="6" class="muted">Nothing reserved.</td></tr>'}</table></div>`;
  bindReserveForm();
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

async function renderHistory() {
  const from = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  app.innerHTML = `
    ${pageHead('Records', 'History')}
    <div class="row" style="margin-bottom:12px">
      <label>From <input type="date" id="from" value="${from}"></label>
      <label>To <input type="date" id="to" value="${new Date().toISOString().slice(0, 10)}"></label>
      <label>Show <select id="kind">${siteRole().stock.length ? '<option value="stock">Stock scans</option>' : ''}${siteRole().tools ? `<option value="tools">${TW.history}</option>` : ''}</select></label>
      <button class="btn" id="csv">Export CSV</button>
    </div>
    <div id="out">${LOADER}</div>`;

  const [items, tools, members, events] = await Promise.all([loadItems(), loadTools(), loadMembers(), q(sb.from('events').select('id, name'))]);
  const evName = Object.fromEntries(events.map((e) => [e.id, e.name]));
  const itemBy = Object.fromEntries(items.map((i) => [i.id, i]));
  const toolBy = Object.fromEntries(tools.map((t) => [t.id, t]));
  const who = Object.fromEntries(members.map((m) => [m.id, m.name]));
  let rows = [];

  const load = async () => {
    const start = new Date(`${app.querySelector('#from').value}T00:00:00`).toISOString();
    const end = new Date(`${app.querySelector('#to').value}T23:59:59`).toISOString();
    const out = app.querySelector('#out');
    if (app.querySelector('#kind').value === 'stock') {
      const tx = await q(sb.from('item_transactions').select('*').gte('created_at', start).lte('created_at', end).order('created_at', { ascending: false }).limit(2000));
      rows = tx.filter((t) => siteRole().stock.includes(itemBy[t.item_id]?.category)).map((t) => ({ when: fmtDate(t.created_at), type: t.type, code: itemBy[t.item_id]?.code, item: itemBy[t.item_id]?.name, change: t.qty, after: t.qty_after, stock: STOCK[itemBy[t.item_id]?.category]?.plain || '', who: who[t.member_id], event: evName[t.event_id] || t.destination || '', recorded_by: t.recorded_by && t.recorded_by !== t.member_id ? who[t.recorded_by] : '', note: t.note }));
      out.innerHTML = `<div class="table-wrap"><table><tr><th>When</th><th>Type</th><th>Item</th><th class="num">Change</th><th class="num">After</th><th>Who</th><th>Where</th><th>Note</th></tr>
        ${rows.map((r) => `<tr><td>${r.when}</td><td><span class="pill ${r.type}">${r.type}</span></td><td>${esc(r.item)} <span class="code muted">${esc(r.code)}</span><div class="muted" style="font-size:13px">${esc(r.stock)}</div></td><td class="num">${r.change > 0 ? '+' : ''}${r.change}</td><td class="num">${r.after}</td><td>${esc(r.who)}${r.recorded_by ? ` <span class="muted">(at ${esc(r.recorded_by)})</span>` : ''}</td><td>${esc(r.event)}</td><td>${esc(r.note)}</td></tr>`).join('')
        || '<tr><td colspan="8" class="muted">Nothing in this range.</td></tr>'}</table></div>`;
    } else {
      const co = (await q(sb.from('tool_checkouts').select('*').gte('checked_out_at', start).lte('checked_out_at', end).order('checked_out_at', { ascending: false }).limit(2000)))
        .filter((c) => toolBy[c.tool_id] && toolSiteOf(toolBy[c.tool_id]) === TOOL_SITE);
      rows = co.map((c) => ({ out: fmtDate(c.checked_out_at), code: toolBy[c.tool_id]?.code, tool: toolBy[c.tool_id]?.name, qty: c.qty || 1, who: who[c.borrower_id], event: evName[c.event_id] || c.destination || '', returned: c.returned_at ? fmtDate(c.returned_at) : 'still out', condition: c.return_condition, notes: [c.out_note, c.return_note].filter(Boolean).join(' / ') }));
      out.innerHTML = `<div class="table-wrap"><table><tr><th>Out</th><th>${TW_HEAD}</th><th>Who</th><th>Where</th><th>Returned</th><th>Condition</th><th>Notes</th></tr>
        ${rows.map((r) => `<tr><td>${r.out}</td><td>${esc(r.tool)}${xQty(r.qty)} <span class="code muted">${esc(r.code)}</span></td><td>${esc(r.who)}</td><td>${esc(r.event)}</td><td>${r.returned}</td><td>${r.condition ? `<span class="pill ${r.condition}">${r.condition.replace('_', ' ')}</span>` : ''}</td><td>${esc(r.notes)}</td></tr>`).join('')
        || '<tr><td colspan="7" class="muted">Nothing in this range.</td></tr>'}</table></div>`;
    }
  };
  ['from', 'to', 'kind'].forEach((id) => app.querySelector(`#${id}`).addEventListener('change', () => load().catch((e) => toast(errMsg(e), true))));
  app.querySelector('#csv').addEventListener('click', () => downloadCsv(`${app.querySelector('#kind').value}-history.csv`, rows));
  await load();
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

// ---- People: one list for all three sites, with access shown at a glance ----

// Facilities access, in plain words (the Kiosk choice is only for the shared iPad's own login).
const FAC_ACCESS = [
  ['none', 'No access'], ['member', 'Facilities & Maintenance'], ['maintenance', 'Maintenance manager'],
  ['custodian', 'Custodian'], ['oversight', 'View only'], ['fac_admin', 'Facilities admin'], ['admin', 'Admin (all sites)'], ['kiosk', 'Shared iPad'],
];
const FAC_HINT = {
  none: 'Can\'t use the Facilities site.', member: 'Scans tools, facilities & maintenance stock and paint.',
  maintenance: 'Scans tools, maintenance stock and paint; adds paint colors.', custodian: 'Scans facilities stock.',
  oversight: 'Sees everything, changes nothing.', fac_admin: 'Everything on the Facilities site; no Events or Media.',
  admin: 'Everything, on all three sites.', kiosk: 'The shared warehouse iPad login.',
};
const facLabel = (r) => (FAC_ACCESS.find(([k]) => k === r) || [r, r])[1];
const accessTags = (m) => {
  const tag = (site, text) => `<span class="acc acc-${site}"><b>${site === 'facilities' ? 'Facilities' : site === 'media' ? 'Media' : 'Events'}</b>${esc(text)}</span>`;
  if (m.role === 'admin') return `<span class="acc acc-admin"><b>Admin</b>All three sites</span>`;
  const tags = [
    m.role !== 'none' && tag('facilities', facLabel(m.role)),
    m.media_role && tag('media', m.media_role === 'lead' ? 'Admin' : 'Team'),
    m.events_role && tag('events', m.events_role === 'admin' ? 'Admin' : 'Team'),
  ].filter(Boolean);
  return tags.join('') || '<span class="acc acc-none">No access yet</span>';
};
// A row of tap-to-pick buttons (radio buttons underneath).
const pickRow = (name, options, cur, disabled = false) => `<div class="pick-row ${disabled ? 'disabled' : ''}">${options.map(([v, l]) =>
  `<label><input type="radio" name="${name}" value="${v}" ${v === (cur ?? '') ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;

function personForm(m = null) {
  const self = m && m.id === state.me.id;
  const isAdminRow = m?.role === 'admin';
  const org = isOrgAdmin();
  // Facilities admins can't make full admins or change Media / Events access.
  const facOpts = FAC_ACCESS.filter(([k]) => (k !== 'kiosk' || m?.role === 'kiosk') && (org || k !== 'admin'));
  const otherSite = (key, roles) => `<div class="muted access-hint">${esc(roles[m?.[key]] || 'No access')}. Only a full admin can change this.</div>`;
  if (isAdminRow && !org) return '<p class="muted">This is a full admin. Only another full admin can change them.</p>';
  const defFac = m ? m.role : (SITE === 'facilities' ? 'member' : 'none');
  return `<form class="person-form" ${m ? `data-person-form="${m.id}"` : 'id="add"'}>
    <div class="row">
      <label style="flex:1;min-width:180px">Name <input name="name" required value="${esc(m?.name)}" placeholder="First and last name"></label>
      <label style="flex:1;min-width:220px">Email to sign in <input name="email" type="email" value="${esc(m?.email)}" placeholder="Leave blank if they only use the iPad"></label>
      ${m ? `<label style="width:120px" title="The code on their printed name label">Label code <input name="code" required value="${esc(m.code)}" autocapitalize="characters"></label>` : ''}
    </div>
    <div class="access-grid">
      <div class="access-site acc-facilities"><div class="access-head">Facilities</div>
        ${pickRow('role', facOpts, defFac, self)}
        <div class="muted access-hint" data-hint>${esc(FAC_HINT[defFac] || '')}</div></div>
      <div class="access-site acc-media"><div class="access-head">Media Gear</div>
        ${isAdminRow ? '<div class="muted access-hint">Admins have full access.</div>' : !org ? otherSite('media_role', { member: 'Team', lead: 'Admin' }) : pickRow('media_role', [['', 'No access'], ['member', 'Team — sign out & reserve'], ['lead', 'Admin — full Media access']], m ? m.media_role : (SITE === 'media' ? 'member' : ''))}</div>
      <div class="access-site acc-events"><div class="access-head">Events</div>
        ${isAdminRow ? '<div class="muted access-hint">Admins have full access.</div>' : !org ? otherSite('events_role', { member: 'Team', admin: 'Admin' }) : pickRow('events_role', [['', 'No access'], ['member', 'Team — plan & run events'], ['admin', 'Admin — full Events access']], m ? m.events_role : (SITE === 'events' ? 'member' : ''))}</div>
    </div>
    ${self ? '<p class="muted" style="margin:10px 0 0">This is you, so your own Facilities access and status are locked. Ask another admin to change them.</p>' : ''}
    <div class="row" style="margin-top:14px;align-items:center">
      <button class="btn primary">${m ? 'Save' : 'Add person'}</button><button type="button" class="btn" data-cancel>Cancel</button>
      ${m && !self ? `<button type="button" class="btn ${m.active ? 'bad' : ''}" data-toggle-active style="margin-left:auto">${m.active ? 'Deactivate' : 'Reactivate'}</button>` : ''}
    </div>
  </form>`;
}

// Team admins (Media admin / Events admin) manage only their own team.
async function renderTeamPeople() {
  const key = SITE === 'media' ? 'media_role' : 'events_role';
  const roles = SITE === 'media' ? [['member', 'Team'], ['lead', 'Admin']] : [['member', 'Team'], ['admin', 'Admin']];
  const roleHint = SITE === 'media'
    ? { member: 'Signs gear out and in, makes reservations.', lead: 'Full Media access, including gear and this team list.' }
    : { member: 'Plans and runs events.', admin: 'Full Events access, including this team list.' };
  const teamName = SITE === 'media' ? 'Media team' : 'Events team';
  const members = await loadMembers();
  const team = members.filter((m) => m[key] && m.role !== 'admin');
  // Only someone who has access here and nowhere else can be renamed by a team admin.
  const onlyHere = (m) => m.role === 'none' && !(SITE === 'media' ? m.events_role : m.media_role);
  const roleTag = (m) => `<span class="acc acc-${SITE}"><b>${SITE === 'media' ? 'Media' : 'Events'}</b>${roles.find(([k]) => k === m[key])?.[1] || ''}</span>`;
  const form = (m = null) => `<form class="person-form" ${m ? `data-team-form="${m.id}"` : 'id="add"'}>
    <div class="row">
      <label style="flex:1;min-width:180px">Name <input name="name" required value="${esc(m?.name)}" ${m && !onlyHere(m) ? 'disabled' : ''}></label>
      <label style="flex:1;min-width:220px">Email to sign in <input name="email" type="email" value="${esc(m?.email)}" placeholder="Leave blank if they don't sign in" ${m && !onlyHere(m) ? 'disabled' : ''}></label>
    </div>
    ${m && !onlyHere(m) ? '<p class="muted" style="margin:8px 0 0;font-size:13px">They also use other sites, so only an admin can change their name or email.</p>' : ''}
    <div class="access-site acc-${SITE}" style="margin-top:12px"><div class="access-head">${teamName}</div>
      ${pickRow('team_role', roles, m ? m[key] : 'member', m?.id === state.me.id)}
      <div class="muted access-hint" data-hint>${esc(roleHint[m ? m[key] : 'member'])}</div></div>
    <div class="row" style="margin-top:14px;align-items:center">
      <button class="btn primary">${m ? 'Save' : `Add to ${teamName}`}</button><button type="button" class="btn" data-cancel>Cancel</button>
      ${m && m.id !== state.me.id ? `<button type="button" class="btn bad" data-remove style="margin-left:auto">Remove from team</button>` : ''}
    </div></form>`;

  app.innerHTML = `
    ${pageHead(SITES[SITE].name, `${teamName.split(' ')[0]} <span class="accent">team</span>`, `Everyone on the ${teamName} and what they can do here. You only see your team.`)}
    <div class="row" style="margin-bottom:14px;align-items:center">
      <button class="btn primary" id="add-open">+ Add someone</button>
      <input id="psearch" placeholder="Search your team…" style="flex:1;min-width:200px">
    </div>
    <div class="card" id="add-card" hidden>${form()}<p class="muted" style="font-size:13px;margin:10px 0 0">If their email is already on the list (for example someone from Facilities), they're simply added to your team.</p></div>
    <p class="muted" id="pcount"></p>
    <div class="people-list" id="plist"></div>`;

  const bindHint = (f) => f.querySelectorAll('input[name="team_role"]').forEach((r) => r.addEventListener('change', () => { f.querySelector('[data-hint]').textContent = roleHint[r.value]; }));
  const paint = () => {
    const term = app.querySelector('#psearch').value.toLowerCase();
    const rows = team.filter((m) => !term || `${m.name} ${m.email || ''}`.toLowerCase().includes(term));
    app.querySelector('#pcount').textContent = `${team.length} ${team.length === 1 ? 'person' : 'people'} on the ${teamName}.`;
    app.querySelector('#plist').innerHTML = rows.map((m) => `
      <div class="person ${m.active ? '' : 'off'}">
        <div class="person-main"><div class="person-name">${esc(m.name)}${m.id === state.me.id ? ' <span class="muted">(you)</span>' : ''}</div>
          <div class="muted person-sub">${m.email ? esc(m.email) : 'No email — can\'t sign in'}</div></div>
        <div class="person-access">${roleTag(m)}</div>
        <button class="btn small" data-edit="${m.id}">Edit</button>
      </div>
      <div class="person-edit" id="edit-${m.id}" hidden>${form(m)}</div>`).join('') || '<div class="card muted">Nobody on the team yet. Tap “Add someone”.</div>';
    app.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => { const box = app.querySelector(`#edit-${b.dataset.edit}`); box.hidden = !box.hidden; }));
    app.querySelectorAll('form[data-team-form]').forEach((f) => {
      const m = team.find((x) => x.id === f.dataset.teamForm);
      bindHint(f);
      f.querySelector('[data-cancel]').addEventListener('click', () => { f.reset(); f.closest('.person-edit').hidden = true; });
      f.querySelector('[data-remove]')?.addEventListener('click', async () => {
        if (!(await askConfirm(`Remove ${m.name} from the ${teamName}?`, { message: 'They lose access to this site. Their history stays.', ok: 'Remove', danger: true }))) return;
        try { await rpc('team_update_person', { p_site: SITE, p_id: m.id, p_role: null }); toast('Removed from the team'); route(); } catch (err) { toast(errMsg(err), true); }
      });
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const d = new FormData(f);
        try {
          await rpc('team_update_person', { p_site: SITE, p_id: m.id, p_role: d.get('team_role') || m[key],
            p_name: onlyHere(m) ? d.get('name') : null, p_email: onlyHere(m) ? d.get('email') : null });
          toast('Saved');
          route();
        } catch (err) { toast(/unique|duplicate/i.test(errMsg(err)) ? 'Someone else already uses that email.' : errMsg(err), true); }
      });
    });
  };
  const add = app.querySelector('#add');
  bindHint(add);
  app.querySelector('#add-open').addEventListener('click', () => { const c = app.querySelector('#add-card'); c.hidden = !c.hidden; if (!c.hidden) add.querySelector('[name=name]').focus(); });
  add.querySelector('[data-cancel]').addEventListener('click', () => { add.reset(); app.querySelector('#add-card').hidden = true; });
  add.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = new FormData(add);
    try {
      await rpc('team_add_person', { p_site: SITE, p_name: d.get('name'), p_email: d.get('email'), p_role: d.get('team_role') });
      toast(`Added to the ${teamName}${d.get('email') ? ' — they can create their account with that email' : ''}`);
      route();
    } catch (err) { toast(errMsg(err), true); }
  });
  app.querySelector('#psearch').addEventListener('input', paint);
  paint();
}

async function renderPeople() {
  if (!isAdmin()) return renderTeamPeople();
  const [members, actRows] = await Promise.all([loadMembers(), rpc('people_activity').catch(() => [])]);
  const act = Object.fromEntries((actRows || []).map((a) => [a.member_id, a]));
  const QUIET_DAYS = 3;
  const daysSince = (ts) => (ts ? (Date.now() - Date.parse(ts)) / 86400000 : Infinity);
  const canLogIn = (m) => m.active && !!m.email && m.role !== 'kiosk';
  const quiet = (m) => canLogIn(m) && m.role !== 'none' && m.id !== state.me.id && daysSince(act[m.id]?.last_action_at) > QUIET_DAYS;
  const filters = [
    ['all', 'Everyone', (m) => m.active],
    ['facilities', 'Facilities', (m) => m.active && m.role !== 'none'],
    ['media', 'Media', (m) => m.active && (m.role === 'admin' || !!m.media_role)],
    ['events', 'Events', (m) => m.active && (m.role === 'admin' || !!m.events_role)],
    ['admin', 'Admins', (m) => m.active && ['admin', 'fac_admin'].includes(m.role)],
    ['quiet', 'Not using the app', quiet],
    ['nologin', 'Can\'t sign in', (m) => m.active && !m.email],
    ['off', 'Deactivated', (m) => !m.active],
  ];
  let filter = 'all';
  app.innerHTML = `
    ${pageHead('Team', 'People', isOrgAdmin() ? 'One list for Facilities, Media Gear and Events. Each person\'s tags show where they have access.' : 'Everyone on the list. You can add people and set their Facilities access; Media and Events access is set by a full admin.')}
    <div class="row" style="margin-bottom:14px;align-items:center">
      <button class="btn primary big-add" id="add-open">+ Add person</button>
      <input id="psearch" placeholder="Search names or emails…" style="flex:1;min-width:200px">
      <a class="btn" href="#/labels/people">Print name labels</a>
    </div>
    <div class="card" id="add-card" hidden>${personForm()}</div>
    <div class="seg" id="pfilters"></div>
    <div class="people-list" id="plist"></div>`;

  const paint = () => {
    const f = filters.find(([k]) => k === filter);
    const term = app.querySelector('#psearch').value.toLowerCase();
    app.querySelector('#pfilters').innerHTML = filters.map(([k, l, fn]) => `<a href="#" data-f="${k}" class="${k === filter ? 'on' : ''}">${l} <span class="muted">${members.filter(fn).length}</span></a>`).join('');
    const rows = members.filter(f[2]).filter((m) => !term || `${m.name} ${m.email || ''}`.toLowerCase().includes(term));
    app.querySelector('#plist').innerHTML = rows.map((m) => `
      <div class="person ${m.active ? '' : 'off'}" id="p-${m.id}">
        <div class="person-main">
          <div class="person-name">${esc(m.name)}${m.id === state.me.id ? ' <span class="muted">(you)</span>' : ''}${m.active ? '' : ' <span class="pill closed">Deactivated</span>'}</div>
          <div class="muted person-sub">${m.email ? esc(m.email) : 'No email — uses the iPad by tapping their name'} · <span class="code">${esc(m.code)}</span></div>
          ${canLogIn(m) ? activityLine(m) : ''}
        </div>
        <div class="person-access">${accessTags(m)}</div>
        ${canLogIn(m) && m.id !== state.me.id ? `<button class="btn small" data-nudge="${m.id}" title="Send ${esc(m.name)} a reminder to use the app">Nudge</button>` : ''}
        <button class="btn small" data-edit="${m.id}">Edit</button>
      </div>
      <div class="person-edit" id="edit-${m.id}" hidden>${personForm(m)}</div>`).join('') || '<div class="card muted">Nobody here.</div>';
    app.querySelectorAll('[data-f]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); filter = a.dataset.f; paint(); }));
    app.querySelectorAll('[data-nudge]').forEach((b) => b.addEventListener('click', () => nudge(members.find((x) => x.id === b.dataset.nudge), b)));
    app.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
      const box = app.querySelector(`#edit-${b.dataset.edit}`);
      box.hidden = !box.hidden;
      if (!box.hidden) box.querySelector('input[name="name"]')?.focus();
    }));
    app.querySelectorAll('form[data-person-form]').forEach(bindEdit);
  };

  function ago(ts) {
    if (!ts) return 'never';
    const min = (Date.now() - Date.parse(ts)) / 60000;
    if (min < 5) return 'now';
    if (min < 60) return `${Math.round(min)} min ago`;
    if (min < 60 * 24) return `${Math.round(min / 60)} h ago`;
    const d = Math.round(min / 1440);
    return d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  function activityLine(m) {
    const a = act[m.id] || {};
    // One short line: never opened it / online now / last opened..., then whether phone alerts are on.
    const seen = !a.last_seen_at && !a.last_action_at ? '<b>Hasn’t opened the app yet</b>'
      : a.last_seen_at && daysSince(a.last_seen_at) < 5 / 1440 ? '<b class="on">Online now</b>'
      : `Last opened <b>${ago(a.last_seen_at || a.last_action_at)}</b>`;
    return `<div class="person-act ${m.role !== 'none' && daysSince(a.last_action_at) > QUIET_DAYS ? 'stale' : ''}">${seen}${a.has_push ? '' : ' · <span title="They haven\'t turned on phone alerts">phone alerts off</span>'}</div>`;
  }
  async function nudge(m, btn) {
    const first = m.name.split(' ')[0];
    const note = await askText(`Nudge ${first}?`, {
      message: `${first} gets ${act[m.id]?.has_push ? 'a phone alert' : 'an alert in the app (they haven’t turned on phone alerts)'}. Leave the box empty for the standard reminder, or type your own.`,
      placeholder: 'Please open the Facilities app and keep your list up to date…', ok: 'Send nudge', required: false,
    });
    if (note === null) return;
    btn.disabled = true;
    try {
      const res = await rpc('nudge_member', { p_member: m.id, p_note: note || null });
      toast(res?.has_push ? `Nudge sent to ${first}’s phone` : `Nudge sent. ${first} will see it next time they open the app`);
      btn.textContent = 'Nudged';
    } catch (err) { toast(errMsg(err), true); btn.disabled = false; }
  }

  // Show what the chosen Facilities access means.
  const bindHints = (form) => form.querySelectorAll('input[name="role"]').forEach((r) => r.addEventListener('change', () => {
    const h = form.querySelector('[data-hint]');
    if (h) h.textContent = FAC_HINT[r.value] || '';
  }));
  // Only the access rows on the form (Facilities admins don't get the Media / Events rows).
  const accessOf = (f) => Object.fromEntries(['media_role', 'events_role'].filter((k) => f.has(k) || isOrgAdmin()).map((k) => [k, f.get(k) || null]));

  function bindEdit(form) {
    const m = members.find((x) => x.id === form.dataset.personForm);
    bindHints(form);
    form.querySelector('[data-cancel]').addEventListener('click', () => { form.reset(); form.closest('.person-edit').hidden = true; });
    form.querySelector('[data-toggle-active]')?.addEventListener('click', async () => {
      if (m.active && !(await askConfirm(`Deactivate ${m.name}?`, { message: 'They won\'t be able to sign in or be picked at the iPad. Their history stays.', ok: 'Deactivate', danger: true }))) return;
      try { await q(sb.from('team_members').update({ active: !m.active }).eq('id', m.id).select()); toast(m.active ? 'Deactivated' : 'Reactivated'); route(); } catch (err) { toast(errMsg(err), true); }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const patch = { name: f.get('name').trim(), email: f.get('email').trim().toLowerCase() || null, code: f.get('code').trim().toUpperCase() };
      if (!patch.name) return toast('Name is required', true);
      if (!patch.code) return toast('Label code is required', true);
      if (/^(FAC|MNT|PNT|EVS|TL|MED|CMD)-/.test(patch.code)) return toast('That label code looks like an item, tool or command code. Use something like P-012.', true);
      if (m.role !== 'admin') Object.assign(patch, accessOf(f));
      if (m.id !== state.me.id) patch.role = f.get('role');
      else if (patch.email !== m.email && !(await askConfirm('Change your sign-in email?', { message: `You sign in with ${m.email}. After this you'll need to sign in with ${patch.email || 'no email (you would be locked out)'}.`, ok: 'Change it' }))) return;
      // A new code means the old printed label no longer scans.
      if (patch.code !== m.code) patch.label_printed_at = null;
      try {
        await q(sb.from('team_members').update(patch).eq('id', m.id).select());
        toast('Saved');
        route();
      } catch (err) {
        const msg = errMsg(err);
        toast(/duplicate|unique/i.test(msg) ? (/email/i.test(msg) ? 'Someone else already uses that email.' : 'Someone else already has that label code.') : msg, true);
      }
    });
  }

  const add = app.querySelector('#add');
  bindHints(add);
  app.querySelector('#add-open').addEventListener('click', () => {
    const card = app.querySelector('#add-card');
    card.hidden = !card.hidden;
    if (!card.hidden) add.querySelector('input[name="name"]').focus();
  });
  add.querySelector('[data-cancel]').addEventListener('click', () => { add.reset(); app.querySelector('#add-card').hidden = true; });
  add.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(add);
    const row = { name: f.get('name').trim(), email: f.get('email').trim().toLowerCase() || null, role: f.get('role'), ...accessOf(f) };
    if (row.role === 'admin') { row.media_role = null; row.events_role = null; }
    if (row.role === 'none' && !row.media_role && !row.events_role
      && !(await askConfirm(`Add ${row.name} with no access?`, { message: 'They\'ll be on the list (and can be picked at the iPad) but can\'t use any site yet.', ok: 'Add anyway' }))) return;
    try {
      await q(sb.from('team_members').insert(row).select());
      toast(`Added ${row.name}${row.email ? ' — they can now create their account with that email' : ''}`);
      route();
    } catch (err) {
      const msg = errMsg(err);
      toast(/duplicate|unique/i.test(msg) ? 'Someone else already uses that email.' : msg, true);
    }
  });
  app.querySelector('#psearch').addEventListener('input', paint);
  paint();
}

// ---------------------------------------------------------------------------
// Locations (shared list for storage spots and where things go)
// ---------------------------------------------------------------------------

async function renderLocations() {
  const [locations, items, tools] = await Promise.all([
    loadLocations(),
    q(sb.from('items').select('location').eq('active', true)),
    q(sb.from('tools').select('location').eq('active', true)),
  ]);
  const count = (rows, name) => rows.filter((r) => r.location === name).length;

  app.innerHTML = `
    ${pageHead('Settings', 'Locations', 'Shelves, rooms and places used for storing stock and tools, and on Check In / Out for where things are going.')}
    ${isAdmin() ? `<div class="card"><form id="add" class="row">
      <label style="flex:1;min-width:220px">New location <input name="name" required placeholder="e.g. Janitor closet, Youth Room, Trailer 2"></label>
      <button class="btn primary">Add location</button></form></div>` : ''}
    <div class="table-wrap"><table><tr><th>Location</th><th class="num">Stock items</th><th class="num">Tools</th><th></th></tr>
      ${locations.map((l) => `<tr><td><b>${esc(l.name)}</b></td><td class="num">${count(items, l.name) || ''}</td><td class="num">${count(tools, l.name) || ''}</td>
        <td style="text-align:right;white-space:nowrap">${isAdmin() ? `<button class="btn small" data-rename="${esc(l.name)}">Rename</button>
          <button class="btn small bad" data-remove="${esc(l.name)}">Delete</button>` : ''}</td></tr>`).join('')
      || '<tr><td colspan="4" class="muted">No locations yet.</td></tr>'}</table></div>
    <p class="muted" style="font-size:14px;margin-top:12px">Renaming updates every item and tool stored there. Deleting removes it from all lists; history that mentions it keeps the name.</p>`;

  app.querySelector('#add')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await rpc('add_location', { p_name: new FormData(e.target).get('name') }); toast('Location added'); route(); } catch (err) { toast(errMsg(err), true); }
  });
  app.querySelectorAll('[data-rename]').forEach((b) => b.addEventListener('click', async () => {
    const old = b.dataset.rename;
    const name = (await askText(`Rename "${old}"`, { value: old, ok: 'Rename' })) || '';
    if (!name || name === old) return;
    if (locations.some((l) => l.name === name)) return toast(`There's already a location called ${name}`, true);
    try { await q(sb.from('locations').update({ name }).eq('name', old).select()); toast('Renamed'); route(); } catch (err) { toast(errMsg(err), true); }
  }));
  app.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', async () => {
    const name = b.dataset.remove;
    const n = count(items, name) + count(tools, name);
    if (!(await askConfirm(`Delete "${name}"?`, { message: n ? `${n} item${n === 1 ? '' : 's'}/tool${n === 1 ? '' : 's'} stored there will be left with no location.` : '', ok: 'Delete', danger: true }))) return;
    try { await rpc('remove_location', { p_name: name }); toast(`Deleted ${name}`); route(); } catch (err) { toast(errMsg(err), true); }
  }));
}

async function renderCategories() {
  const [tools, items] = await Promise.all([
    q(sb.from('tools').select('category, site').eq('active', true)),
    q(sb.from('items').select('subcategory').eq('active', true).eq('category', 'maintenance')),
  ]);
  await refreshCategories();
  const used = { tool: tools.filter((t) => toolSiteOf(t) === 'facilities').map((t) => t.category),
    media: tools.filter((t) => toolSiteOf(t) === 'media').map((t) => t.category),
    decor: tools.filter((t) => toolSiteOf(t) === 'events').map((t) => t.category), maintenance: items.map((i) => i.subcategory) };
  const count = (kind, name) => used[kind].filter((c) => c === name).length;
  const section = (kind, title, what) => `
    <h2>${title}</h2>
    <form class="card row" data-add="${kind}" style="margin-bottom:12px">
      <label style="flex:1;min-width:220px">New ${title.toLowerCase().replace(/ies$/, 'y')} <input name="name" required placeholder="${CAT_EXAMPLE[kind]}"></label>
      <button class="btn primary">Add</button></form>
    <div class="table-wrap"><table><tr><th>Category</th><th class="num">${what}</th><th></th></tr>
      ${catList[kind].map((n) => `<tr><td><b>${esc(n)}</b></td><td class="num">${count(kind, n) || ''}</td>
        <td style="text-align:right;white-space:nowrap"><button class="btn small" data-rename="${kind}" data-name="${esc(n)}">Rename</button>
          <button class="btn small bad" data-remove="${kind}" data-name="${esc(n)}">Delete</button></td></tr>`).join('')
      || '<tr><td colspan="3" class="muted">No categories yet.</td></tr>'}</table></div>`;

  app.innerHTML = `
    ${pageHead('Settings', 'Categories', SITE === 'facilities' ? 'The category lists for tools and maintenance stock.' : `The category list for ${TW.list.toLowerCase()}.`)}
    ${SITE === 'media' ? section('media', 'Gear categories', 'Gear') : SITE === 'events' ? section('decor', 'Decor categories', 'Decor') : `${section('tool', 'Tool categories', 'Tools')}
    ${section('maintenance', 'Maintenance categories', 'Items')}`}
    <p class="muted" style="font-size:14px;margin-top:12px">Renaming updates every tool or item in that category (renaming to an existing name merges them). Deleting takes it off the list and leaves those tools or items with no category.</p>`;

  app.querySelectorAll('[data-add]').forEach((f) => f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await rpc('add_category', { p_kind: f.dataset.add, p_name: new FormData(f).get('name') }); toast('Category added'); route(); } catch (err) { toast(errMsg(err), true); }
  }));
  app.querySelectorAll('[data-rename]').forEach((b) => b.addEventListener('click', async () => {
    const kind = b.dataset.rename;
    const old = b.dataset.name;
    const name = await askText(`Rename "${old}"`, { value: old, ok: 'Rename' });
    if (!name || name === old) return;
    const merge = catList[kind].includes(name);
    if (merge && !(await askConfirm(`Merge "${old}" into "${name}"?`, { message: `There's already a category called ${name}. Everything in ${old} will move to it.`, ok: 'Merge' }))) return;
    try { await rpc('rename_category', { p_kind: kind, p_old: old, p_new: name }); toast(merge ? 'Merged' : 'Renamed'); route(); } catch (err) { toast(errMsg(err), true); }
  }));
  app.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', async () => {
    const kind = b.dataset.remove;
    const name = b.dataset.name;
    const n = count(kind, name);
    const thing = { tool: 'tool', media: 'piece of gear', maintenance: 'item' }[kind];
    if (!(await askConfirm(`Delete "${name}"?`, { message: n ? `${n} ${thing}${n === 1 ? '' : 's'} in it will be left with no category.` : '', ok: 'Delete', danger: true }))) return;
    try { await rpc('remove_category', { p_kind: kind, p_name: name }); toast(`Deleted ${name}`); route(); } catch (err) { toast(errMsg(err), true); }
  }));
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

// Build a PDF whose pages are exactly the label size, with the barcode drawn
// as vector bars. Browsers (iPad Safari especially) ignore CSS page sizes and
// print on letter paper, which feeds a foot of label tape; a PDF's page size
// is always respected.
// Draw a Code 128 barcode as filled rectangles inside the given box.
function pdfBarcode(pdf, code, x, y, bw, bh) {
  const enc = {};
  window.JsBarcode(enc, code, { format: 'CODE128' });
  const bits = enc.encodings.map((e) => e.data).join('');
  const quiet = 10; // modules of blank space each side, so scanners lock on
  const module = bw / (bits.length + quiet * 2);
  const textH = Math.min(0.16, bh * 0.22);
  const barH = bh - textH - 0.02;
  let i = 0;
  while (i < bits.length) {
    if (bits[i] === '1') {
      let run = 1;
      while (bits[i + run] === '1') run++;
      pdf.rect(x + (quiet + i) * module, y, run * module, barH, 'F');
      i += run;
    } else {
      i++;
    }
  }
  pdf.setFont('courier', 'normal');
  pdf.setFontSize(Math.max(6, Math.min(bh > 1.5 ? 16 : 11, textH * 72 * 0.85)));
  pdf.text(code, x + bw / 2, y + bh - 0.01, { align: 'center', baseline: 'bottom' });
}

// Fit a name into at most two lines by shrinking the font if needed.
function pdfName(pdf, name, sub, x, y, cw, ch, align) {
  let fs = Math.min(ch > 1.5 ? 26 : 13, Math.max(7, ch * 72 * 0.34));
  let lines;
  pdf.setFont('helvetica', 'bold');
  for (; fs >= 6; fs -= 0.5) {
    pdf.setFontSize(fs);
    lines = pdf.splitTextToSize(name, cw);
    if (lines.length <= 2) break;
  }
  lines = lines.slice(0, 2);
  const lineH = (fs / 72) * 1.15;
  const subFs = Math.max(6, fs * 0.7);
  const subH = sub ? (subFs / 72) * 1.3 : 0;
  const blockH = lines.length * lineH + subH;
  let ty = y + Math.max(0, (ch - blockH) / 2) + lineH * 0.8;
  const tx = align === 'center' ? x + cw / 2 : x;
  lines.forEach((ln) => { pdf.text(ln, tx, ty, { align }); ty += lineH; });
  if (sub) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(subFs);
    pdf.text(pdf.splitTextToSize(sub, cw)[0], tx, ty - lineH + subH + lineH * 0.2, { align });
  }
}

// One label (barcode + name) in a w×h box at (x, y).
function pdfLabel(pdf, r, x, y, w, h) {
  const pad = 0.07;
  pdf.setFillColor(0, 0, 0);
  pdf.setTextColor(0, 0, 0);
  if (w / h >= 2.2) {
    const bw = (w - pad * 3) * 0.6;
    pdfBarcode(pdf, r.code, x + pad, y + pad, bw, h - pad * 2);
    pdfName(pdf, r.name, r.sub, x + pad * 2 + bw, y + pad, w - bw - pad * 3, h - pad * 2, 'left');
  } else {
    const bh = (h - pad * 2) * 0.62;
    pdfBarcode(pdf, r.code, x + pad, y + pad, w - pad * 2, bh);
    pdfName(pdf, r.name, r.sub, x + pad, y + pad + bh + 0.02, w - pad * 2, h - pad * 2 - bh - 0.02, 'center');
  }
}

// Build a PDF whose pages are exactly the label size, with the barcode drawn
// as vector bars. Browsers (iPad Safari especially) ignore CSS page sizes and
// print on letter paper, which feeds a foot of label tape; a PDF's page size
// is always respected.
function buildLabelPdf(rows, size) {
  const { jsPDF } = window.jspdf;
  const { w, h } = size;
  const orient = w > h ? 'landscape' : 'portrait';
  const pdf = new jsPDF({ orientation: orient, unit: 'in', format: [w, h] });
  rows.forEach((r, n) => {
    if (n > 0) pdf.addPage([w, h], orient);
    pdfLabel(pdf, r, 0, 0, w, h);
  });
  return pdf;
}

// Letter-sheet grids, biggest labels first. 'auto' picks the biggest one that
// fits everything on one page; past that it uses the smallest (the per-page cap).
const SHEET_LAYOUTS = [
  { per: 4, cols: 1, rows: 4 },
  { per: 8, cols: 2, rows: 4 },
  { per: 12, cols: 2, rows: 6 },
  { per: 24, cols: 3, rows: 8 },
  { per: 30, cols: 3, rows: 10 },
];
function sheetLayout(count, perPage = 'auto') {
  if (perPage !== 'auto') return SHEET_LAYOUTS.find((l) => l.per === Number(perPage)) || SHEET_LAYOUTS.at(-1);
  return SHEET_LAYOUTS.find((l) => l.per >= count) || SHEET_LAYOUTS.at(-1);
}

// Letter-paper sheet of labels for any printer: a grid with light cut lines
// and a header, so it can be cut into labels or kept as a scan sheet.
function buildSheetPdf(rows, title, perPageChoice = 'auto') {
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'in', format: 'letter' });
  const layout = sheetLayout(rows.length, perPageChoice);
  const cols = layout.cols;
  const perCol = layout.rows;
  const margin = 0.5;
  const top = 0.95;
  const cw = (8.5 - margin * 2) / cols;
  const ch = (11 - top - 0.55) / perCol;
  const perPage = cols * perCol;
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const stamp = new Date().toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  for (let p = 0; p < pages; p++) {
    if (p > 0) pdf.addPage('letter', 'portrait');
    pdf.setTextColor(30, 42, 50);
    pdf.setFont('times', 'italic');
    pdf.setFontSize(18);
    pdf.text(title, margin, 0.62);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(110, 114, 117);
    pdf.text(`${rows.length} item${rows.length === 1 ? '' : 's'} · printed ${stamp} · page ${p + 1} of ${pages}`, 8.5 - margin, 0.62, { align: 'right' });
    pdf.setDrawColor(200, 196, 188);
    pdf.setLineWidth(0.005);
    pdf.setLineDashPattern([0.04, 0.04], 0);
    rows.slice(p * perPage, (p + 1) * perPage).forEach((r, i) => {
      const x = margin + (i % cols) * cw;
      const y = top + Math.floor(i / cols) * ch;
      pdf.rect(x, y, cw, ch, 'S');
      pdfLabel(pdf, r, x + 0.04, y + 0.04, cw - 0.08, ch - 0.08);
    });
    pdf.setLineDashPattern([], 0);
  }
  return pdf;
}

// Open a generated PDF from a click (pop-up blockers allow it then).
function openPdf(pdf) {
  pdf.autoPrint(); // opens the print dialog straight away in desktop PDF viewers
  const url = pdf.output('bloburl');
  const win = window.open(url, '_blank');
  if (!win) location.href = url;
}

// Rows for a stock sheet: alphabetical by name.
// Items sold in packs get two labels: the item code for a single, and
// "<code>-BOX" for a whole box (scanning it picks Box in the pop-up).
const BOX_SUFFIX = '-BOX';
const itemLabelRows = (i) => (packOf(i) > 1 && i.category !== 'paint'
  ? [{ id: i.id, item: i.id, code: i.code, name: i.name, sub: ['Single', i.location].filter(Boolean).join(' · '), printed: i.label_printed_at },
     { id: `${i.id}:box`, item: i.id, code: `${i.code}${BOX_SUFFIX}`, name: i.name, sub: [`BOX OF ${packOf(i)}`, i.location].filter(Boolean).join(' · '), printed: i.label_printed_at, box: true }]
  : [{ id: i.id, item: i.id, code: i.code, name: i.name, sub: i.location || '', printed: i.label_printed_at }]);

// Labels print in alphabetical order by name; an item's box label follows its single label.
const byLabelName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
  || (a.box ? 1 : 0) - (b.box ? 1 : 0) || a.code.localeCompare(b.code);

function stockSheetRows(items, category) {
  return items
    .filter((i) => i.active && i.category === category)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
    .flatMap(itemLabelRows);
}

function labelHtml(code, name, sub = '') {
  return `<div class="label"><svg data-code="${esc(code)}"></svg><div class="ltext"><div class="lname">${esc(name)}</div>${sub ? `<div class="lsub">${esc(sub)}</div>` : ''}</div></div>`;
}

function drawBarcodes(root, size) {
  root.querySelectorAll('svg[data-code]').forEach((svg) => {
    window.JsBarcode(svg, svg.dataset.code, {
      format: 'CODE128', displayValue: true, margin: 0, fontSize: 14, textMargin: 1,
      height: size.w / size.h >= 2.2 ? 80 : Math.max(30, Math.round(size.h * 45)), width: 2,
    });
  });
}

function getPref(key, fallback) {
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
}
function setPref(key, value) {
  try { localStorage.setItem(key, value); } catch { /* optional */ }
}

async function renderLabels(kind, id) {
  const [items, tools, members] = await Promise.all([loadItems(), loadTools(), loadMembers()]);
  const sources = {
    facilities: items.filter((i) => i.active && i.category === 'facilities').flatMap(itemLabelRows),
    maintenance: items.filter((i) => i.active && i.category === 'maintenance').flatMap(itemLabelRows),
    paint: items.filter((i) => i.active && i.category === 'paint').flatMap(itemLabelRows),
    events: items.filter((i) => i.active && i.category === 'events').flatMap(itemLabelRows),
    people: people(members).map((m) => ({ id: m.id, code: m.code, name: m.name, sub: '', printed: m.label_printed_at })),
    tool: tools.filter((t) => t.active && toolSiteOf(t) === TOOL_SITE).map((t) => ({ id: t.id, code: t.code, name: t.name, sub: t.location || '', printed: t.label_printed_at })),
    commands: [
      { id: 'in', code: CMD.IN, name: 'SCAN IN mode', sub: 'Scan Stock page' },
      { id: 'out', code: CMD.OUT, name: 'SCAN OUT mode', sub: 'Scan Stock page' },
      { id: 'count', code: CMD.COUNT, name: 'SET COUNT mode', sub: 'Admins only' },
      { id: 'done', code: CMD.DONE, name: 'DONE / CLEAR', sub: 'Finish or reset' },
    ],
  };
  // The Media and Events sites print only their own labels.
  const tabs = SITE === 'media' ? [['tool', 'Gear'], ['people', 'People (name labels)']]
    : SITE === 'events' ? [['tool', 'Decor'], ['events', 'Event stock'], ['people', 'People (name labels)']]
    : [['facilities', 'Facilities stock'], ['maintenance', 'Maintenance stock'], ['paint', 'Paint'],
      ['tool', 'Tools'], ['people', 'People (name labels)'], ['commands', 'Command barcodes']];
  const tab = sources[kind] && tabs.some(([k]) => k === kind) ? kind : tabs[0][0];
  // Which table remembers when these labels were printed (commands aren't tracked).
  const trackKind = { facilities: 'item', maintenance: 'item', paint: 'item', events: 'item', tool: 'tool', people: 'person' }[tab];
  const unprinted = trackKind ? sources[tab].filter((r) => !r.printed).length : 0;
  const preselect = new Set(id ? [id, `${id}:box`] : []);
  const sizeKey = getPref('labelSize2', 'brother-62c');

  app.innerHTML = `
    ${pageHead('Print', 'Labels', 'Barcode labels for your Brother label printer.')}
    <div class="card">
      <div class="row">
        <label>What <select id="kind">${tabs.map(([k, l]) => `<option value="${k}" ${tab === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Label size <select id="size">${Object.entries(LABEL_SIZES).map(([k, s]) => `<option value="${k}" ${k === sizeKey ? 'selected' : ''}>${s.name}</option>`).join('')}</select></label>
        <label>Copies each <input id="copies" type="number" min="1" max="20" value="1" style="width:80px"></label>
        <button class="btn primary" id="print">Print labels</button>
        <button class="btn" id="print-sheet" title="A grid on regular letter paper, for any printer">Print on letter paper</button>
        <label>Per page (letter) <select id="per-page">
          <option value="auto">Auto</option>${SHEET_LAYOUTS.map((l) => `<option value="${l.per}">${l.per} (${l.cols} × ${l.rows})</option>`).join('')}
        </select></label>
      </div>
      <p class="scan-hint">Opens a PDF sized exactly to one label per page. Print it to the Brother at <b>100% / Actual size</b> (not "Fit"). On iPad, tap the Share button on the PDF, then <b>Print</b>.</p>
      ${/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
        ? '<p class="scan-hint"><b>On iPad:</b> the Print button only finds printers over Wi-Fi (AirPrint). Bluetooth pairing isn\'t used. Put the label printer on the same Wi-Fi as this iPad, or print labels from a computer instead.</p>' : ''}
    </div>
    <div class="row" style="margin-bottom:10px;align-items:center">
      ${trackKind ? `<button class="btn small" id="unprinted" ${unprinted ? '' : 'disabled'}>Select unprinted (${unprinted})</button>` : ''}
      <button class="btn small" id="all">Select all</button><button class="btn small" id="none">Select none</button>
      <span id="print-status" class="muted" style="font-size:14px"></span>
    </div>
    <div class="table-wrap"><table id="label-table"></table></div>
    <h2>Preview</h2>
    <div class="label-preview" id="preview"></div>`;

  const paintTable = () => {
    const checked = new Set([...app.querySelectorAll('.pick:checked')].map((c) => c.value));
    const keep = (r) => checked.has(r.id) || (!app.querySelector('.pick') && preselect.has(r.id));
    app.querySelector('#label-table').innerHTML = `<tr><th></th><th>Code</th><th>Name</th>${trackKind ? '<th>Label</th>' : ''}</tr>
      ${sources[tab].map((r) => `<tr><td><input type="checkbox" class="pick" value="${r.id}" ${keep(r) ? 'checked' : ''}></td><td class="code">${esc(r.code)}</td><td>${esc(r.name)}</td>
        ${trackKind ? `<td>${r.printed ? `<span class="pill good">Printed ${new Date(r.printed).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>` : '<span class="pill low">Not printed</span>'}</td>` : ''}</tr>`).join('')
      || `<tr><td colspan="${trackKind ? 4 : 3}" class="muted">Nothing here yet.</td></tr>`}`;
    app.querySelectorAll('.pick').forEach((c) => c.addEventListener('change', paintPreview));
    const n = sources[tab].filter((r) => !r.printed).length;
    const btn = app.querySelector('#unprinted');
    if (btn) { btn.textContent = `Select unprinted (${n})`; btn.disabled = !n; }
  };

  const size = () => LABEL_SIZES[app.querySelector('#size').value];
  const picked = () => {
    const ids = new Set([...app.querySelectorAll('.pick:checked')].map((c) => c.value));
    return sources[tab].filter((r) => ids.has(r.id)).sort(byLabelName);
  };
  const applySize = (el) => {
    const s = size();
    el.style.setProperty('--lw', `${s.w}in`);
    el.style.setProperty('--lh', `${s.h}in`);
    el.style.setProperty('--lfont', s.h <= 1.1 ? '9pt' : s.h <= 1.3 ? '10pt' : '13pt');
    // Short, wide labels (like Brother DK-1201) put the barcode beside the text
    // so the bars can use the full label height.
    el.classList.toggle('wide', s.w / s.h >= 2.2);
  };
  const paintPreview = () => {
    const prev = app.querySelector('#preview');
    const rows = picked();
    prev.innerHTML = rows.length ? rows.map((r) => labelHtml(r.code, r.name, r.sub)).join('') : '<p class="muted">Tick what you want to print.</p>';
    applySize(prev);
    drawBarcodes(prev, size());
  };

  app.querySelector('#kind').addEventListener('change', (e) => (location.hash = `#/labels/${e.target.value}`));
  app.querySelector('#size').addEventListener('change', (e) => { setPref('labelSize2', e.target.value); paintPreview(); });
  app.querySelector('#unprinted')?.addEventListener('click', () => {
    app.querySelectorAll('.pick').forEach((c) => (c.checked = !sources[tab].find((r) => r.id === c.value)?.printed));
    paintPreview();
  });
  app.querySelector('#all').addEventListener('click', () => { app.querySelectorAll('.pick').forEach((c) => (c.checked = true)); paintPreview(); });
  app.querySelector('#none').addEventListener('click', () => { app.querySelectorAll('.pick').forEach((c) => (c.checked = false)); paintPreview(); });
  app.querySelector('#print').addEventListener('click', () => {
    const rows = picked();
    if (!rows.length) return toast('Select at least one label');
    if (!window.jspdf || !window.JsBarcode) return toast('Still loading — try again in a second', true);
    const copies = Math.min(20, Math.max(1, parseInt(app.querySelector('#copies').value, 10) || 1));
    openPdf(buildLabelPdf(rows.flatMap((r) => Array(copies).fill(r)), size()));
    if (trackKind) markPrinted(rows, true);
  });
  app.querySelector('#print-sheet').addEventListener('click', () => {
    const rows = picked();
    if (!rows.length) return toast('Select at least one label');
    if (!window.jspdf || !window.JsBarcode) return toast('Still loading — try again in a second', true);
    const copies = Math.min(20, Math.max(1, parseInt(app.querySelector('#copies').value, 10) || 1));
    const title = { facilities: 'Facilities stock', maintenance: 'Maintenance stock', paint: 'Paint', events: 'Event stock', tool: 'Tools', people: 'Team', commands: 'Command barcodes' }[tab];
    openPdf(buildSheetPdf(rows.flatMap((r) => Array(copies).fill(r)), title, app.querySelector('#per-page').value));
  });

  // Remember what was printed; offer an undo in case the printer jammed.
  async function markPrinted(rows, printed) {
    const status = app.querySelector('#print-status');
    try {
      await rpc('mark_labels_printed', { p_kind: trackKind, p_ids: [...new Set(rows.map((r) => r.item || r.id))], p_printed: printed });
      const now = new Date().toISOString();
      rows.forEach((r) => (r.printed = printed ? now : null));
      paintTable();
      if (!status) return;
      if (printed) {
        status.innerHTML = `Marked ${rows.length} label${rows.length === 1 ? '' : 's'} as printed. <a href="#" id="undo-print">Undo</a>`;
        status.querySelector('#undo-print').addEventListener('click', (e) => { e.preventDefault(); markPrinted(rows, false); });
      } else {
        status.textContent = `Unmarked ${rows.length} label${rows.length === 1 ? '' : 's'}.`;
      }
    } catch (e) { toast(errMsg(e), true); }
  }

  paintTable();
  paintPreview();
}

boot();

// ---------------------------------------------------------------------------
// New version check: this is one page that never reloads itself, so after an
// update people would keep running the old copy. Every few minutes (and when
// the app comes back to the screen) compare the app's files with what's live;
// if they changed, offer a one-tap update. The shared kiosk updates itself
// when nobody is mid-scan.
// ---------------------------------------------------------------------------
// Mac Dock app in full screen: macOS draws its title bar over the page, so the
// header gets extra room at the top (style.css .app-fullscreen).
const markFullscreen = () => {
  const app = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
  const mac = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints < 2;
  document.documentElement.classList.toggle('app-fullscreen', app && mac && Math.abs(window.innerHeight - screen.height) < 4);
};
markFullscreen();
window.addEventListener('resize', markFullscreen);
// Every deploy stamps a new version on app.js in the page (app.js?v=<commit>), so one small
// fetch of the page tells us if a newer site is live, whatever file changed.
const versionOf = (txt) => ((txt || '').match(/app\.js\?v=([\w-]+)/) || [])[1] || '';
let loadedVersion = versionOf(document.querySelector('script[src*="app.js?v="]')?.getAttribute('src'));
let lastUpdateCheck = 0;
async function liveVersion() {
  const r = await fetch(`${location.pathname}?check=${Date.now()}`, { cache: 'no-store' });
  return r.ok ? versionOf(await r.text()) : '';
}
async function checkForUpdate() {
  if (IN_CLAUDE) return;
  if (Date.now() - lastUpdateCheck < 60000 || document.getElementById('update-bar')) return;
  lastUpdateCheck = Date.now();
  try {
    const v = await liveVersion();
    if (!v || v === '__V__') return;
    if (!loadedVersion || loadedVersion === '__V__') { loadedVersion = v; return; }
    if (v === loadedVersion) return;
    const k = state.kiosk;
    if (isKiosk() && !k.person && !k.pendingItem && !k.picker && !document.querySelector('.modal-back')) return location.reload();
    // Anyone else: update on its own when nothing is open or being typed, so phones don't run old code.
    const typing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    const drafts = [...document.querySelectorAll('#app input:not([type=checkbox]):not([type=radio]), #app textarea')].some((x) => x.value && x.defaultValue !== x.value);
    if (!isKiosk() && !document.querySelector('.modal-back') && !typing && !drafts) return location.reload();
    const bar = document.createElement('button');
    bar.id = 'update-bar';
    bar.className = 'update-bar no-print';
    bar.type = 'button';
    bar.innerHTML = '<b>A new version is ready.</b> Tap to update';
    bar.addEventListener('click', () => location.reload());
    document.body.appendChild(bar);
  } catch { /* offline: try again later */ }
}
if (!IN_CLAUDE) setTimeout(checkForUpdate, 4000);
setInterval(() => { if (document.visibilityState === 'visible') checkForUpdate(); }, 2 * 60000);
window.addEventListener('focus', checkForUpdate);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); });

// Sunday app: keep the page fresh without a click. When the window comes back after a while
// (and every minute while it's open) draw the current page again with the latest data,
// unless someone is typing, editing or has a box open. Chat and messages refresh themselves.
let lastShown = Date.now();
function freshNow() {
  if (SITE !== 'sunday' || !state.me || !routeNow.done) return;
  const name = location.hash.slice(2).split('/')[0];
  if (['sunchat', 'sundm'].includes(name)) return;
  const typing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  const busy = document.querySelector('.modal-back, .sun-editing, #app details[open], #update-bar')
    || [...document.querySelectorAll('#app input:not([type=checkbox]):not([type=radio]), #app textarea')].some((x) => x.value && x.defaultValue !== x.value);
  if (typing || busy) return;
  const y = window.scrollY;
  const seq = ++routeNow.seq;
  const [n, ...args] = location.hash.slice(2).split('/');
  const fn = routes[n];
  if (!fn) return;
  const keep = window.scrollTo;
  window.scrollTo = () => {};   // pages jump to the top when drawn; stay where the person was
  Promise.resolve(fn(...args)).catch(() => {}).finally(() => {
    window.scrollTo = keep;
    if (seq === routeNow.seq) window.scrollTo(0, y);
  });
}
{
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') lastShown = Date.now();
    else if (Date.now() - lastShown > 20000) freshNow();
  });
  window.addEventListener('blur', () => { lastShown = Date.now(); });
  window.addEventListener('focus', () => { if (Date.now() - lastShown > 20000) freshNow(); });
  setInterval(() => { if (document.visibilityState === 'visible') freshNow(); }, 60000);
}
