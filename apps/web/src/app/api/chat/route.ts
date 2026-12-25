import { convertToCoreMessages, streamText } from 'ai';
import {
  buildGenieSystemPrompt,
  connectMcpToolkit,
  resolveLanguageModel,
  type GenieUserProfile,
  type PreferenceMemorySummary,
} from '@/lib/genie-agent';

export const maxDuration = 60;

export async function POST(req: Request) {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
    return new Response(
      JSON.stringify({ error: 'UNAUTHORIZED', message: 'Missing Bearer token.' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const token = authHeader.slice(7).trim();
  const backendUrl = process.env.BACKEND_URL || 'http://localhost:4000';

  const meRes = await fetch(`${backendUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!meRes.ok) {
    return new Response(
      JSON.stringify({ error: 'UNAUTHORIZED', message: 'Invalid or expired session token.' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }
  const { user } = (await meRes.json()) as { user: GenieUserProfile };

  let memory: PreferenceMemorySummary | null = null;
  try {
    const memRes = await fetch(`${backendUrl}/api/preferences/memory`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (memRes.ok) {
      memory = (await memRes.json()) as PreferenceMemorySummary;
    }
  } catch {
    memory = null;
  }

  let resolvedModel;
  try {
    resolvedModel = resolveLanguageModel();
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: 'LLM_NOT_CONFIGURED',
        message: err instanceof Error ? err.message : 'LLM API key missing.',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const body = await req.json();
  const toolkit = await connectMcpToolkit(backendUrl, token);

  try {
    const result = streamText({
      model: resolvedModel.model,
      system: buildGenieSystemPrompt(user, memory),
      messages: convertToCoreMessages(body.messages),
      tools: toolkit.tools,
      maxSteps: 8,
      onFinish: async () => {
        await toolkit.close();
      },
    });

    return result.toDataStreamResponse();
  } catch (err) {
    await toolkit.close();
    return new Response(
      JSON.stringify({
        error: 'AGENT_ERROR',
        message: err instanceof Error ? err.message : 'Failed to stream Genie response',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
