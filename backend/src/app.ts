import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import { ZodError } from 'zod';
import { config } from './config.js';
import { openDb } from './db.js';
import { createBus } from './bus.js';
import { createPush } from './push.js';
import { seedAdmin } from './auth.js';
import { createHub } from './hub.js';
import { createMatchService } from './match.js';
import { routes } from './routes.js';

export async function createApp() {
  const db = await openDb();
  const bus = await createBus();
  await seedAdmin(db);
  const push = await createPush(db);

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('strict-transport-security', 'max-age=15552000');
    next();
  });
  app.use(cors({ origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',') }));
  app.use(express.json({ limit: '10kb' }));

  const server = createServer(app);
  const hub = createHub(server, bus, db);
  const match = await createMatchService(db, bus, push, () => hub.viewers() > 0);
  hub.attach(match);
  app.use('/api', routes(db, bus, match, push));
  app.use('/api', (_req, res) => void res.status(404).json({ error: 'Not found.' }));

  // Optional single-service deploy: serve the built frontend.
  const web = config.staticDir && resolve(config.staticDir);
  if (web && existsSync(web)) {
    app.use(express.static(web));
    app.get('*', (_req, res) => res.sendFile(resolve(web, 'index.html')));
  }

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof ZodError) return void res.status(400).json({ error: err.issues[0].message });
    if (err.type === 'entity.parse.failed') return void res.status(400).json({ error: 'Send valid JSON.' });
    console.error(err);
    res.status(err.status ?? 500).json({ error: 'Something went wrong on our side. Try again.' });
  };
  app.use(onError);

  // The simulator: one leader across all instances bowls forever.
  let bowling = false;
  const ticker = setInterval(async () => {
    if (bowling) return;
    bowling = true;
    try {
      if (await bus.isLeader(Math.min(config.ballIntervalMs + 900, 3000))) await match.produce();
    } catch (e) {
      console.error('[simulator]', (e as Error).message);
    } finally {
      bowling = false;
    }
  }, config.ballIntervalMs);

  async function stop() {
    clearInterval(ticker);
    hub.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await match.stop();
    await bus.close();
    await db.close();
  }
  return { server, stop };
}
