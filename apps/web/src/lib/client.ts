const SAFE_TOOLS = new Set(['view_cart', 'search_restaurants', 'get_menu', 'track_order']);

export async function request(
  path: string,
  token?: string,
  data?: unknown,
  method = data ? 'POST' : 'GET',
) {
  const toolName =
    path === 'tool' && data && typeof data === 'object' && 'name' in data
      ? String((data as { name?: unknown }).name || '')
      : '';
  const canRetry = method === 'GET' || (path === 'tool' && SAFE_TOOLS.has(toolName));

  for (let attempt = 0; attempt < (canRetry ? 2 : 1); attempt++) {
    let res: Response | null = null;
    try {
      res = await fetch('/api/' + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: data ? JSON.stringify(data) : undefined,
        cache: 'no-store',
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      if (attempt === 0 && canRetry) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      const err = Error('Ordering service unavailable. Try again.') as Error & {
        status?: number;
        code?: string;
      };
      err.status = 503;
      throw err;
    }

    if ((res.status === 500 || res.status === 502 || res.status === 503) && attempt === 0 && canRetry) {
      await new Promise((r) => setTimeout(r, 500));
      continue;
    }

    const value = await res.json().catch(() => null);
    if (!value || !res.ok || value.error) {
      const err = Error(value?.message || 'Ordering service unavailable. Try again.') as Error & {
        status?: number;
        code?: string;
      };
      err.status = res.status;
      err.code = value?.error;
      throw err;
    }
    return value;
  }
}

export const tool = (token: string, name: string, args: Record<string, unknown> = {}) =>
  request('tool', token, { name, args });
export const diets: Record<string, string> = {
  veg: 'Vegetarian',
  jain: 'Jain',
  eggetarian: 'Eggetarian',
  nonveg: 'Non-vegetarian',
};
