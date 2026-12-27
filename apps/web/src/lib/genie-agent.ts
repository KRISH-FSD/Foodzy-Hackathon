import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { type LanguageModelV1 } from 'ai';

export interface GenieUserProfile {
  id: string;
  name: string;
  city: string;
  address: string;
  diet: string;
  allergens: string[];
  default_budget: number;
}

export interface PreferenceMemorySummary {
  has_history: boolean;
  recent_orders: Array<{
    order_id: string;
    restaurant_id: string;
    restaurant_name: string;
    status: string;
    total_amount: number;
    items: Array<{ dish_id: string; dish_name: string; quantity: number }>;
  }>;
}

export type CloudProviderName = 'gemini' | 'groq' | 'openrouter';

export interface ResolvedModel {
  model: LanguageModelV1;
  provider: CloudProviderName;
  modelName: string;
}

function buildProviderModel(provider: CloudProviderName): ResolvedModel | null {
  const geminiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || '').trim();
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  const openrouterKey = (process.env.OPENROUTER_API_KEY || '').trim();

  if (provider === 'gemini' && geminiKey) {
    const modelName = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
    const google = createGoogleGenerativeAI({ apiKey: geminiKey });
    return { model: google(modelName), provider: 'gemini', modelName };
  }

  if (provider === 'groq' && groqKey) {
    const modelName = (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim();
    const groq = createGroq({ apiKey: groqKey });
    return { model: groq(modelName), provider: 'groq', modelName };
  }

  if (provider === 'openrouter' && openrouterKey) {
    const modelName = (process.env.OPENROUTER_MODEL || 'google/gemini-2.5-flash').trim();
    const openrouter = createOpenAICompatible({
      name: 'openrouter',
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: openrouterKey,
    });
    return { model: openrouter(modelName), provider: 'openrouter', modelName };
  }

  return null;
}

export function resolveLanguageModelCandidates(): ResolvedModel[] {
  const preferred = (process.env.LLM_PROVIDER || '').trim().toLowerCase();
  const all: CloudProviderName[] = ['gemini', 'groq', 'openrouter'];
  const ordered: CloudProviderName[] =
    preferred === 'gemini' || preferred === 'groq' || preferred === 'openrouter'
      ? [preferred, ...all.filter((p) => p !== preferred)]
      : all;

  const candidates: ResolvedModel[] = [];
  for (const name of ordered) {
    const resolved = buildProviderModel(name);
    if (resolved) candidates.push(resolved);
  }
  return candidates;
}

export function resolveLanguageModel(): ResolvedModel {
  const candidates = resolveLanguageModelCandidates();
  if (candidates.length > 0) {
    return candidates[0];
  }

  throw new Error(
    'No LLM API key configured. Set GEMINI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY in .env.',
  );
}

export async function connectMcpToolkit(backendUrl: string, bearerToken: string) {
  const client = new Client({ name: 'twiggy-genie-web-agent', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${backendUrl}/mcp`), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
  });

  await client.connect(transport);

  async function callMcp(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args });
    const textPart = (result.content as Array<{ type: string; text?: string }>)?.find(
      (c) => c.type === 'text' && typeof c.text === 'string',
    );
    if (textPart?.text) {
      try {
        return JSON.parse(textPart.text);
      } catch {
        return { error: 'MCP_ERROR', message: 'The tool could not process that request.' };
      }
    }
    return result.structuredContent ?? result;
  }

  return { call: callMcp, close: () => client.close() };
}
