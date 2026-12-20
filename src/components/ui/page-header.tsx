"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Dataset } from "@/lib/storage/catalog";
import { Glyph } from "./glyph";
import { LoadingState } from "./state-notice";
import { WorkbookTabs } from "./workbook-tabs";

export function PageHeader({ title, description, data, children }: {
  title: string;
  description: string;
  stage?: string;
  data?: Dataset;
  children?: ReactNode;
}) {
  return (
    <>
      <header className="bn-header">
        <div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {children && <div className="bn-actions">{children}</div>}
      </header>
      {data && <WorkbookTabs data={data} />}
    </>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <section className="bn-empty bn-panel">
      <span className="ws-empty-icon"><Glyph name="spreadsheet" /></span>
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      <div className="bn-actions">
        <Link className="ws-primary" href="/upload">Upload Excel workbook</Link>
        <Link className="ws-tool" href="/files">Open My Files</Link>
      </div>
    </section>
  );
}

export function PendingState({ error, retry, busy }: { error?: string; retry: () => void; busy: string }) {
  return error
    ? <div className="bn-panel bn-stack"><p role="alert">{error}</p><div><button className="ws-tool" onClick={retry}>Try again</button></div></div>
    : <LoadingState>{busy}</LoadingState>;
}
