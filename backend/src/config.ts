import 'dotenv/config';
import { randomBytes } from 'node:crypto';

const env = process.env;
const int = (v: string | undefined, d: number) => (v && Number.isFinite(+v) ? Math.trunc(+v) : d);
const isProd = env.NODE_ENV === 'production';

const jwtSecret = env.JWT_SECRET || (isProd ? '' : randomBytes(32).toString('hex'));
if (isProd && (jwtSecret.length < 16 || jwtSecret.startsWith('change-me'))) {
  throw new Error('Set a strong JWT_SECRET (16+ characters) in production.');
}

export const config = {
  port: int(env.PORT, 4000),
  jwtSecret,
  databaseUrl: env.DATABASE_URL || '',
  dataDir: env.DATA_DIR || './data',
  redisUrl: env.REDIS_URL || '',
  corsOrigin: env.CORS_ORIGIN || '*',
  adminEmail: (env.ADMIN_EMAIL || '').toLowerCase(),
  adminPassword: env.ADMIN_PASSWORD || '',
  // The contract needs a ball at least every 3s, so the interval is clamped.
  ballIntervalMs: Math.min(int(env.BALL_INTERVAL_MS, 2000), 2800),
  matchOvers: Math.max(1, int(env.MATCH_OVERS, 20)),
  staticDir: env.STATIC_DIR || '',
  llm: {
    provider: (env.LLM_PROVIDER || '').toLowerCase(),
    keys: {
      gemini: env.GEMINI_API_KEY || '',
      groq: env.GROQ_API_KEY || '',
      openrouter: env.OPENROUTER_API_KEY || '',
    },
    model: env.LLM_MODEL || '',
    baseUrl: env.LLM_BASE_URL || '',
    commentaryIntervalMs: int(env.LLM_COMMENTARY_INTERVAL_MS, 8000),
  },
  vapid: {
    publicKey: env.VAPID_PUBLIC_KEY || '',
    privateKey: env.VAPID_PRIVATE_KEY || '',
    subject: env.VAPID_SUBJECT || 'mailto:admin@krikbuzz.live',
  },
};
