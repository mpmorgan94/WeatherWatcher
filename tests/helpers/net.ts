import { vi } from 'vitest';

export type Handler = (url: URL, init?: RequestInit) => Response | Promise<Response>;
export interface Call { url: URL; init?: RequestInit }

/** Route global fetch to handlers; anything unmatched fails loudly (no real network in unit tests). */
export function mockFetch(routes: Array<[string | RegExp, Handler]>) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: any, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    calls.push({ url, init });
    for (const [m, h] of routes) if (typeof m === 'string' ? url.href.includes(m) : m.test(url.href)) return h(url, init);
    return new Response(`unmocked ${url.href}`, { status: 599 });
  }));
  return calls;
}

export const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
