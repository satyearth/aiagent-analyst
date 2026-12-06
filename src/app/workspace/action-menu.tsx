"use client";

import { useId, type ReactNode } from "react";

export function ActionMenu({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return <>
    <button className="ws-tool" type="button" popoverTarget={id}>{label}</button>
    <div id={id} popover="auto" className="ws-action-menu" aria-label={label} onClick={event => {
      if ((event.target as Element).closest("button:enabled")) event.currentTarget.hidePopover();
    }}>
      {children}
    </div>
  </>;
}
