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

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return Response.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  const input = requestSchema.safeParse(await req.json().catch(() => null));
  if (!input.success) return Response.json({ error: 'INVALID_TOOL' }, { status: 400 });
  try {
    const kit = await connectMcpToolkit(process.env.BACKEND_URL || 'http://127.0.0.1:4000', token);
    try {
      const value = await kit.call(input.data.name, input.data.args);
      return Response.json(value);
    } finally {
      await kit.close();
    }
  } catch {
    return Response.json(
      {
        error: 'UNAVAILABLE',
        message: 'Could not reach the ordering service. Check your session and try again.',
      },
      { status: 502 },
    );
  }
}
