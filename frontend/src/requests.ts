import { useEffect, useRef, useState } from "react";
import { api, StaleRequest, sessionVersion, subscribeSession } from "./api";
export function useRequests() {
  const controller = useRef(new AbortController());
  useEffect(() => {
    if (controller.current.signal.aborted)
      controller.current = new AbortController();
    const owned = controller.current;
    return () => owned.abort();
  }, []);
  return <T = any>(path: string, method = "GET", body?: unknown) =>
    api<T>(path, method, body, controller.current.signal);
}
export function useOperation() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const retry = useRef<{ owner: number; fn: () => Promise<void> } | null>(null);
  const alive = useRef(true),
    pending = useRef(new Set<number>()),
    operation = useRef(0);
  const reset = () => {
    operation.current++;
    retry.current = null;
    pending.current.clear();
    if (alive.current) {
      setBusy(false);
      setError("");
    }
  };
  useEffect(() => {
    alive.current = true;
    const unsubscribe = subscribeSession(reset);
    return () => {
      alive.current = false;
      unsubscribe();
      reset();
    };
  }, []);
  const run = async (fn: () => Promise<void>) => {
    if (!alive.current) return;
    const id = ++operation.current,
      owner = sessionVersion();
    retry.current = { owner, fn };
    setError("");
    pending.current.add(id);
    setBusy(true);
    try {
      await fn();
      if (
        alive.current &&
        owner === sessionVersion() &&
        id === operation.current
      )
        retry.current = null;
    } catch (e) {
      if (
        alive.current &&
        owner === sessionVersion() &&
        id === operation.current &&
        !(e instanceof StaleRequest)
      ) {
        setError(e instanceof Error ? e.message : "Request failed.");
      }
    } finally {
      pending.current.delete(id);
      if (alive.current && owner === sessionVersion())
        setBusy(pending.current.size > 0);
    }
  };
  return {
    busy,
    error,
    run,
    retry: () => {
      const task = retry.current;
      // Validate before invoking the closure: it may perform a destructive mutation.
      if (!alive.current || !task || task.owner !== sessionVersion()) {
        reset();
        return Promise.resolve();
      }
      return run(task.fn);
    },
  };
}
