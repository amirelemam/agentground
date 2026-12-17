export const token = new URLSearchParams(location.search).get('token');

export type ApiError = { status: number; error: string };

export async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: { 'x-agentground-token': token ?? '', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw { status: 0, error: 'network error' } satisfies ApiError;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw { status: res.status, error: data.error ?? res.statusText } satisfies ApiError;
  return data as T;
}
