export function LoadingState({ children }: { children: string }) {
  return (
    <div className="ws-opening" role="status">
      <span>{children}</span>
      <i aria-hidden="true" />
      <i aria-hidden="true" />
      <i aria-hidden="true" />
    </div>
  );
}
