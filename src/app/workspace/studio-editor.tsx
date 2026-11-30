"use client";

import {useEffect,useRef} from "react";
import {basicSetup} from "codemirror";
import {Compartment,EditorState,Prec} from "@codemirror/state";
import {EditorView,keymap} from "@codemirror/view";
import {PostgreSQL,SQLDialect,sql} from "@codemirror/lang-sql";
import {indentWithTab,toggleComment} from "@codemirror/commands";
import {setDiagnostics} from "@codemirror/lint";
import {studioFunctions} from "@/lib/data/studio-sql";

const dialect=SQLDialect.define({...PostgreSQL.spec,
  keywords:PostgreSQL.spec.keywords+" qualify pivot unpivot rollup cube grouping sets exclude replace asof semi anti",
  builtin:PostgreSQL.spec.builtin+" "+studioFunctions.filter(name=>/^[a-z]/.test(name)).join(" "),
  caseInsensitiveIdentifiers:true,
});

export interface EditorActions {
  insert:(text:string)=>void;
  selection:()=>{from:number;to:number;text:string};
  comment:()=>void;
}

const theme=EditorView.theme({
  "&":{height:"clamp(170px, 34vh, 420px)",backgroundColor:"var(--surface)",color:"var(--text)",border:"1px solid var(--line)"},
  ".cm-gutters":{backgroundColor:"var(--bg)",color:"var(--soft)",borderColor:"var(--line)"},
  ".cm-activeLine, .cm-activeLineGutter":{backgroundColor:"color-mix(in srgb,var(--accent) 9%, transparent)"},
  ".cm-content":{caretColor:"var(--text)"},
  ".cm-cursor":{borderLeftColor:"var(--text)"},
  ".cm-tooltip, .cm-panels":{backgroundColor:"var(--surface)",color:"var(--text)",borderColor:"var(--line)"},
  ".cm-scroller":{overflow:"auto"},
});

export function StudioEditor({value,change,run,queries,actionsRef,error,wrap,size}:{
  value:string;change:(value:string)=>void;run:()=>void;queries:Record<string,readonly string[]>;
  actionsRef:React.RefObject<EditorActions|null>;error?:{message:string;offset:number};wrap:boolean;size:number;
}){
  const host=useRef<HTMLDivElement>(null);
  const view=useRef<EditorView>(null);
  const latest=useRef({change,run});
  const schema=useRef(new Compartment());
  const layout=useRef(new Compartment());
  useEffect(()=>{latest.current={change,run};},[change,run]);
  useEffect(()=>{
    if(!host.current)return;
    const element=new EditorView({
      parent:host.current,
      state:EditorState.create({extensions:[
        basicSetup,theme,EditorView.contentAttributes.of({"aria-label":"SQL query","role":"textbox","aria-multiline":"true","spellcheck":"false"}),
        Prec.highest(keymap.of([{key:"Mod-Enter",run:()=>{latest.current.run();return true;}},indentWithTab])),
        schema.current.of([]),layout.current.of([]),
        EditorView.updateListener.of(update=>{if(update.docChanged)latest.current.change(update.state.doc.toString());}),
      ]}),
    });
    view.current=element;
    actionsRef.current={
      insert(text){
        const {from,to}=element.state.selection.main;
        element.dispatch({changes:{from,to,insert:text},selection:{anchor:from+text.length}});element.focus();
      },
      selection(){
        const {from,to}=element.state.selection.main;
        return {from,to,text:element.state.sliceDoc(from,to)};
      },
      comment:()=>{toggleComment(element);element.focus();},
    };
    return ()=>{actionsRef.current=null;view.current=null;element.destroy();};
  },[actionsRef]);
  useEffect(()=>{
    const editor=view.current;
    if(editor&&editor.state.doc.toString()!==value)
      editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:value}});
  },[value]);
  useEffect(()=>{
    const editor=view.current;
    if(editor)editor.dispatch({effects:schema.current.reconfigure(sql({dialect,schema:queries}))});
  },[queries]);
  useEffect(()=>{
    const editor=view.current;
    if(editor)editor.dispatch({effects:layout.current.reconfigure([EditorView.theme({"&":{fontSize:size+"px"}}),...(wrap?[EditorView.lineWrapping]:[])])});
  },[wrap,size]);
  useEffect(()=>{
    const editor=view.current;if(!editor)return;
    const position=Math.max(0,Math.min(error?.offset??0,editor.state.doc.length));
    const line=editor.state.doc.lineAt(position);
    editor.dispatch(setDiagnostics(editor.state,error?[{from:position,to:Math.max(position,line.to),severity:"error",message:error.message}]:[]));
  },[error,value]);
  return <div className="ws-studio-editor" ref={host}/>;
}
