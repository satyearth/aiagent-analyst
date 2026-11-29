"use client";
import { useEffect,useRef,useState,type ReactNode } from "react";
import type { GridStack } from "gridstack";
import "gridstack/dist/gridstack.min.css";
import type { Position,Widget } from "@/lib/data/board-types";

export function DashboardGrid({widgets,view,onLayout,render}:{widgets:Widget[];view:boolean;onLayout:(positions:Map<string,Position>)=>void;render:(w:Widget)=>ReactNode}){
  const host=useRef<HTMLDivElement>(null);
  const [grid,setGrid]=useState<GridStack>();
  const onChange=useRef(onLayout);
  useEffect(()=>{onChange.current=onLayout;},[onLayout]);
  useEffect(()=>{
    let live=true;let instance:GridStack|undefined;
    void import("gridstack").then(({GridStack})=>{
      if(!live||!host.current)return;
      instance=GridStack.init({auto:false,column:12,cellHeight:72,margin:5,minRow:2,mode:"float",handle:".ws-widget-title",
        resizable:{handles:"se"},columnOpts:{breakpoints:[{w:600,c:1}]}},host.current) ?? undefined;
      if(!instance)return;
      const current=instance;
      const save=()=>queueMicrotask(()=>{
        if(!live||current.getColumn()!==12)return;
        onChange.current(new Map(current.engine.nodes.map(n=>[n.id!,{x:n.x!,y:n.y!,w:n.w!,h:n.h!}])));
      });
      current.on("dragstop",save);current.on("resizestop",save);setGrid(current);
    });
    return ()=>{live=false;instance?.destroy(false);};
  },[]);
  useEffect(()=>{grid?.setStatic(view);},[grid,view]);
  return <div className="grid-stack" ref={host}>{grid&&widgets.map(w=><Tile key={w.id} grid={grid} widget={w}>{render(w)}</Tile>)}</div>;
}
function Tile({grid,widget,children}:{grid:GridStack;widget:Widget;children:ReactNode}){
  const el=useRef<HTMLDivElement>(null),initial=useRef(widget);
  useEffect(()=>{
    const node=el.current!;const {id,x,y,w,h}=initial.current;
    grid.makeWidget(node,{id,x,y,w,h,minH:2});
    return ()=>{if(grid.engine)grid.removeWidget(node,false,false);};
  },[grid]);
  return <div ref={el} className="grid-stack-item"><article className="grid-stack-item-content ws-widget">{children}</article></div>;
}
