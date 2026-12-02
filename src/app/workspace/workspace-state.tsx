import Link from "next/link";
import type { ReactNode } from "react";
import { Glyph } from "./glyph";
import type { ModuleId } from "./modules";

export function ImportState({ module, message, action = "Import dataset", children }: { module: ModuleId; message: string; action?: string; children?: ReactNode }) {
  return <section className="ws-empty ws-placeholder" aria-label="No dataset selected">
    <span className="ws-empty-icon"><Glyph name={module} /></span>
    <h2>No dataset selected</h2>
    <p>{message}</p>
    <div className="ws-empty-actions"><Link href="/workspace/import-data" className="ws-primary">{action}</Link>{children}</div>
  </section>;
}

export function LoadingState({ children }: { children: string }) {
  return <div className="ws-opening" role="status"><span>{children}</span><i aria-hidden="true" /><i aria-hidden="true" /><i aria-hidden="true" /></div>;
}
