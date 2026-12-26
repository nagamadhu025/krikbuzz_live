import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { Db } from './db.js';
import type { Bus } from './bus.js';
import { isPushEndpoint, type Push } from './push.js';
import { config } from './config.js';
import { hashPassword, issueToken, requireAuth, verifyPassword, type AuthedRequest, type User } from './auth.js';
import { ballsSince, MATCH_ID, type MatchService } from './match.js';
import { stateView } from './engine/state.js';
import { BUCKETS, leaderboard } from './predictions.js';
import { isAbusive } from './ai/moderation.js';
import { ask } from './ai/ask.js';
import { llmName } from './ai/llm.js';

export const REACTIONS = ['fire', 'clap', 'wow', 'heartbreak'] as const;
const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(200),
  password: z.string().min(6, 'Use at least 6 characters.').max(200),
  name: z.string().trim().min(1, 'Enter your name.').max(40),
});
const DUMMY_HASH = `00:${'0'.repeat(128)}`;
const loginSchema = z.object({ email: z.string().trim().toLowerCase(), password: z.string().max(200) });

const handle = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => void fn(req, res).catch(next);

export function routes(db: Db, bus: Bus, match: MatchService, push: Push) {
  const r = Router();
  const auth = requireAuth(db);
  const limit = (name: string, max: number, windowMs: number, message: string): RequestHandler =>
    (req, res, next) => {
      const who = (req as AuthedRequest).user?.id ?? req.ip;
      bus.allow(`${name}:${who}`, max, windowMs)
        .then((ok) => (ok ? next() : void res.status(429).json({ error: message })))
        .catch(next);
    };

  r.get('/health', (_req, res) => void res.json({ status: 'ok' }));
  r.get('/info', (_req, res) => void res.json({ llm: llmName() }));

  const authLimit = limit('auth', 120, 60_000, 'Too many attempts. Wait a minute.');
  r.post('/auth/signup', authLimit, handle(async (req, res) => {
    const body = signupSchema.parse(req.body);
    const [user] = await db.query<User>(
      `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING RETURNING id, email, name, role`,
      [body.email, body.name, await hashPassword(body.password)]);
    if (!user) return res.status(409).json({ error: 'That email already has an account. Log in instead.' });
    res.status(201).json({ token: issueToken(user), user });
  }));
  r.post('/auth/login', authLimit, handle(async (req, res) => {
    const body = loginSchema.parse(req.body);
    // A second, per-account limit slows password guessing.
    if (!(await bus.allow(`login:${req.ip}:${body.email}`, 20, 60_000))) return res.status(429).json({ error: 'Too many attempts. Wait a minute.' });
    const [row] = await db.query<User & { password_hash: string }>(`SELECT * FROM users WHERE email = $1`, [body.email]);
    // Hash even for unknown emails, so response time doesn't reveal which accounts exist.
    const ok = await verifyPassword(body.password, row?.password_hash ?? DUMMY_HASH);
    if (!row || !ok) return res.status(401).json({ error: 'Email or password is wrong.' });
    const user: User = { id: row.id, email: row.email, name: row.name, role: row.role };
    res.json({ token: issueToken(user), user });
  }));
  r.get('/auth/me', auth, (req, res) => void res.json({ user: (req as AuthedRequest).user }));

  r.get('/matches', handle(async (_req, res) => {
    const s = await match.current();
    res.json({ matches: [{ ...match.info(s), score: stateView(s).innings.map((i) => ({ team: i.battingTeam, runs: i.runs, wickets: i.wickets, overs: i.oversText })) }] });
  }));

  const m = Router({ mergeParams: true });
  r.use('/matches/:id', (req, res, next) => (req.params.id === MATCH_ID ? next() : void res.status(404).json({ error: 'Match not found.' })), m);

  m.get('/', handle(async (_req, res) => {
    const s = await match.current();
    const balls = (await ballsSince(db, Math.max(0, s.seq - 60))).filter((b) => b.game === s.game);
    const summaries = (await db.query<{ data: string }>(
      `SELECT data FROM summaries WHERE match_id = $1 ORDER BY game DESC, innings DESC LIMIT 2`, [MATCH_ID])).map((x) => JSON.parse(x.data));
    res.json({ match: match.info(s), state: stateView(s), balls, summaries });
  }));

  m.get('/balls', handle(async (req, res) => {
    const since = z.coerce.number().int().min(0).default(0).parse(req.query.since);
    res.json({ balls: await ballsSince(db, since) });
  }));

  m.post('/predictions', auth, limit('predict', 30, 10_000, 'Slow down a little.'), handle(async (req, res) => {
    const body = z.object({
      innings: z.coerce.number().int().min(1).max(2),
      over: z.coerce.number().int().min(1).max(config.matchOvers),
      bucket: z.enum(BUCKETS),
    }).parse(req.body);
    const user = (req as AuthedRequest).user;
    const s = await match.current();
    const nextGame = s.completed && body.innings === 1 && body.over === 1;
    const game = nextGame ? s.game + 1 : s.game;
    const i = s.innings[body.innings - 1];
    const locked = !nextGame && (s.completed || (body.innings === 1 && s.innings.length > 1) || !!i?.completed || (i?.overs.at(-1)?.over ?? 0) >= body.over);
    const lockedMessage = 'Predictions for that over are locked.';
    if (locked) return res.status(409).json({ error: lockedMessage });
    const [row] = await db.query(
      `INSERT INTO predictions (match_id, game, innings, over_no, user_id, bucket)
       SELECT $1::text, $2::int, $3::int, $4::int, $5::int, $6::text
        WHERE NOT EXISTS (SELECT 1 FROM balls WHERE match_id = $1::text AND game = $2::int AND innings = $3::int AND over_no = $4::int)
       ON CONFLICT DO NOTHING
       RETURNING id, game, innings, over_no AS "over", bucket`,
      [MATCH_ID, game, body.innings, body.over, user.id, body.bucket]);
    if (!row) {
      const existing = await db.query(`SELECT 1 FROM predictions WHERE match_id = $1 AND game = $2 AND innings = $3 AND over_no = $4 AND user_id = $5`,
        [MATCH_ID, game, body.innings, body.over, user.id]);
      return res.status(409).json({ error: existing.length ? 'You already predicted this over.' : lockedMessage });
    }
    res.status(201).json({ prediction: row });
  }));

  m.get('/predictions/me', auth, handle(async (req, res) => {
    const predictions = await db.query(
      `SELECT game, innings, over_no AS "over", bucket, points, actual_runs AS "actualRuns" FROM predictions
        WHERE match_id = $1 AND user_id = $2 ORDER BY id DESC LIMIT 20`, [MATCH_ID, (req as AuthedRequest).user.id]);
    res.json({ predictions });
  }));

  m.get('/leaderboard', handle(async (_req, res) => {
    res.json({ leaderboard: (await leaderboard(db, MATCH_ID)).map((row, i) => ({ rank: i + 1, ...row })) });
  }));

  const chatColumns = `id, user_id AS "userId", name, text, created_at AS "createdAt"`;
  m.get('/chat', handle(async (_req, res) => {
    const rows = await db.query(`SELECT ${chatColumns} FROM chat WHERE match_id = $1 ORDER BY id DESC LIMIT 50`, [MATCH_ID]);
    res.json({ messages: rows.reverse() });
  }));
  m.post('/chat', auth, limit('chat', 5, 10_000, 'You can send 5 messages every 10 seconds. Wait a moment.'), handle(async (req, res) => {
    const { text } = z.object({ text: z.string().trim().min(1, 'Write a message first.').max(300, 'Keep it under 300 characters.') }).parse(req.body);
    const user = (req as AuthedRequest).user;
    if (await isAbusive(text)) return res.status(422).json({ error: 'That message was blocked as abusive. Keep it friendly.' });
    const [message] = await db.query(
      `INSERT INTO chat (match_id, user_id, name, text) VALUES ($1, $2, $3, $4) RETURNING ${chatColumns}`,
      [MATCH_ID, user.id, user.name, text]);
    await bus.publish({ type: 'chat', matchId: MATCH_ID, message });
    res.status(201).json({ message });
  }));

  m.post('/react', auth, limit('react', 10, 5_000, 'Easy! Wait a moment.'), handle(async (req, res) => {
    const { reaction } = z.object({ reaction: z.enum(REACTIONS) }).parse(req.body);
    await bus.publish({ type: 'reaction', matchId: MATCH_ID, reaction });
    res.status(202).json({ ok: true });
  }));

  m.post('/ask', auth, limit('ask', 20, 60_000, 'Too many questions. Wait a minute.'), handle(async (req, res) => {
    const { question } = z.object({ question: z.string().trim().min(1, 'Ask a question first.').max(200) }).parse(req.body);
    res.json(await ask(await match.current(), question));
  }));

  m.post('/simulate', requireAuth(db, 'admin'), handle(async (req, res) => {
    const body = z.object({
      count: z.coerce.number().int().min(1).max(30).default(1),
      outcome: z.enum(['dot', 'one', 'two', 'four', 'six', 'wicket', 'wide', 'noball']).optional(),
    }).parse(req.body ?? {});
    const balls = [];
    for (let n = 0; n < body.count; n++) balls.push(await match.produce(body.outcome));
    res.json({ balls });
  }));

  const endpoint = z.string().max(1000).refine(isPushEndpoint, 'Unsupported push service.');
  r.get('/push/key', (_req, res) => void res.json({ publicKey: push.publicKey }));
  r.post('/push/subscribe', auth, handle(async (req, res) => {
    const subscription = z.object({ endpoint, keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }).parse(req.body);
    await push.save(subscription);
    // Proves delivery straight away instead of making the fan wait for a wicket.
    void push.send(subscription, 'Wicket alerts are on', 'We will buzz you when the next wicket falls.');
    res.status(201).json({ ok: true });
  }));
  r.post('/push/unsubscribe', auth, handle(async (req, res) => {
    await push.remove(z.object({ endpoint: z.string().max(1000) }).parse(req.body).endpoint);
    res.json({ ok: true });
  }));

  return r;
}
