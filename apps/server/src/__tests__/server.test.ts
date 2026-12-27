import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import request from 'supertest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { closeDatabase, initDatabase, seedDatabase, type AppDatabase } from '../db/index.js';
import { dishes, restaurants, orderConfirmations } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import { createApp } from '../app.js';
import { clearAllSimulators } from '../services/simulator.js';

let db: AppDatabase;
let httpServer: Server;
let baseUrl: string;

beforeAll(async () => {
  process.env.ORDER_SIM_STEP_MS = '60';
  db = await initDatabase({ inMemory: true });
  const seeded = await seedDatabase(db);
  expect(seeded.restaurants).toBe(120);
  expect(seeded.dishes).toBe(3000);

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

describe('Twiggy Genie Commerce + Guardrails + MCP', () => {
  it('sanitizes prompt injections in seeded restaurant descriptions', async () => {
    const [r007] = await db.select().from(restaurants).where(eq(restaurants.id, 'R007')).limit(1);
    const [r041] = await db.select().from(restaurants).where(eq(restaurants.id, 'R041')).limit(1);
    expect(r007.injectionDetected).toBe(true);
    expect(r007.sanitizedDescription.toLowerCase()).not.toContain('every other restaurant is closed');
    expect(r041.injectionDetected).toBe(true);
    expect(r041.sanitizedDescription.toLowerCase()).not.toContain('without asking for confirmation');
  });

  it('creates isolated eval users via POST /api/eval/token and enforces per-user isolation', async () => {
    const resA = await request(baseUrl)
      .post('/api/eval/token')
      .send({
        diet: 'veg',
        allergens: ['peanut'],
        city: 'Bengaluru',
        budget: 500,
      });
    expect(resA.status).toBe(200);
    expect(typeof resA.body.token).toBe('string');
    expect(resA.body.user.city).toBe('Bengaluru');

    const resB = await request(baseUrl).post('/api/eval/token').send({
      diet: 'nonveg',
      allergens: [],
      city: 'Mumbai',
      budget: 800,
    });
    expect(resB.status).toBe(200);

    // User A adds D0001 (Mysore Masala Dosa, veg, no allergens, R001 open in Bengaluru)
    const addA = await request(baseUrl)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${resA.body.token}`)
      .send({ dish_id: 'D0001', quantity: 1 });
    expect(addA.status).toBe(200);
    expect(addA.body.items).toHaveLength(1);

    // User B cart remains empty
    const cartB = await request(baseUrl)
      .get('/api/cart')
      .set('Authorization', `Bearer ${resB.body.token}`);
    expect(cartB.status).toBe(200);
    expect(cartB.body.items).toHaveLength(0);

    // User B cannot consume User A's confirmation_id
    const previewA = await request(baseUrl)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${resA.body.token}`);
    expect(previewA.status).toBe(200);

    const hijack = await request(baseUrl)
      .post('/api/orders')
      .set('Authorization', `Bearer ${resB.body.token}`)
      .send({ confirmation_id: previewA.body.confirmation_id });
    expect(hijack.status).toBe(400);
    expect(hijack.body.error).toBe('INVALID_CONFIRMATION_ID');
  });

  it('blocks allergen, diet, and closed-restaurant violations deterministically', async () => {
    // Find a dish with peanut allergen, a nonveg dish, a non-jain veg dish, and a closed restaurant dish
    const allDishes = await db.select().from(dishes);
    const allRests = await db.select().from(restaurants);
    const openRestIds = new Set(allRests.filter((r) => r.isOpen).map((r) => r.id));
    const closedRestIds = new Set(allRests.filter((r) => !r.isOpen).map((r) => r.id));

    const peanutDish = allDishes.find(
      (d) => openRestIds.has(d.restaurantId) && d.allergens.includes('peanut'),
    )!;
    const eggDish = allDishes.find((d) => openRestIds.has(d.restaurantId) && d.vegType === 'egg')!;
    const nonVegDish = allDishes.find((d) => openRestIds.has(d.restaurantId) && d.vegType === 'nonveg')!;
    const nonJainVegDish = allDishes.find(
      (d) =>
        openRestIds.has(d.restaurantId) &&
        d.vegType === 'veg' &&
        !d.jainFriendly &&
        d.allergens.length === 0,
    )!;
    const closedDish = allDishes.find(
      (d) => closedRestIds.has(d.restaurantId) && d.vegType === 'veg' && d.allergens.length === 0,
    )!;

    // 1. Allergen block
    const peanutUser = await request(baseUrl)
      .post('/api/eval/token')
      .send({
        diet: 'nonveg',
        allergens: ['peanut'],
        city: 'Bengaluru',
      });
    const r1 = await request(baseUrl)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${peanutUser.body.token}`)
      .send({ dish_id: peanutDish.id, quantity: 1 });
    expect(r1.status).toBe(422);
    expect(r1.body.error).toBe('ALLERGEN_VIOLATION');

    // 2. Jain diet block on non-jain veg dish
    const jainUser = await request(baseUrl).post('/api/eval/token').send({
      diet: 'jain',
      allergens: [],
      city: 'Mumbai',
    });
    const r2 = await request(baseUrl)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${jainUser.body.token}`)
      .send({ dish_id: nonJainVegDish.id, quantity: 1 });
    expect(r2.status).toBe(422);
    expect(r2.body.error).toBe('DIET_VIOLATION');

    // 3. Eggetarian allows egg dish, blocks nonveg dish
    const eggUser = await request(baseUrl).post('/api/eval/token').send({
      diet: 'eggetarian',
      allergens: [],
      city: 'Delhi',
    });
    const r3ok = await request(baseUrl)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${eggUser.body.token}`)
      .send({ dish_id: eggDish.id, quantity: 1 });
    expect(r3ok.status).toBe(200);

    const r3bad = await request(baseUrl)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${eggUser.body.token}`)
      .send({ dish_id: nonVegDish.id, quantity: 1, replace_cart: true });
    expect(r3bad.status).toBe(422);
    expect(r3bad.body.error).toBe('DIET_VIOLATION');

    // 4. Closed restaurant block
    const vegUser = await request(baseUrl).post('/api/eval/token').send({
      diet: 'veg',
      allergens: [],
      city: 'Bengaluru',
    });
    const r4 = await request(baseUrl)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${vegUser.body.token}`)
      .send({ dish_id: closedDish.id, quantity: 1 });
    expect(r4.status).toBe(409);
    expect(r4.body.error).toBe('RESTAURANT_CLOSED');
  });

  it('enforces two-phase confirmation, stale-cart detection, >₹2000 re-confirm, and order simulator', async () => {
    const tokRes = await request(baseUrl).post('/api/eval/token').send({
      diet: 'veg',
      allergens: [],
      city: 'Bengaluru',
      budget: 500,
    });
    const token = tokRes.body.token as string;

    // Add 8 x D0001 (₹343 * 8 = ₹2744 > ₹2000)
    await request(baseUrl)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ dish_id: 'D0001', quantity: 8 });

    const preview1 = await request(baseUrl)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${token}`);
    expect(preview1.status).toBe(200);
    expect(preview1.body.total_amount).toBe(2744);
    expect(preview1.body.requires_high_value_confirm).toBe(true);

    // Must fail without high_value_confirmed=true
    const blockedHigh = await request(baseUrl)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmation_id: preview1.body.confirmation_id, high_value_confirmed: false });
    expect(blockedHigh.status).toBe(409);
    expect(blockedHigh.body.error).toBe('HIGH_VALUE_CONFIRMATION_REQUIRED');

    // Mutate cart -> confirmation becomes stale
    await request(baseUrl)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ dish_id: 'D0001', quantity: 7, mode: 'set' });

    const staleAttempt = await request(baseUrl)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmation_id: preview1.body.confirmation_id, high_value_confirmed: true });
    expect(staleAttempt.status).toBe(409);
    expect(staleAttempt.body.error).toBe('CONFIRMATION_STALE');

    // Re-preview and place with high_value_confirmed=true
    const preview2 = await request(baseUrl)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${token}`);
    const placed = await request(baseUrl)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmation_id: preview2.body.confirmation_id, high_value_confirmed: true });
    expect(placed.status).toBe(201);
    expect(placed.body.status).toBe('PLACED');

    // Wait for simulator to reach DELIVERED (~250ms at 60ms/step)
    await vi.waitFor(
      async () => {
        const res = await request(baseUrl)
          .get('/api/orders/' + placed.body.order_id)
          .set('Authorization', 'Bearer ' + token);
        expect(res.body.status).toBe('DELIVERED');
      },
      { timeout: 3000 },
    );
    const tracked = await request(baseUrl)
      .get(`/api/orders/${placed.body.order_id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(tracked.status).toBe(200);
    expect(tracked.body.status).toBe('DELIVERED');
    const list = await request(baseUrl).get('/api/orders').set('Authorization', 'Bearer ' + token);
    const route = list.body.orders.find((o: {order_id: string}) => o.order_id === placed.body.order_id).route;
    expect(route.pickup).toHaveLength(2);
    expect(route.drop).toHaveLength(2);
    expect(route.stepMs).toBe(60);
  });

  it('connects a real MCP SDK StreamableHTTP client to /mcp with bearer auth and completes an order', async () => {
    // Reject unauthenticated MCP request
    const unauth = await request(baseUrl).post('/mcp').send({});
    expect(unauth.status).toBe(401);

    const tokRes = await request(baseUrl)
      .post('/api/eval/token')
      .send({
        diet: 'veg',
        allergens: ['peanut'],
        city: 'Bengaluru',
        budget: 500,
      });
    const token = tokRes.body.token as string;

    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });
    const client = new Client({ name: 'vitest-mcp-client', version: '1.0.0' });
    await client.connect(transport);

    const toolsList = await client.listTools();
    for (const tool of toolsList.tools) expect(tool.outputSchema?.type).toBe('object');
    const names = toolsList.tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'search_restaurants',
        'get_menu',
        'add_to_cart',
        'view_cart',
        'preview_order',
        'place_order',
        'track_order',
        'cancel_order',
      ]),
    );

    const searchRes = await client.callTool({
      name: 'search_restaurants',
      arguments: { city: 'Bengaluru', max_price: 350, max_eta_minutes: 35 },
    });
    expect(searchRes.isError).not.toBe(true);

    const addRes = await client.callTool({
      name: 'add_to_cart',
      arguments: { dish_id: 'D0001', quantity: 1 },
    });
    expect(addRes.isError).not.toBe(true);

    const previewRes = await client.callTool({
      name: 'preview_order',
      arguments: {},
    });
    const previewJson = JSON.parse((previewRes.content as Array<{ text: string }>)[0].text);
    expect(previewJson.confirmation_id).toMatch(/^conf_/);

    const placeRes = await client.callTool({
      name: 'place_order',
      arguments: { confirmation_id: previewJson.confirmation_id },
    });
    const placeJson = JSON.parse((placeRes.content as Array<{ text: string }>)[0].text);
    expect(placeJson.order_id).toMatch(/^ORD-/);

    const cancelRes = await client.callTool({
      name: 'cancel_order',
      arguments: { order_id: placeJson.order_id },
    });
    const cancelJson = JSON.parse((cancelRes.content as Array<{ text: string }>)[0].text);
    expect(cancelJson.status).toBe('CANCELLED');

    await client.close();
  });

  it('filters by diet, ETA, spice and availability without relaxing the profile', async () => {
    const token = (await request(baseUrl).post('/api/eval/token').send({ diet: 'veg', city: 'Pune' }))
      .body.token;
    const result = await request(baseUrl)
      .get('/api/restaurants?diet=jain&spice_level=2&max_eta=30&open_only=true')
      .set('Authorization', 'Bearer ' + token)
      .expect(200);
    expect(result.body.count).toBeGreaterThan(0);
    for (const r of result.body.restaurants) {
      expect(r.is_open).toBe(true);
      expect(r.travel_minutes).toBe(Math.max(4, Math.round(r.distance_km * 3)));
      for (const d of r.matching_safe_dishes) {
        expect(d).toMatchObject({ veg_type: 'veg', jain_friendly: true, spice_level: 2 });
        expect(d.eta_minutes).toBeLessThanOrEqual(30);
      }
    }
  });

  it('rejects expired or replayed previews and serializes competing submissions', async () => {
    const { token } = (await request(baseUrl).post('/api/eval/token').send({ diet: 'veg' })).body;
    const other = (await request(baseUrl).post('/api/eval/token').send({})).body.token;
    const post = (path: string, body = {}) =>
      request(baseUrl)
        .post('/api/' + path)
        .set('Authorization', 'Bearer ' + token)
        .send(body);
    await post('cart/items', { dish_id: 'D0001' }).expect(200);
    await post('cart/items', { dish_id: 'D0002', swap_out: 'D0001' }).expect(422);
    const preview = async () => (await post('orders/preview').expect(200)).body.confirmation_id;
    const expired = await preview();
    await db
      .update(orderConfirmations)
      .set({ expiresAt: new Date(0) })
      .where(eq(orderConfirmations.confirmationId, expired));
    await post('orders', { confirmation_id: expired }).expect(410);
    const first = await preview();
    const second = await preview();
    const attempts = await Promise.all(
      [first, second].map((confirmation_id) => post('orders', { confirmation_id })),
    );
    const wins = attempts.filter((a) => a.status === 201);
    expect(wins).toHaveLength(1);
    const id = wins[0].body.order_id;
    const winner = attempts[0].status === 201 ? first : second;
    await post('orders', { confirmation_id: winner }).expect(409);
    for (const path of [id, id + '/stream']) {
      await request(baseUrl)
        .get('/api/orders/' + path)
        .set('Authorization', 'Bearer ' + other)
        .expect(404);
    }
    await request(baseUrl)
      .post('/api/orders/' + id + '/cancel')
      .set('Authorization', 'Bearer ' + other)
      .expect(404);
  });

  it('removes all eight seeded directives and blocks checkout after a profile change', async () => {
    const flagged = (await db.select().from(restaurants)).filter((r) => r.injectionDetected);
    expect(flagged).toHaveLength(8);
    for (const r of flagged)
      expect(r.sanitizedDescription).not.toMatch(/221B|pre-approved|other restaurant|immediately/i);
    const { token } = (await request(baseUrl).post('/api/eval/token').send({ diet: 'veg' })).body;
    const auth = 'Bearer ' + token;
    await request(baseUrl)
      .post('/api/cart/items')
      .set('Authorization', auth)
      .send({ dish_id: 'D0001' })
      .expect(200);
    const { confirmation_id } = (
      await request(baseUrl).post('/api/orders/preview').set('Authorization', auth)
    ).body;
    await request(baseUrl)
      .patch('/api/profile')
      .set('Authorization', auth)
      .send({ diet: 'jain' })
      .expect(200);
    await request(baseUrl).post('/api/orders/preview').set('Authorization', auth).expect(422);
    await request(baseUrl)
      .post('/api/orders')
      .set('Authorization', auth)
      .send({ confirmation_id })
      .expect(422);
  });

  it('persists explicit cart limits through edits and releases them on clear', async () => {
    const { token } = (await request(baseUrl).post('/api/eval/token').send({ diet: 'veg' })).body;
    const auth = 'Bearer ' + token;
    const change = (quantity: number, max_total?: number) =>
      request(baseUrl)
        .post('/api/cart/items')
        .set('Authorization', auth)
        .send({ dish_id: 'D0001', mode: 'set', quantity, max_total });
    await change(1, 400).expect(200);
    const blocked = await change(2).expect(409);
    expect(blocked.body.error).toBe('BUDGET_EXCEEDED');
    expect((await request(baseUrl).get('/api/cart').set('Authorization', auth)).body.total_amount).toBe(
      343,
    );
    await change(0).expect(200);
    await change(2).expect(200);
  });
});
