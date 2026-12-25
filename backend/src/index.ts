import { createApp } from './app.js';
import { config } from './config.js';
import { llmName } from './ai/llm.js';

const { server, stop } = await createApp();
server.listen(config.port, () => {
  console.log(`Krikbuzz Live API on :${config.port} | db=${config.databaseUrl ? 'postgres' : 'pglite'} ` +
    `redis=${config.redisUrl ? 'on' : 'off'} llm=${llmName()} ball every ${config.ballIntervalMs}ms`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void stop().then(() => process.exit(0)));
}
