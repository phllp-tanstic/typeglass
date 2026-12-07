"use client";

import { useCallback, useEffect, useState } from "react";

type ReadState<T> =
  | {
      readonly status: "loading";
      readonly data: undefined;
      readonly error: undefined;
    }
  | { readonly status: "success"; readonly data: T; readonly error: undefined }
  | {
      readonly status: "error";
      readonly data: undefined;
      readonly error: unknown;
    };

export type RealmReadResult<T> = ReadState<T> & {
  readonly refetch: () => void;
};

interface Request<Args extends unknown[], T> {
  readonly read: (...args: Args) => Promise<T>;
  readonly args: Args;
}

interface Snapshot<Args extends unknown[], T> {
  readonly request: Request<Args, T>;
  readonly state: ReadState<T>;
}

const loading = {
  status: "loading",
  data: undefined,
  error: undefined,
} as const;

/** Run a stable generated reader with its typed arguments. Refetch starts a new read. */
export function useRealmRead<Args extends unknown[], T>(
  read: (...args: Args) => Promise<T>,
  ...args: NoInfer<Args>
): RealmReadResult<T> {
  const [snapshot, setSnapshot] = useState<Snapshot<Args, T>>(() => ({
    request: { read, args },
    state: loading,
  }));
  let current = snapshot;
  if (
    snapshot.request.read !== read ||
    snapshot.request.args.length !== args.length ||
    args.some((arg, index) => !Object.is(arg, snapshot.request.args[index]))
  ) {
    // Reset before committing children so the previous inputs' data is never shown.
    current = { request: { read, args }, state: loading };
    setSnapshot(current);
  }
  const { request, state } = current;

  const refetch = useCallback(() => {
    setSnapshot(({ request }) => ({ request: { ...request }, state: loading }));
  }, []);

  useEffect(() => {
    let active = true;
    function settle(state: ReadState<T>) {
      if (active) {
        setSnapshot((latest) =>
          latest.request === request ? { request, state } : latest,
        );
      }
    }
    async function execute() {
      try {
        const data = await request.read(...request.args);
        settle({ status: "success", data, error: undefined });
      } catch (error) {
        settle({ status: "error", data: undefined, error });
      }
    }
    void execute();
    return () => {
      active = false;
    };
  }, [request]);

  return { ...state, refetch };
}
