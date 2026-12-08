export interface JsonFetchResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  isHtmlFallback?: boolean;
}

/**
 * Fetch an API endpoint and safely decode JSON, turning HTML 404/405 pages on
 * static hosts (e.g. GitHub Pages) into explicit fallback errors instead of
 * throwing raw JSON syntax errors like `Unexpected token '<'`.
 */
export async function fetchJsonSafe<T>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<JsonFetchResult<T>> {
  try {
    const res = await fetch(input, init);
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    const rawText = await res.text();
    const trimmed = rawText.trimStart();
    const looksLikeHtml =
      contentType.includes('text/html') ||
      trimmed.startsWith('<!doctype') ||
      trimmed.startsWith('<html') ||
      trimmed.startsWith('<');

    if (looksLikeHtml) {
      return {
        ok: false,
        status: res.status,
        isHtmlFallback: true,
        error:
          'Backend API is not connected to this static GitHub Pages deployment. Run `node scripts/dev.mjs` locally (`http://localhost:5173/terminal`) for live Halo2 proving and Midnight relaying.',
      };
    }

    let parsed: unknown = undefined;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return {
          ok: false,
          status: res.status,
          error: `Unexpected non-JSON response from API (HTTP ${res.status}).`,
        };
      }
    }

    if (!res.ok) {
      const errObj = parsed as { error?: string } | undefined;
      return {
        ok: false,
        status: res.status,
        data: parsed as T,
        error: errObj?.error ?? `Request failed (HTTP ${res.status}).`,
      };
    }

    return { ok: true, status: res.status, data: parsed as T };
  } catch (e: unknown) {
    return {
      ok: false,
      status: 0,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
