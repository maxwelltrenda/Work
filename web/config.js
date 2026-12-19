// Supabase project connection. The publishable key is meant to be public:
// all data is protected by Row Level Security in the database.
export const SUPABASE_URL = 'https://cwuzlpgicxymezvghqgn.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_c3mCo75lLLKpFX6AjKMv5A_K08DqCUq';
export const APP_NAME = 'Shop Inventory';

// The same app is served at four web addresses. Each one shows only its own
// site; the address decides which ("sunday", "media" or "event" in the host name), and
// ?site=facilities|events|media|sunday overrides it. Fill these in so the menus can
// link between the sites.
export const SITE_URLS = {
  facilities: 'https://shop-inventory-one-omega.vercel.app',
  events: 'https://mercy-culture-events.vercel.app',
  media: 'https://mercy-culture-media-gear.vercel.app',
  // The Sunday Team app runs at the Facilities address (same sign-in), at /sunday.
  sunday: 'https://shop-inventory-one-omega.vercel.app/sunday',
  // Facilities Leadership (only leaders can open it), also at the Facilities address.
  leaders: 'https://shop-inventory-one-omega.vercel.app/leadership',
};

// Public key for push notifications (the private half is an Edge Function
// secret in Supabase). Leave empty to turn push off.
export const VAPID_PUBLIC_KEY = 'BC1hRdlo-g4__w7RzHCtePOCJ2Rj6kWguOjf2jPRP2PrCaeNv73WKggmKlQi-GPGOsAC5U1rCn0ihVf9cmZXxME';
