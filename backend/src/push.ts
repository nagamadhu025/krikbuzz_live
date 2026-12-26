import * as webpush from 'web-push';
import { config } from './config.js';
import type { Db } from './db.js';

export interface Subscription { endpoint: string; keys: { p256dh: string; auth: string } }

// Only real browser push services, so a subscription can't aim the server at an internal URL.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
export function isPushEndpoint(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && PUSH_HOSTS.some((r) => r.test(u.hostname));
  } catch { return false; }
}

export async function createPush(db: Db) {
  let { publicKey, privateKey } = config.vapid;
  if (!publicKey || !privateKey) {
    // Generate once and share through the database, so every instance signs with the same pair.
    const fresh = webpush.generateVAPIDKeys();
    await db.query(`INSERT INTO settings (key, value) VALUES ('vapid', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify(fresh)]);
    const [row] = await db.query<{ value: string }>(`SELECT value FROM settings WHERE key = 'vapid'`);
    ({ publicKey, privateKey } = JSON.parse(row.value));
  }
  webpush.setVapidDetails(config.vapid.subject, publicKey, privateKey);

  return {
    publicKey,
    async save(s: Subscription) {
      await db.query(`INSERT INTO push_subscriptions (endpoint, data) VALUES ($1, $2)
        ON CONFLICT (endpoint) DO UPDATE SET data = EXCLUDED.data`, [s.endpoint, JSON.stringify(s)]);
    },
    async remove(endpoint: string) {
      await db.query(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [endpoint]);
    },
    async send(s: Subscription, title: string, body: string) {
      await webpush.sendNotification(s, JSON.stringify({ title, body }), { TTL: 60 }).catch((e) => console.warn('[push]', e.message));
    },
    async notify(title: string, body: string) {
      const rows = await db.query<{ endpoint: string; data: string }>(`SELECT endpoint, data FROM push_subscriptions`);
      await Promise.allSettled(rows.map((r) =>
        webpush.sendNotification(JSON.parse(r.data), JSON.stringify({ title, body }), { TTL: 60 }).catch((e) => {
          if (e.statusCode === 404 || e.statusCode === 410) return this.remove(r.endpoint);
        })));
    },
  };
}
export type Push = Awaited<ReturnType<typeof createPush>>;
