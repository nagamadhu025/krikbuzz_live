import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { config } from './config.js';

export interface Message { type: string; matchId: string; [key: string]: unknown }

/** Pub/sub, rate limiting and simulator leadership: in memory for one instance, Redis for many. */
export interface Bus {
  instanceId: string;
  publish(m: Message): Promise<void>;
  subscribe(handler: (m: Message) => void): void;
  allow(key: string, limit: number, windowMs: number): Promise<boolean>;
  isLeader(ttlMs: number): Promise<boolean>;
  close(): Promise<void>;
}

const SLIDING_WINDOW = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, ARGV[1] - ARGV[2])
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then return 0 end
redis.call('ZADD', KEYS[1], ARGV[1], ARGV[4])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 1`;

const LEAD = `
local v = redis.call('GET', KEYS[1])
if not v or v == ARGV[1] then redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2]) return 1 end
return 0`;

export async function createBus(): Promise<Bus> {
  const instanceId = randomUUID();
  const handlers: ((m: Message) => void)[] = [];

  if (!config.redisUrl) {
    const hits = new Map<string, number[]>();
    return {
      instanceId,
      publish: async (m) => handlers.forEach((h) => h(m)),
      subscribe: (h) => void handlers.push(h),
      async allow(key, limit, windowMs) {
        const now = Date.now();
        if (hits.size > 10_000) hits.clear();
        const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
        const ok = recent.length < limit;
        if (ok) recent.push(now);
        hits.set(key, recent);
        return ok;
      },
      isLeader: async () => true,
      close: async () => {},
    };
  }

  const redis = new Redis(config.redisUrl);
  const sub = new Redis(config.redisUrl);
  for (const c of [redis, sub]) c.on('error', (e) => console.error('[redis]', e.message));
  await sub.subscribe('krikbuzz');
  sub.on('message', (_channel, raw) => {
    const m = JSON.parse(raw) as Message;
    handlers.forEach((h) => h(m));
  });
  return {
    instanceId,
    publish: async (m) => void (await redis.publish('krikbuzz', JSON.stringify(m))),
    subscribe: (h) => void handlers.push(h),
    allow: async (key, limit, windowMs) =>
      (await redis.eval(SLIDING_WINDOW, 1, `rl:${key}`, Date.now(), windowMs, limit, randomUUID())) === 1,
    isLeader: async (ttlMs) => (await redis.eval(LEAD, 1, 'krikbuzz:leader', instanceId, ttlMs)) === 1,
    async close() {
      if ((await redis.get('krikbuzz:leader')) === instanceId) await redis.del('krikbuzz:leader');
      redis.disconnect();
      sub.disconnect();
    },
  };
}
