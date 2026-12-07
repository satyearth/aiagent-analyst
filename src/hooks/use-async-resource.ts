"use client";

import { useEffect, useState } from "react";

export const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

export function useAsyncResource<Input, Output>(input: Input, load: (input: Input) => Promise<Output>) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ input: Input; attempt: number; data?: Output; error?: string }>();
  useEffect(() => {
    let live = true;
    void load(input).then(
      data => { if (live) setState({ input, attempt, data }); },
      error => { if (live) setState({ input, attempt, error: errorText(error) }); },
    );
    return () => { live = false; };
  }, [input, load, attempt]);
  return {
    ...(state?.input === input && state?.attempt === attempt ? state : undefined),
    retry: () => setAttempt(count => count + 1),
  };
}
