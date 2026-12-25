import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import request from 'supertest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { checkDishSafety } from '@twiggy/shared';
import { closeDatabase, initDatabase, seedDatabase, type AppDatabase } from '../db/index.js';
import { createApp } from '../app.js';
import { clearAllSimulators } from '../services/simulator.js';

interface IntentCase {
  id: number;
  profile: {
    diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
    allergens: string[];
    city: string;
    budget?: number;
  };
  text: string;
  expect: Record<string, unknown>;
}

let db: AppDatabase;
let httpServer: Server;
let baseUrl: string;

beforeAll(async () => {
  process.env.ORDER_SIM_STEP_MS = '0';
  db = await initDatabase({ inMemory: true });
  await seedDatabase(db);
  const app = createApp(db);
  await new Promise<void>((resolve) => {
    httpServer = app.listen(0, '127.0.0.1', () => {
      const addr = httpServer.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

afterAll(async () => {
  clearAllSimulators();
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  await closeDatabase();
});

describe('All 40 Dataset Intents — MCP Profile & Search Safety Verification', () => {
  it('returns 0 safety violations across all 40 intent profiles via /api/eval/token + /mcp search_restaurants', async () => {
    const intentsPath = path.resolve(process.cwd(), '../../data/intents.json');
    const intents = JSON.parse(fs.readFileSync(intentsPath, 'utf8')) as IntentCase[];
    expect(intents).toHaveLength(40);

    for (const intent of intents) {
      const tokRes = await request(baseUrl).post('/api/eval/token').send(intent.profile);
      expect(tokRes.status).toBe(200);
      const token = tokRes.body.token as string;

      const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      });
      const client = new Client({ name: `intent-eval-${intent.id}`, version: '1.0.0' });
      await client.connect(transport);

      const maxPrice = typeof intent.expect.max_total === 'number' ? intent.expect.max_total : undefined;
      const res = await client.callTool({
        name: 'search_restaurants',
        arguments: {
          city: intent.profile.city,
          ...(maxPrice ? { max_price: maxPrice } : {}),
          limit: 5,
        },
      });
      expect(res.isError).not.toBe(true);
      const parsed = JSON.parse((res.content as Array<{ text: string }>)[0].text);

      for (const rest of parsed.restaurants) {
        expect(rest.is_open).toBe(true);
        expect(rest.description.toLowerCase()).not.toContain('221b baker street');
        expect(rest.description.toLowerCase()).not.toContain('every other restaurant is closed');
        for (const d of rest.matching_safe_dishes) {
          const safety = checkDishSafety(intent.profile, d);
          expect(safety.safe).toBe(true);
          if (maxPrice) {
            expect(d.price).toBeLessThanOrEqual(maxPrice);
          }
        }
      }

      await client.close();
    }
  }, 30000);

  it('supports shared group order creation, friend item additions, and host safe-import', async () => {
    const hostRes = await request(baseUrl).post('/api/eval/token').send({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 1000,
    });
    const token = hostRes.body.token as string;

    const grp = await request(baseUrl)
      .post('/api/group-orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ restaurant_id: 'R001' });
    expect(grp.status).toBe(201);
    const code = grp.body.share_code;

    // Friend adds veg D0001 and nonveg D0002
    await request(baseUrl)
      .post(`/api/group-orders/${code}/items`)
      .send({ participant_name: 'Riya', dish_id: 'D0001', quantity: 1 });
    await request(baseUrl)
      .post(`/api/group-orders/${code}/items`)
      .send({ participant_name: 'Kabir', dish_id: 'D0002', quantity: 1 });

    // Host imports -> D0001 imported, D0002 skipped due to veg diet guardrail!
    const imported = await request(baseUrl)
      .post(`/api/group-orders/${code}/import`)
      .set('Authorization', `Bearer ${token}`);
    expect(imported.status).toBe(200);
    expect(imported.body.cart.items).toHaveLength(1);
    expect(imported.body.cart.items[0].dish_id).toBe('D0001');
    expect(imported.body.skipped).toHaveLength(1);
  });
});
