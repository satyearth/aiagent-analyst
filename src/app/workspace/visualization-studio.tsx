"use client";

import { useWorkspaceDialog } from "./workspace-dialog";
import { ImportState, LoadingState } from "./workspace-state";

import { useEffect,useMemo,useRef,useState } from "react";
import { editProject,readProject,readQueries,type Dataset,type Project,type SavedQuery } from "@/lib/data/catalog";
import {nextForecastPeriod,type ForecastPeriod} from "@/lib/data/module7-forecast-math";
import { emptyVizLibrary,librarySchema,newVisualization,recommendVisualizations,versionOf,visualizationSchema,
  type ChartKind,type SavedViz,type Visualization,type VizFilter,type VizLibrary } from "@/lib/data/visualization-config";
import { loadVizFields,runViz,type VizField } from "@/lib/data/visualization-source";
import type { VizResult } from "@/lib/data/visualization-query";
import { useDatasets } from "./datasets";
import { StudioSurface } from "./visualization-surface";
import "./visualization.css";

type Rendered=Awaited<ReturnType<typeof runViz>>;
const emptySelection:ReadonlySet<string>=new Set();
const noDrill:VizFilter[]=[];
const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
export function suggested(data:Dataset){
  const choice=recommendVisualizations(data)[0];
  return newVisualization(data,choice?.kind??"table",choice?.bindings);
}

export function VisualizationStudio(){
  const {project,datasets,active,ready}=useDatasets();
  if(!ready)return <LoadingState>Opening Visualization Studio…</LoadingState>;
  if(!project||!active)return <>
    <header className="ws-page-head"><div><h1>Visualization Studio</h1><p>Design 24 local interactive ECharts types, custom palettes, statistical overlays, and reusable themes.</p></div></header>
    <ImportState module="data-visualization" message="Import data to build your first chart." action="Import data" />
  </>;
  return <Studio key={project.id} project={project} datasets={datasets} active={active}/>;
}

function Studio({project,datasets,active}:{project:Project;datasets:Dataset[];active:Dataset}){
  const { confirm } = useWorkspaceDialog();
  const [library,setLibrary]=useState<VizLibrary>(),[message,setMessage]=useState(""),[error,setError]=useState("");
  const [history,setHistory]=useState<{past:Visualization[];future:Visualization[]}>({past:[],future:[]});
  const [tab,setTab]=useState<"build"|"format"|"analysis">("build"),[purpose,setPurpose]=useState("automatic");
  const [fieldState,setFields]=useState<{source:Visualization["source"];fields:VizField[]}>(),[queries,setQueries]=useState<SavedQuery[]>([]);
  const [output,setOutput]=useState<{key:object;data:Rendered}>(),[fault,setFault]=useState<{key:object;message:string}>();
  const [selection,setSelection]=useState<{keys:ReadonlySet<string>;rows:number[]}>({keys:emptySelection,rows:[]});
  const [drill,setDrill]=useState<{path:VizFilter[];level:number}>({path:noDrill,level:0});
  const [paused,pause]=useState<object>(),[reload,reloadQuery]=useState(0),[zoomKey,setZoom]=useState(0);
  const [showData,setShowData]=useState(false),[records,setRecords]=useState<VizResult>(),[recordsBusy,setRecordsBusy]=useState(false);
  const [showLibrary,setShowLibrary]=useState(false),[showExport,setShowExport]=useState(false),[showPin,setShowPin]=useState(false);
  const operation=useRef<AbortController>(null),recordsOp=useRef<AbortController>(null),current=useRef<VizLibrary>(emptyVizLibrary),lastRequest=useRef(0);
  const context=useMemo(()=>({id:project.id,name:project.name,opened:0,model:project.model}),[project.id,project.name,project.model]);
  useEffect(()=>{
    let live=true;
    void readProject(project.id).then(record=>{
      if(!live)return;
      const parsed=librarySchema.safeParse(record?.visualizations),restored=parsed.success?parsed.data:emptyVizLibrary;
      const next={...restored,draft:restored.draft??suggested(active)};
      current.current=next;setLibrary(next);
    }).catch(e=>{if(live)setError(messageOf(e));});
    return ()=>{live=false;};
  },[project.id,active]);
  useEffect(()=>()=>recordsOp.current?.abort(),[]);
  const config=library?.draft,source=config?.source,data=datasets.find(d=>d.id===source?.datasetId);
  const fields=fieldState?.source===source?fieldState?.fields??[]:source&&!source.queryId&&!source.analysisId?data?.columns??[]:[];
  const globalFilters=library?.filters??emptyVizLibrary.filters;
  useEffect(()=>{
    if(!source||!data)return;
    let live=true;const controller=new AbortController();
    void loadVizFields(data,datasets,context,source,controller.signal).then(fields=>{if(live)setFields({source,fields});})
      .catch(e=>{if(live){setFields({source,fields:[]});setError(messageOf(e));}});
    void readQueries(data.id).then(book=>{if(live)setQueries(book.saved);}).catch(e=>{if(live)setError(messageOf(e));});
    return ()=>{live=false;controller.abort();};
  },[source,data,datasets,context]);
  const render=useMemo(()=>{
    if(!config)return;
    const field=[...config.bindings.category??[],...config.bindings.detail??[]][drill.level];
    return drill.level&&field?{...config,bindings:{...config.bindings,category:[field],detail:[]}}:config;
  },[config,drill.level]);
  const queryKey=render?JSON.stringify({...render,title:"",subtitle:"",description:"",rules:[],overlays:[],style:{theme:"Professional",labels:false,legend:false,bins:render.style.bins,whiskers:render.style.whiskers}}):"";
  const queryConfig=useMemo(()=>queryKey?JSON.parse(queryKey) as Visualization:undefined,[queryKey]);
  const request=useMemo(()=>({render:queryConfig,datasets,context,globalFilters,path:drill.path,reload}),[queryConfig,datasets,context,globalFilters,drill.path,reload]);
  useEffect(()=>{
    if(!request.render||paused===request)return;
    const controller=new AbortController(),cfg=request.render;
    operation.current=controller;
    const task=setTimeout(()=>{
      void runViz(cfg,request.datasets,request.context,request.globalFilters,controller.signal,false,request.path).then(data=>{
        if(!controller.signal.aborted){setOutput({key:request,data});setFault(undefined);}
      }).catch(e=>{if(!controller.signal.aborted)setFault({key:request,message:messageOf(e)});}).finally(()=>clearTimeout(limit));
    },180);
    const limit=setTimeout(()=>{controller.abort();setFault({key:request,message:"The preview exceeded 15 seconds. Narrow the filters or reduce the point limit."});},15000);
    return ()=>{clearTimeout(task);clearTimeout(limit);controller.abort();};
  },[request,paused]);

  const result=output?.key===request?output?.data:undefined;
  function report(e:unknown){setError(messageOf(e));}
  function persist(next:VizLibrary,changes:Partial<VizLibrary>){
    current.current=next;setLibrary(next);
    const id=++lastRequest.current;
    const pending={...changes};
    if(pending.draft&&!visualizationSchema.safeParse(pending.draft).success){
      delete pending.draft;delete pending.draftId;
      setMessage("Correct incomplete settings to save this draft.");
      if(!Object.keys(pending).length)return;
    }
    void editProject(project.id,p=>({visualizations:{...emptyVizLibrary,...p.visualizations,...pending}})).then(()=>{
      if(id===lastRequest.current)setMessage("Draft saved locally.");
    }).catch(e=>{if(id===lastRequest.current)report(e);});
  }
  function update(next:VizLibrary){
    const before=current.current,patches:Partial<VizLibrary>={};
    for(const key of ["items","themes","layout","filters"] as const)if(next[key]!==before[key])Object.assign(patches,{[key]:next[key]});
    if(Object.keys(patches).length)persist({...before,...patches},patches);
  }
  function clearSelection(){setSelection({keys:emptySelection,rows:[]});}
  function setDraft(next:Visualization,id=current.current.draftId,remember=true){
    const before=current.current;
    if(remember&&before.draft)setHistory(h=>({past:[...h.past,before.draft!].slice(-40),future:[]}));
    setError("");pause(undefined);setRecords(undefined);recordsOp.current?.abort();
    clearSelection();setDrill({path:noDrill,level:0});
    persist({...before,draft:next,draftId:id},{draft:next,draftId:id});
  }
  function openDraft(next:Visualization,id?:string){
    setDraft(next,id??"",false);setHistory({past:[],future:[]});setShowLibrary(false);setTab("build");
  }
  function time(direction:"undo"|"redo"){
    if(!config)return;
    const {past,future}=history,next=direction==="undo"?past.at(-1):future[0];
    if(!next)return;
    setHistory(direction==="undo"?{past:past.slice(0,-1),future:[config,...future]}:{past:[...past,config],future:future.slice(1)});
    setDraft(next,current.current.draftId,false);
  }
  function save(copy=false){
    const state=current.current;if(!state.draft)return;
    const previous=copy?undefined:state.items.find(item=>item.id===state.draftId),now=Date.now(),title=state.draft.title.trim();
    if(!previous&&state.items.length>=100){report("The project library is limited to 100 saved visualizations.");return;}
    if(!title){report("Enter a visualization title.");return;}
    const parsed=visualizationSchema.safeParse({...state.draft,title:copy?title.slice(0,295)+" copy":title,dependencies:result?.dependencies??state.draft.dependencies});
    if(!parsed.success){report("Correct the visualization settings before saving.");return;}
    const changed=previous&&JSON.stringify(previous.config)!==JSON.stringify(parsed.data);
    const item:SavedViz={id:previous?.id??crypto.randomUUID(),created:previous?.created??now,changed:now,favorite:previous?.favorite??false,folder:previous?.folder??"",tags:previous?.tags??[],
      template:previous?.template,config:parsed.data,history:changed?[{at:previous.changed,config:previous.config},...previous.history].slice(0,12):previous?.history??[]};
    const items=[...state.items.filter(x=>x.id!==item.id),item];
    persist({...state,items,draft:item.config,draftId:item.id},{items,draft:item.config,draftId:item.id});
    setMessage("Visualization saved.");
  }
  function selectDataset(id:string){
    const next=datasets.find(d=>d.id===id);
    if(!config||!next)return;
    setQueries([]);
    setDraft({...config,source:{datasetId:next.id,version:versionOf(next)},dependencies:undefined});
  }
  function switchSource(sourceValue:string){
    if(!config||!data)return;
    const [type,...rest]=sourceValue.split(":"),id=rest.join(":");
    setDraft({...config,source:{datasetId:data.id,version:versionOf(data),queryId:type==="query"?id:undefined,analysisId:type==="analysis"?id:undefined},
      bindings:type==="dataset"?config.bindings:{},dependencies:undefined});
  }
  function choose(kind:ChartKind){
    if(config)setDraft({...config,kind,options:{...config.options,limit:kind==="scatter"||kind==="bubble"?Math.max(config.options.limit,300):config.options.limit}});
  }
  function setWorkspaceFilters(filters:VizFilter[]){
    clearSelection();setDrill({path:noDrill,level:0});setRecords(undefined);
    update({...current.current,filters});
  }
  function pick(ids:number[],multiple:boolean){
    if(!result)return;
    const column=result.columns.findIndex(col=>["category","source","x"].includes(col.zone));
    if(column<0)return;
    const rows=multiple?[...new Set([...selection.rows,...ids])]:selection.rows.length===1&&selection.rows[0]===ids[0]?[]:ids;
    setSelection({rows,keys:new Set(rows.flatMap(i=>{const cell=result.result.rows[i]?.[column];return cell==null?[]:[cell];}))});
  }
  function pickedFilter():VizFilter|undefined{
    if(!result||!selection.rows.length)return undefined;
    const column=result.columns.findIndex(col=>col.zone==="category"),binding=result.columns[column]?.binding;
    if(!binding||binding.bin)return undefined;
    const selected=selection.rows.map(index=>result.result.rows[index]?.[column]);
    if(selected.length===1&&selected[0]===null)return {id:crypto.randomUUID(),field:binding.field,datasetId:binding.datasetId,value:"",op:"missing",enabled:true,group:0};
    if(binding.period){
      const point=selected[0];
      if(selected.length!==1||!point||!/^\d{4}-\d{2}-\d{2}$/.test(point))return undefined;
      const next=nextForecastPeriod(point,binding.period.replace("fiscal-","") as ForecastPeriod);
      const until=new Date(Date.parse(next+"T00:00:00Z")-86400000).toISOString().slice(0,10);
      return {id:crypto.randomUUID(),field:binding.field,datasetId:binding.datasetId,value:point,until,op:"between",enabled:true,group:0};
    }
    const values=selection.rows.map(index=>result.result.rows[index]?.[column]).filter(v=>v!=null);
    if(!values.length||values.join("\n").length>300)return undefined;
    return {id:crypto.randomUUID(),field:binding.field,datasetId:binding.datasetId,value:values.length===1?values[0]:values.join("\n"),
      op:values.length===1?"equals":"in",enabled:true,group:0};
  }
  function filterSelection(){
    const filter=pickedFilter();if(!filter||!config){report("Choose one date group or categories from an untransformed field.");return;}
    const groups=[...new Set(config.filters.filter(f=>f.enabled).map(f=>f.group))];
    const additions=(groups.length?groups:[0]).map(group=>({...filter,id:crypto.randomUUID(),group}));
    if(config.filters.length+additions.length>24){report("Remove filters before adding a selection.");return;}
    setDraft({...config,filters:[...config.filters,...additions]});
  }
  function down(){
    const filter=pickedFilter();
    if(!filter||selection.rows.length!==1){report("Select one category or date group to drill down.");return;}
    clearSelection();setDrill({path:[...drill.path,filter],level:drill.level+1});
  }
  async function showRecords(){
    if(!render)return;
    recordsOp.current?.abort();const controller=new AbortController();recordsOp.current=controller;setRecordsBusy(true);
    const limit=setTimeout(()=>controller.abort(),15000),filter=pickedFilter();
    try{setRecords(await runViz(render,datasets,context,globalFilters,controller.signal,true,[...drill.path,...filter?[filter]:[]]));}
    catch(e){report(e);}
    finally{clearTimeout(limit);setRecordsBusy(false);}
  }
  if(!library||!config)return <p role={error?"alert":"status"}>{error||"Restoring the project draft…"}</p>;
  return <StudioSurface {...{library,config,data,datasets,project,active,fields,queries,history,selection,drill,purpose,tab,showData,showLibrary,showExport,showPin,records,recordsBusy,zoomKey,
    message,error,result,renderConfig:render??config,paused:paused===request,warning:fault?.key===request?fault?.message:undefined,update,save,openDraft,time,choose,selectDataset,switchSource,setDraft,report,pick,filterSelection,down,showRecords,
    setPurpose,setTab,setShowData,setShowLibrary,setShowExport,setShowPin,setWorkspaceFilters,clearSelection}}
    drillUp={()=>{setRecords(undefined);clearSelection();setDrill({path:drill.path.slice(0,-1),level:Math.max(0,drill.level-1)});}}
    cancel={()=>{operation.current?.abort();pause(request);}} resetZoom={()=>setZoom(z=>z+1)}
    refresh={async()=>{pause(undefined);if(data&&(versionOf(data)!==config.source.version||config.dependencies?.some(dep=>!datasets.some(d=>d.id===dep.id&&versionOf(d)===dep.version)))){
      if(await confirm("Use the current source versions and review the field mappings?", "Use current sources"))setDraft({...config,source:{...config.source,version:versionOf(data)},dependencies:undefined});
    }else reloadQuery(i=>i+1);}}/>;
}
