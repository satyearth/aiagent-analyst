"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Glyph } from "@/components/ui/glyph";

type Request = { title: string; message?: string; content?: ReactNode; action: string; danger?: boolean; initial?: string; fieldLabel?: string };
type DialogActions = {
  review: (title: string, content: ReactNode, action: string, danger: boolean) => Promise<boolean>;
  confirm: (message: string, action?: string, danger?: boolean) => Promise<boolean>;
  prompt: (title: string, initial: string, options?: { action: string; fieldLabel: string; message?: string }) => Promise<string | null>;
};
const DialogContext = createContext<DialogActions | null>(null);

export function useWorkspaceDialog() {
  const context = useContext(DialogContext);
  if (!context) throw new Error("Workspace dialogs require a provider.");
  return context;
}

export function WorkspaceDialogs({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<Request>();
  const dialog = useRef<HTMLDialogElement>(null);
  const initialFocus = useRef<HTMLElement>(null);
  const pending = useRef<(value: string | null) => void>(null);
  const result = useRef<string | null>(null);

  useEffect(() => {
    if (request && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      initialFocus.current?.focus();
    }
  }, [request]);

  useEffect(() => () => { pending.current?.(null); pending.current = null; }, []);

  function ask(next: Request) {
    if (pending.current) return Promise.resolve(null);
    result.current = null;
    return new Promise<string | null>(resolve => { pending.current = resolve; setRequest(next); });
  }

  return <DialogContext.Provider value={{
    review: async (title, content, action, danger) => (await ask({ title, content, action, danger })) !== null,
    confirm: async (message, action = "Continue", danger) => (await ask({ title: action, message, action, danger })) !== null,
    prompt: (title, initial, options) => ask({ title, action: "Save name", initial, ...options }),
  }}>
    {children}
    <dialog className="ws-confirm" data-review={request?.content ? true : undefined} ref={dialog} aria-labelledby="workspace-dialog-title" aria-describedby={request?.message ? "workspace-dialog-message" : undefined}
      onClose={() => { const complete = pending.current; pending.current = null; complete?.(result.current); setRequest(undefined); }}>
      {request && <form key={request.title} onSubmit={event => {
        event.preventDefault();
        result.current = request.initial === undefined ? "" : String(new FormData(event.currentTarget).get("name") ?? "");
        dialog.current?.close();
      }}>
        <div className="ws-confirm-head">
          <h2 id="workspace-dialog-title">{request.title}</h2>
          <button type="button" className="ws-confirm-x" aria-label="Close dialog" onClick={() => dialog.current?.close()}><Glyph name="close" /></button>
        </div>
        <div className="ws-confirm-body" tabIndex={request.content ? 0 : undefined}>
          {request.content}
          {request.message && <p id="workspace-dialog-message">{request.message}</p>}
          {request.initial !== undefined && <label className="ws-dialog-field">{request.fieldLabel ?? "Name"}<input name="name" defaultValue={request.initial} required ref={element => { initialFocus.current = element; }} /></label>}
        </div>
        <div className="ws-confirm-actions">
          <button type="button" className="ws-tool" ref={request.initial === undefined ? element => { initialFocus.current = element; } : undefined} onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className="ws-primary" data-danger={request.danger || undefined}>{request.action}</button>
        </div>
      </form>}
    </dialog>
  </DialogContext.Provider>;
}
