const UA = 'DevBrief-AI/0.1 (+https://github.com/devbrief-ai)';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchText(
  url: string,
  opts: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  } = {},
): Promise<string> {
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? 15_000;

  const doFetch = async () => {
    const res = await fetchImpl(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': UA,
        'Accept': '*/*',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
    }
    return res.text();
  };

  try {
    return await doFetch();
  } catch (err) {
    // One retry on network error or HTTP >= 500
    const isRetryable =
      err instanceof Error &&
      (err.message.startsWith('HTTP 5') || !err.message.startsWith('HTTP '));
    if (!isRetryable) throw err;

    await sleep(500);
    return doFetch();
  }
}
