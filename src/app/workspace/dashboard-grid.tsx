"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { GridStack } from "gridstack";
import "gridstack/dist/gridstack.min.css";
import type { Position, Widget } from "@/lib/data/board-types";

export function DashboardGrid({
  widgets,
  view,
  previewDevice = "desktop",
  selectedIds = [],
  dimmedIds = [],
  onLayout,
  render,
}: {
  widgets: Widget[];
  view: boolean;
  previewDevice?: "desktop" | "tablet" | "mobile";
  selectedIds?: string[];
  dimmedIds?: string[];
  onLayout: (positions: Map<string, Position>) => void;
  render: (w: Widget) => ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [grid, setGrid] = useState<GridStack>();
  const onChange = useRef(onLayout);
  useEffect(() => { onChange.current = onLayout; }, [onLayout]);

  useEffect(() => {
    let live = true;
    let instance: GridStack | undefined;
    void import("gridstack").then(({ GridStack }) => {
      if (!live || !host.current) return;
      instance = GridStack.init(
        {
          auto: false,
          column: 12,
          cellHeight: 72,
          margin: 5,
          minRow: 2,
          mode: "float",
          handle: ".ws-widget-title",
          resizable: { handles: "se" },
          columnOpts: { breakpoints: [{ w: 600, c: 1 }] },
        },
        host.current,
      ) ?? undefined;
      if (!instance) return;
      const current = instance;
      const save = () => queueMicrotask(() => {
        if (!live || current.getColumn() !== 12) return;
        onChange.current(new Map(current.engine.nodes.map(n => [n.id!, { x: n.x!, y: n.y!, w: n.w!, h: n.h! }])));
      });
      current.on("dragstop", save);
      current.on("resizestop", save);
      setGrid(current);
    });
    return () => { live = false; instance?.destroy(false); };
  }, []);

  useEffect(() => {
    grid?.setStatic(view || previewDevice !== "desktop");
  }, [grid, view, previewDevice]);

  return (
    <div className="grid-stack" ref={host} data-device={previewDevice}>
      {grid && widgets.map(w => (
        <Tile
          key={w.id}
          grid={grid}
          widget={w}
          view={view}
          previewDevice={previewDevice}
          selected={selectedIds.includes(w.id)}
          dimmed={dimmedIds.includes(w.id)}
        >
          {render(w)}
        </Tile>
      ))}
    </div>
  );
}

function Tile({
  grid,
  widget,
  view,
  previewDevice,
  selected,
  dimmed,
  children,
}: {
  grid: GridStack;
  widget: Widget;
  view: boolean;
  previewDevice: "desktop" | "tablet" | "mobile";
  selected: boolean;
  dimmed: boolean;
  children: ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null);
  const initial = useRef(widget);

  useEffect(() => {
    const node = el.current!;
    const { id, x, y, w, h } = initial.current;
    grid.makeWidget(node, { id, x, y, w, h, minH: 2 });
    return () => { if (grid.engine) grid.removeWidget(node, false, false); };
  }, [grid]);

  useEffect(() => {
    const node = el.current as (HTMLDivElement & { gridstackNode?: { x?: number; y?: number; w?: number; h?: number } }) | null;
    if (!node || !grid.engine) return;
    const target: Position =
      previewDevice === "mobile"
        ? (widget.mobilePos ?? { x: 0, y: widget.y, w: 12, h: widget.h })
        : previewDevice === "tablet"
          ? (widget.tabletPos ?? { x: Math.min(widget.x, 6), y: widget.y, w: Math.max(6, widget.w), h: widget.h })
          : { x: widget.x, y: widget.y, w: widget.w, h: widget.h };
    const cur = node.gridstackNode;
    if (cur && (cur.x !== target.x || cur.y !== target.y || cur.w !== target.w || cur.h !== target.h)) {
      grid.update(node, target);
    }
    if (!view && previewDevice === "desktop") {
      const allowEdit = !widget.locked;
      grid.movable(node, allowEdit);
      grid.resizable(node, allowEdit);
    }
  }, [grid, view, previewDevice, widget.locked, widget.x, widget.y, widget.w, widget.h, widget.mobilePos, widget.tabletPos]);

  return (
    <div
      ref={el}
      className="grid-stack-item"
      data-widget-id={widget.id}
      style={{
        zIndex: widget.zIndex ?? 1,
        maxWidth: widget.customWidthPx ? `${widget.customWidthPx}px` : undefined,
        maxHeight: widget.customHeightPx ? `${widget.customHeightPx}px` : undefined,
      }}
    >
      <article
        className="grid-stack-item-content ws-widget"
        data-selected={selected || undefined}
        data-dimmed={dimmed || undefined}
        data-locked={widget.locked || undefined}
        style={{
          background: widget.bgColor,
          borderColor: widget.borderColor,
          color: widget.textColor,
          fontFamily: widget.fontFamily,
          fontSize: widget.fontSize ? `${widget.fontSize}px` : undefined,
        }}
      >
        {children}
      </article>
    </div>
  );
}
