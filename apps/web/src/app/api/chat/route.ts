import { createDataStreamResponse, formatDataStreamPart } from 'ai';
import { createHmac, randomBytes } from 'node:crypto';
import { PaymentMethodEnum } from '@twiggy/shared';
import { z } from 'zod';
import { prepareRequest, localizedReply } from '@/lib/indic';
import { resolveLanguageModelCandidates } from '@/lib/genie-agent';
import { runTurn, type Pending } from '@/lib/turn';

export function GET() {
  const mode = (process.env.LLM_PROVIDER || 'local').trim().toLowerCase();
  const candidates = resolveLanguageModelCandidates().map((c) => ({
    provider: c.provider,
    model: c.modelName,
  }));
  return Response.json(
    {
      llm_mode: mode,
      active_cloud_provider: mode === 'local' ? null : (candidates[0] ?? null),
      configured_providers: candidates,
      sarvam_speech_enabled: Boolean((process.env.SARVAM_API_KEY || '').trim()),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export const maxDuration = 60;
const backend = process.env.BACKEND_URL || 'http://127.0.0.1:4000';
const globalForSecret = globalThis as typeof globalThis & { __twiggyChatSecret?: Buffer };
const secret =
  process.env.JWT_SECRET || (globalForSecret.__twiggyChatSecret ??= randomBytes(48));
const sign = (id: string, state: Pending) =>
  createHmac('sha256', secret)
    .update(JSON.stringify(['genie-checkout', id, state]))
    .digest('base64url');

const input = z.object({
  language: z.string().max(16).optional(),
  payment_method: PaymentMethodEnum.optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string(),
        annotations: z.array(z.unknown()).optional(),
      }),
    )
    .min(1),
});
const ticket = z.object({
  state: z.object({
    confirmation_id: z.string(),
    total_amount: z.number(),
    requires_high_value_confirm: z.boolean(),
    second: z.boolean().optional(),
    payment_method: PaymentMethodEnum.optional(),
  }),
  signature: z.string(),
});

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return new Response('Sign in to continue.', { status: 401 });
  const data = input.safeParse(await req.json().catch(() => null));
  if (!data.success) return new Response('Invalid conversation.', { status: 400 });
  const last = data.data.messages.at(-1)!;
  if (last.role !== 'user' || !last.content.trim() || last.content.length > 1500)
    return new Response('Send a short request.', { status: 400 });
  const headers = { Authorization: 'Bearer ' + token };
  const [me, memory] = await Promise.all(
    ['/api/auth/me', '/api/preferences/memory'].map((path) =>
      fetch(backend + path, {
        headers, cache: 'no-store', signal: AbortSignal.timeout(8000),
      }).catch(() => null),
    ),
  );
  if (!me || me.status >= 500)
    return new Response('Ordering service unavailable. Please try again.', { status: 503 });
  if (!me.ok) return new Response('Session expired. Please sign in again.', { status: 401 });
  const { user } = await me.json();
  const recent = memory?.ok ? await memory.json() : null;
  const previous = data.data.messages.at(-2);
  const info = ticket.safeParse(previous?.annotations?.at(-1));
  const pending =
    previous?.role === 'assistant' &&
    info.success &&
    sign(user.id, info.data.state) === info.data.signature
      ? info.data.state
      : undefined;
  return createDataStreamResponse({
    async execute(stream) {
      const {lang, words, message}=await prepareRequest(last.content,data.data.language);
      const reply = await runTurn(
        backend,
        token,
        user,
        message,
        pending,
        (event) => {
          if (event.result === undefined)
            stream.write(
              formatDataStreamPart('tool_call', {
                toolCallId: event.id,
                toolName: event.name,
                args: event.args,
              }),
            );
          else
            stream.write(
              formatDataStreamPart('tool_result', { toolCallId: event.id, result: event.result }),
            );
        },
        recent,
        data.data.payment_method,
      );
      const answer=localizedReply(reply.text,reply.kind,lang,words);
      for (const chunk of answer.match(/\S+\s*/g) || []) {
        if (req.signal.aborted) return;
        stream.write(formatDataStreamPart('text', chunk));
        await new Promise((resolve) => setTimeout(resolve, 14));
      }
      if (reply.cards.length) stream.writeMessageAnnotation({cards: reply.cards});
      if (reply.next)
        stream.writeMessageAnnotation({
          state: { ...reply.next },
          signature: sign(user.id, reply.next),
        });
      stream.write(formatDataStreamPart('finish_message', { finishReason: 'stop' }));
    },
    onError(error) {
      if (error instanceof Error && error.message.includes('No LLM API key'))
        return 'Selected AI provider has no key. Configure its key or select local mode.';
      return 'Genie lost the connection. Check your cart and orders before retrying.';
    },
  });
}
