import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveLanguageModel,
  resolveLanguageModelCandidates,
} from '../apps/web/src/lib/genie-agent.js';
import { interpret } from '../apps/web/src/lib/intent.js';

const savedEnv = { ...process.env };

function resetProviderEnv() {
  delete process.env.LLM_PROVIDER;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  delete process.env.GROQ_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.GEMINI_MODEL;
  delete process.env.GROQ_MODEL;
  delete process.env.OPENROUTER_MODEL;
}

test('orders preferred provider first and preserves fallback candidates', () => {
  resetProviderEnv();
  process.env.LLM_PROVIDER = 'groq';
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  process.env.GROQ_API_KEY = 'test-groq-key';

  const candidates = resolveLanguageModelCandidates();
  assert.deepEqual(
    candidates.map((c) => c.provider),
    ['groq', 'gemini'],
  );
  assert.equal(resolveLanguageModel().provider, 'groq');
  assert.equal(resolveLanguageModel().modelName, 'llama-3.3-70b-versatile');

  process.env.LLM_PROVIDER = 'gemini';
  const geminiFirst = resolveLanguageModelCandidates();
  assert.deepEqual(
    geminiFirst.map((c) => c.provider),
    ['gemini', 'groq'],
  );
  assert.equal(resolveLanguageModel().modelName, 'gemini-2.5-flash');
});

test('falls back safely to local intent rules when cloud provider fails', async () => {
  resetProviderEnv();
  process.env.LLM_PROVIDER = 'groq';
  process.env.GROQ_API_KEY = 'invalid-test-key';

  const plan = await interpret('order two masala dosas under 500', null);
  assert.equal(plan.provider, 'local');
  assert.equal(plan.quantity, 2);
  assert.equal(plan.budget, 500);
  assert.equal(plan.filters.query, 'masala dosa');
});

test.after(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in savedEnv)) delete process.env[key];
  }
  Object.assign(process.env, savedEnv);
});
