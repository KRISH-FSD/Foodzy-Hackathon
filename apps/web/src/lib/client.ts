export async function request(
  path: string,
  token?: string,
  data?: unknown,
  method = data ? 'POST' : 'GET',
) {
  const res = await fetch('/api/' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  });
  const value = await res.json().catch(() => null);
  if (!value || !res.ok || value.error)
    throw Error(value?.message || 'Ordering service unavailable. Try again.');
  return value;
}

export const tool = (token: string, name: string, args: Record<string, unknown> = {}) =>
  request('tool', token, { name, args });
export const diets: Record<string, string> = {
  veg: 'Vegetarian',
  jain: 'Jain',
  eggetarian: 'Eggetarian',
  nonveg: 'Non-vegetarian',
};
