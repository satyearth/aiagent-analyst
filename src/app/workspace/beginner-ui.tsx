"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { beginnerUrl, type BeginnerPage } from "./beginner-pages";
import { Glyph } from "./glyph";
import { LoadingState } from "./workspace-state";

export function BeginnerHeader({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return <header className="bn-header">
    <div><h1>{title}</h1><p>{description}</p></div>
    {children && <div className="bn-actions">{children}</div>}
  </header>;
}

export function BeginnerLink({ to, children, primary }: { to: BeginnerPage; children: ReactNode; primary?: boolean }) {
  return <Link className={primary ? "ws-primary" : "ws-tool"} href={beginnerUrl(to)}>{children}</Link>;
}

export function BeginnerEmpty({ title, description }: { title: string; description: string }) {
  return <section className="bn-empty bn-panel">
    <span className="ws-empty-icon"><Glyph name="database" /></span>
    <div><h2>{title}</h2><p>{description}</p></div>
    <BeginnerLink to="upload" primary>Upload your data</BeginnerLink>
  </section>;
}

export const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

export function useBeginnerResource<Input, Output>(input: Input, load: (input: Input) => Promise<Output>) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ input: Input; attempt: number; data?: Output; error?: string }>();
  useEffect(() => {
    let live = true;
    void load(input).then(data => {
      if (live) setState({ input, attempt, data });
    }, error => {
      if (live) setState({ input, attempt, error: errorText(error) });
    });
    return () => { live = false; };
  }, [input, load, attempt]);
  return {
    ...(state?.input === input && state?.attempt === attempt ? state : undefined),
    retry: () => setAttempt(count => count + 1),
  };
}

export function BeginnerPending({ error, retry, busy }: { error?: string; retry: () => void; busy: string }) {
  return error
    ? <div className="bn-panel bn-stack"><p role="alert">{error}</p><div><button className="ws-tool" onClick={retry}>Try again</button></div></div>
    : <LoadingState>{busy}</LoadingState>;
}
