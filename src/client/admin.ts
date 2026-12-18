export class AdminError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export interface AdminClient {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body: object): Promise<T>;
}

export function createAdminClient(adminPort: number): AdminClient {
  const base = `http://127.0.0.1:${adminPort}/admin`;

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${base}${path}`, init);
    } catch {
      throw new AdminError(`cannot reach the node admin API at ${base}, is it running?`);
    }
    const body: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      const reason = (body as { error?: string } | undefined)?.error ?? response.statusText;
      throw new AdminError(`${path} failed: ${reason}`, response.status);
    }
    return body as T;
  }

  return {
    get: (path) => request(path),
    post: (path, body) =>
      request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  };
}
