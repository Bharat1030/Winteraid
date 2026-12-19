import { fetchAuthSession } from 'aws-amplify/auth';
import { API_URL } from './config';

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function idToken() {
  const session = await fetchAuthSession(); // refreshes an expired token automatically
  return session.tokens?.idToken?.toString() ?? null;
}

async function request(method, path, { body, auth = false, headers = {} } = {}) {
  const h = { ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (auth) {
    const token = await idToken();
    if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'Please sign in to continue.');
    h.Authorization = `Bearer ${token}`;
  }
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: h,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection and try again.');
  }
  let json = null;
  try { json = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const e = json?.error;
    throw new ApiError(res.status, e?.code ?? 'ERROR',
      e?.message ?? json?.message ?? `Request failed (${res.status}).`, e?.details);
  }
  return json; // { data, count?, ... }
}

export const api = {
  get: (path, opts) => request('GET', path, opts),
  post: (path, body, opts) => request('POST', path, { ...opts, body }),
  put: (path, body, opts) => request('PUT', path, { ...opts, body }),
};