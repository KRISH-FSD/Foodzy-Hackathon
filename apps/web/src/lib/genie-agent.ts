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

export function resolveLanguageModel(): { model: LanguageModelV1; provider: string; modelName: string } {
  const preferred = (process.env.LLM_PROVIDER || '').toLowerCase();
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  const openrouterKey = process.env.OPENROUTER_API_KEY;

  if ((preferred === 'gemini' || !preferred) && geminiKey) {
    const modelName = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const google = createGoogleGenerativeAI({ apiKey: geminiKey });
    return { model: google(modelName), provider: 'gemini', modelName };
  }

  if ((preferred === 'groq' || !preferred) && groqKey) {
    const modelName = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
    const groq = createGroq({ apiKey: groqKey });
    return { model: groq(modelName), provider: 'groq', modelName };
  }

  if ((preferred === 'openrouter' || !preferred) && openrouterKey) {
    const modelName = process.env.OPENROUTER_MODEL || 'google/gemini-2.5-flash';
    const openrouter = createOpenAICompatible({
      name: 'openrouter',
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: openrouterKey,
    });
    return { model: openrouter(modelName), provider: 'openrouter', modelName };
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
