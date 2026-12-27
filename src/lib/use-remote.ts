"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiClientError } from "@/lib/api";

export interface RemoteState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/**
 * Fetch data from a signed-in API route. Disabled (and idle) when there is no
 * session or the browser is offline; a network failure surfaces a clear,
 * retryable message rather than an empty screen.
 */
export function useRemote<T>(
  fetcher: (() => Promise<T>) | null,
  deps: ReadonlyArray<unknown>,
  enabled = true,
): RemoteState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(enabled && fetcher !== null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    if (!enabled || !fetcher) {
      return;
    }
    let cancelled = false;
    // Defer to a microtask so the effect body never calls setState synchronously.
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setLoading(true);
      setError(null);
      fetcher()
        .then((result) => {
          if (cancelled) return;
          setData(result);
          setLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setLoading(false);
          if (err instanceof DOMException && err.name === "AbortError") return;
          if (err instanceof ApiClientError) {
            setError(err.isNetwork ? "You appear to be offline. Reconnect and try again." : err.message);
          } else {
            setError("Something went wrong. Please try again.");
          }
        });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, nonce, ...deps]);

  return { data, loading: enabled ? loading : false, error, reload };
}
