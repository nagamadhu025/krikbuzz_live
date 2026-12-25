export const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
export const wsUrl = (since: number | null) => {
  const base = (API || window.location.origin).replace(/^http/, 'ws');
  return `${base}/ws?matchId=demo${since === null ? '' : `&since=${since}`}`;
};

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function api<T>(path: string, options: { body?: unknown; token?: string } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}/api${path}`, {
      method: options.body === undefined ? 'GET' : 'POST',
      headers: {
        ...(options.body !== undefined && { 'content-type': 'application/json' }),
        ...(options.token && { authorization: `Bearer ${options.token}` }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || 'Something went wrong. Try again.', res.status);
  return data as T;
}

/** localStorage that never throws (private mode, full quota). */
export const store = {
  get<T>(key: string): T | null { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } },
  set(key: string, value: unknown) {
    try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
  },
};
