import path from 'node:path';
import dotenv from 'dotenv';
import { eq } from 'drizzle-orm';
import { initDatabase, seedDatabase } from './db/index.js';
import { users } from './db/schema.js';
import { signupUser } from './services/auth.js';
import { createApp } from './app.js';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

async function ensureDemoUser(db: Awaited<ReturnType<typeof initDatabase>>) {
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, 'demo@twiggy.in'))
    .limit(1);

  if (!existing) {
    await signupUser(db, {
      email: 'demo@twiggy.in',
      password: 'password123',
      name: 'Aarav Sharma',
      city: 'Bengaluru',
      address: '100 Feet Rd, Indiranagar, Bengaluru 560038',
      diet: 'veg',
      allergens: ['peanut'],
      default_budget: 500,
    });
  }
}

async function main() {
  const port = Number(process.env.PORT || 4000);
  const db = await initDatabase();
  const seeded = await seedDatabase(db);
  await ensureDemoUser(db);

  const app = createApp(db);
  app.listen(port, '0.0.0.0', () => {
    console.log(
      `[twiggy-server] Running on http://localhost:${port} | Seeded ${seeded.restaurants} restaurants & ${seeded.dishes} dishes`
    );
    console.log(`[twiggy-server] Streamable HTTP MCP ready at http://localhost:${port}/mcp`);
  });
}

main().catch((err) => {
  console.error('[twiggy-server] Fatal startup error:', err);
  process.exit(1);
});
