import assert from 'node:assert/strict';
import test from 'node:test';
import { interpret } from '../apps/web/src/lib/intent.js';

process.env.LLM_PROVIDER = 'local';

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
