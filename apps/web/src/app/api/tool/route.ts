import { z } from 'zod';
import { connectMcpToolkit } from '@/lib/genie-agent';

// Button actions share the same remote tools. Checkout runs through the chat policy.
const requestSchema = z.object({
  name: z.enum([
    'search_restaurants',
    'get_menu',
    'view_cart',
    'add_to_cart',
    'track_order',
    'cancel_order',
  ]),
  args: z.record(z.unknown()).default({}),
});

const READ_ONLY_TOOLS = new Set(['search_restaurants', 'get_menu', 'view_cart', 'track_order']);

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return Response.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  const input = requestSchema.safeParse(await req.json().catch(() => null));
  if (!input.success) return Response.json({ error: 'INVALID_TOOL' }, { status: 400 });
  const backend = process.env.BACKEND_URL || 'http://127.0.0.1:4000';
  const attempts = READ_ONLY_TOOLS.has(input.data.name) ? 2 : 1;

  for (let i = 0; i < attempts; i++) {
    try {
      const kit = await connectMcpToolkit(backend, token);
      try {
        const value = await kit.call(input.data.name, input.data.args);
        return Response.json(value);
      } finally {
        await kit.close();
      }
    } catch {
      if (i + 1 < attempts) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      return Response.json(
        {
          error: 'UNAVAILABLE',
          message: 'Could not reach the ordering service. Check your session and try again.',
        },
        { status: 502 },
      );
    }
  }
}
