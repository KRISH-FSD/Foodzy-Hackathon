import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { interpret } from '../apps/web/src/lib/intent.js';
import { runTurn } from '../apps/web/src/lib/turn.js';
import { createApp } from '../apps/server/src/app.js';
import { initDatabase, seedDatabase, closeDatabase } from '../apps/server/src/db/index.js';

process.env.LLM_PROVIDER = 'local';

type RestaurantRow = { id: string; name: string; city: string; is_open: boolean };
type DishRow = { id: string; name: string; restaurant_id: string };
const restaurants: RestaurantRow[] = JSON.parse(readFileSync('data/restaurants.json', 'utf8'));
const dishes: DishRow[] = JSON.parse(readFileSync('data/dishes.json', 'utf8'));

test('every catalog row preserves its dish, variant, restaurant and count by name and ID', async () => {
  assert.equal(dishes.length, 3000);
  assert.equal(restaurants.length, 120);
  for (const dish of dishes) {
    const shop = restaurants.find((r) => r.id === dish.restaurant_id)!;
    const prompt = 'Order two ' + dish.name + ' from ' + shop.name + ' please';
    const plan = await interpret(prompt, null);
    const name = plan.filters.query + (plan.variant ? ' (' + plan.variant + ')' : '');
    assert.equal(name, dish.name.toLowerCase(), prompt);
    assert.equal(plan.shop, shop.name.toLowerCase(), prompt);
    assert.equal(plan.quantity, 2, prompt);
    assert.equal(plan.ambiguous, false, prompt);
    const idPlan = await interpret('add ' + dish.id + ' at ' + shop.id, null);
    assert.equal(idPlan.filters.query, dish.id.toLowerCase());
    assert.equal(idPlan.shop, shop.id.toLowerCase());
    assert.equal(idPlan.quantity, 1);
  }
});

test('Chennai regressions and all 120 restaurants through MCP', async (t) => {
  const db = await initDatabase({ inMemory: true });
  t.after(closeDatabase);
  await seedDatabase(db);
  const server = createApp(db).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  async function guest(city: string) {
    const profile = await fetch(base + '/api/eval/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ city, diet: 'nonveg', allergens: [] }),
    });
    assert.ok(profile.ok);
    return profile.json();
  }
  const { token, user } = await guest('Chennai');
  const ask = (message: string) => runTurn(base, token, user, message);
  for (const prompt of [
    'order masala dosa and medu vada',
    'order large combo rava upma',
    'order sushi under 400',
    'add lemon rice from R042 or R018',
  ]) {
    const result = await ask(prompt);
    assert.equal(result.kind, 'clarify', prompt);
    assert.ok(!result.calls.includes('add_to_cart'));
  }
  const unclear = await ask('order rava maa under 500');
  assert.equal(unclear.kind, 'clarify');
  assert.ok(!unclear.calls.includes('add_to_cart'));
  const options = await ask('ORDER RAVA UPMA');
  assert.equal(options.kind, 'options');
  assert.ok(new Set(options.cards.map((c) => c.shop)).size >= 2);
  assert.ok(options.cards.every((c) => c.name === 'Rava Upma'));
  assert.ok(!options.calls.includes('add_to_cart'));
  for (const dish of ['paneer tikka', 'rava upma combo']) {
    const unavailable = await ask('order ' + dish + ' from Biryani Co 42');
    assert.equal(unavailable.kind, 'alternative');
    assert.ok(!unavailable.calls.includes('add_to_cart'));
  }
  const preview = await ask('order two large rava upma from Biryani Co 42');
  assert.equal(preview.kind, 'preview');
  assert.ok(preview.text.includes('2 × Rava Upma (Large)'));
  assert.ok(preview.text.includes('Biryani Co 42'));
  const mismatch = await ask('remove lemon rice');
  assert.ok(!mismatch.calls.includes('add_to_cart'));
  for (const prompt of ['swap lemon rice for idli sambar', 'swap upma for masala dosa']) {
    const result = await ask(prompt);
    assert.ok(!result.calls.includes('add_to_cart'), prompt);
  }
  const swapped = await ask('swap upma for idli sambar');
  assert.ok(swapped.text.includes('2 × Idli Sambar'));
  const byId = await ask('add D1028 at R042');
  assert.ok(byId.text.includes('1 × Medu Vada'));
  const wrongShop = await ask('add D1028 from R018');
  assert.ok(!wrongShop.calls.includes('add_to_cart'));

  for (const shop of restaurants) {
    const session = await guest(shop.city);
    const menu = dishes.filter((d) => d.restaurant_id === shop.id);
    const dish = menu[Number(shop.id.slice(1)) % menu.length];
    const prompt = 'From ' + shop.name + ', order two ' + dish.name;
    const added: unknown[] = [];
    const result = await runTurn(base, session.token, session.user, prompt, undefined, (event) => {
      if (event.name === 'add_to_cart' && !event.result) added.push(event.args.dish_id);
    });
    if (!shop.is_open) {
      assert.deepEqual(added, [], prompt);
      assert.equal(result.kind, 'alternative', prompt);
      continue;
    }
    assert.equal(result.kind, 'preview', prompt + ' / ' + result.text);
    assert.equal(added.length, 1, prompt);
    assert.ok(menu.some((d) => d.id === added[0] && d.name === dish.name), prompt);
    assert.ok(result.text.includes('2 × ' + dish.name), prompt);
  }
});

for (const phrase of ['budget of 500', 'max 500', 'up to 500', 'less than 500', 'under ₹500']) {
  test(`separates portions from ${phrase}`, async () => {
    const plan = await interpret(`${phrase}, order two dosas`, null);
    assert.equal(plan.budget, 500);
    assert.equal(plan.quantity, 2);
  });
}

test('fractional rating and ETA do not add portions', async () => {
  const plan = await interpret('dosa with 4.5 stars within 30 minutes', null);
  assert.equal(plan.quantity, 1);
  assert.equal(plan.filters.min_rating, 4.5);
  assert.equal(plan.filters.max_eta, 30);
  assert.equal(plan.budget || 0, 0);
});

test('recognizes speed/ETA prompts without treating speed as dish query', async () => {
  const plan = await interpret('order any speed that arrives in 20 minutes', null);
  assert.equal(plan.actionable, true);
  assert.equal(plan.fast, true);
  assert.equal(plan.filters.max_eta, 20);
  assert.equal(plan.filters.query, undefined);
});

test('maps sweet prompts to Desserts cuisine', async () => {
  const plan = await interpret('order any sweet under 200 that arrives in 20 minutes', null);
  assert.equal(plan.actionable, true);
  assert.equal(plan.filters.cuisine, 'Desserts');
  assert.equal(plan.filters.max_eta, 20);
  assert.equal(plan.budget, 200);
  assert.equal(plan.filters.query, undefined);
});

test('keeps unlisted dish names instead of dropping them', async () => {
  const pizza = await interpret('do you have pizza under 200?', null);
  assert.equal(pizza.filters.query, 'pizza');
  assert.equal(pizza.budget, 200);

  const shawarma = await interpret('order chicken shawarma', null);
  assert.equal(shawarma.filters.query, 'chicken shawarma');
});

test('normalizes veg biryani alias to catalog name', async () => {
  const plan = await interpret('veg biryani for two', null);
  assert.equal(plan.filters.query, 'veg dum biryani');
  assert.equal(plan.quantity, 2);
});
