import { useEffect, useRef, useState } from "react";
import { api, StaleRequest, sessionVersion } from "./api";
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
  const retry = useRef<null | (() => Promise<void>)>(null);
  const alive = useRef(true),
    pending = useRef(0),
    operation = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      operation.current++;
      retry.current = null;
    };
  }, []);
  const run = async (fn: () => Promise<void>) => {
    const id = ++operation.current,
      owner = sessionVersion();
    retry.current = fn;
    setError("");
    pending.current++;
    setBusy(true);
    try {
      await fn();
      if (alive.current && id === operation.current) retry.current = null;
    } catch (e) {
      if (
        alive.current &&
        owner === sessionVersion() &&
        id === operation.current &&
        !(e instanceof StaleRequest)
      )
        setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      pending.current--;
      if (alive.current) setBusy(pending.current > 0);
    }
  };
  return {
    busy,
    error,
    run,
    retry: () => (retry.current ? run(retry.current) : Promise.resolve()),
  };
}
