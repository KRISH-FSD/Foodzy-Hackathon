import { clearAllSimulators, resumeSimulations } from './services/simulator.js';
import path from 'node:path';
import dotenv from 'dotenv';
import { closeDatabase, initDatabase, seedDatabase } from './db/index.js';
import { createApp } from './app.js';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

async function main() {
  if (process.env.NODE_ENV === 'production' && (process.env.JWT_SECRET?.length ?? 0) < 32) {
    throw new Error('Set JWT_SECRET to a random value of at least 32 characters.');
  }
  const port = Number(process.env.API_PORT || process.env.PORT || 4000);
  const db = await initDatabase();
  const seeded = await seedDatabase(db);


  await resumeSimulations(db);
  const app = createApp(db);
  const server = app.listen(port, process.env.API_HOST || '0.0.0.0', () => {
    console.log(
      `[twiggy-server] Running on http://localhost:${port} | Seeded ${seeded.restaurants} restaurants & ${seeded.dishes} dishes`
    );
    console.log(`[twiggy-server] Streamable HTTP MCP ready at http://localhost:${port}/mcp`);
  });

  const shutdown = async () => {
    clearAllSimulators();
    server.close();
    await closeDatabase();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('[twiggy-server] Fatal startup error:', err);
  process.exit(1);
});
