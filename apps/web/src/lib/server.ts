/**
 * Where the API is and how requests authenticate. In the browser: this origin and the
 * session cookie. In the desktop app: the paired server's origin and a device token
 * (kept in the OS keychain, see src/desktop).
 */
export interface Connection {
  /** "" for this origin, or e.g. "https://wisp.example.com". */
  origin: string;
  token: string | null;
}

let conn: Connection = { origin: "", token: null };

export const connection = (): Connection => conn;
export function setConnection(next: Connection): void {
  conn = { origin: next.origin.replace(/\/+$/, ""), token: next.token };
}

/** Full URL of an API path such as "/me". */
export const apiUrl = (path: string): string => `${conn.origin}/api${path}`;

export const authHeaders = (): Record<string, string> =>
  conn.token ? { authorization: `Bearer ${conn.token}` } : {};

/** fetch() against the API with the right credentials. */
export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(apiUrl(path), {
    // Cookies only for this origin; the desktop app sends its token instead.
    credentials: conn.origin ? "omit" : "same-origin",
    ...init,
    headers: { ...authHeaders(), ...(init.headers as Record<string, string> | undefined) },
  });
}
