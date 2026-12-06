"use client";

import { useWorkspaceDialog } from "./workspace-dialog";

import Link from "next/link";
import { ActionMenu } from "./action-menu";
import { useEffect,useRef,useState,type CSSProperties } from "react";
import { readBoards,updateBoards,type Dataset,type Project,type SavedQuery } from "@/lib/data/catalog";
import { newWidget } from "@/lib/data/boards";
import { noBoards,type Boards } from "@/lib/data/board-types";
import { techniqueConfigurations } from "@/lib/data/module7-techniques";
import { chartKinds,charts,newVisualization,recommendVisualizations,type ChartKind,type Visualization,type VizFilter,type VizLibrary } from "@/lib/data/visualization-config";
import type { VizField,runViz } from "@/lib/data/visualization-source";
import type { VizResult } from "@/lib/data/visualization-query";
import {chartForecast} from "@/lib/data/visualization-option";
import {VisualizationPeer} from "./visualization-peer";
import { VisualizationCanvas,VisualizationTable } from "./visualization-canvas";
import { FieldCatalog,FieldZones,VisualizationFilters,useFieldMapping } from "./visualization-fields";
import { VisualizationCalculations,VisualizationDecorations,VisualizationFormatting } from "./visualization-format";
import { VisualizationExport,VisualizationLibrary,VisualizationTemplates,VisualizationThemeLibrary,downloadChartRows } from "./visualization-library";

type Rendered=Awaited<ReturnType<typeof runViz>>;
const rootOf=(data:Dataset,all:Dataset[])=>{
  const seen=new Set<string>();
  let entry=data;
  while(entry.parentId&&!seen.has(entry.id)){seen.add(entry.id);const parent=all.find(d=>d.id===entry.parentId);if(!parent)break;entry=parent;}
  return entry.rootOriginalId??entry.id;
};
interface Surface {
  library:VizLibrary;config:Visualization;data?:Dataset;datasets:Dataset[];project:Project;active:Dataset;fields:VizField[];queries:SavedQuery[];
  history:{past:Visualization[];future:Visualization[]};selection:{keys:ReadonlySet<string>;rows:number[]};drill:{path:VizFilter[];level:number};purpose:string;tab:"build"|"format"|"analysis";
  showData:boolean;showLibrary:boolean;showExport:boolean;showPin:boolean;records?:VizResult;recordsBusy:boolean;zoomKey:number;
  message:string;error:string;warning?:string;result?:Rendered;renderConfig:Visualization;paused:boolean;
  update:(library:VizLibrary)=>void;save:(copy?:boolean)=>void;openDraft:(next:Visualization,id?:string)=>void;time:(direction:"undo"|"redo")=>void;choose:(chart:ChartKind)=>void;
  selectDataset:(id:string)=>void;switchSource:(value:string)=>void;setDraft:(next:Visualization)=>void;report:(e:unknown)=>void;pick:(r:number[],multi:boolean)=>void;
  filterSelection:()=>void;down:()=>void;showRecords:()=>void;setPurpose:(value:string)=>void;setTab:(value:Surface["tab"])=>void;setShowData:(show:boolean)=>void;
  setShowLibrary:(show:boolean)=>void;setShowExport:(show:boolean)=>void;setShowPin:(show:boolean)=>void;setWorkspaceFilters:(filters:VizFilter[])=>void;
  drillUp:()=>void;clearSelection:()=>void;cancel:()=>void;resetZoom:()=>void;refresh:()=>void;
}

export function StudioSurface(p:Surface){
  const [galleryQuery, setGalleryQuery] = useState("");
  const matches = chartKinds.filter(kind => charts[kind].label.toLowerCase().includes(galleryQuery.trim().toLowerCase()));
  const { prompt } = useWorkspaceDialog();
  const canvas=useRef<HTMLElement>(null);
  const [peer,setPeer]=useState("");
  const {library,config,data,datasets,fields,result,renderConfig,update,setDraft}=p;
  const setup=useFieldMapping(config,fields,setDraft),basis=data??p.active,recommendations=recommendVisualizations(basis,p.purpose);
  const suggestedSource=Boolean(config.source.queryId||config.source.analysisId);
  const peerOptions=library.items.filter(item=>item.config.source.datasetId===data?.id&&!item.config.source.queryId&&!item.config.source.analysisId);
  const peerChart=peerOptions.find(item=>item.id===peer);
  const peerBinding=result?.columns.find(column=>column.zone==="category")?.binding;
  const forecastNote=result?chartForecast(result,renderConfig)?.note:undefined;
  const mappingMissing=charts[config.kind].required.some(z=>!config.bindings[z]?.length);
  const layout=library.layout,visual=renderConfig.style;
  const versionGroup=data&&rootOf(data,datasets);
  const versions=versionGroup?datasets.filter(d=>rootOf(d,datasets)===versionGroup):[];
  const roots=datasets.filter(d=>!d.parentId||!datasets.some(s=>s.id===d.parentId));
  const selectValue=config.source.queryId?"query:"+config.source.queryId:config.source.analysisId?"analysis:"+config.source.analysisId:"dataset";
  const layoutStyle={"--vz-left":layout.showLeft?layout.left+"px":"0px","--vz-right":layout.showRight?layout.right+"px":"0px"} as CSSProperties;
  const full=()=>void(document.fullscreenElement?document.exitFullscreen():canvas.current?.requestFullscreen())?.catch(p.report);
  const resize=(key:"showLeft"|"showRight")=>update({...library,layout:{...layout,[key]:!layout[key]}});
  const initial=()=>newVisualization(basis,recommendations[0]?.kind??"table",recommendations[0]?.bindings);
  function apply(rec:typeof recommendations[number]){
    setDraft({...config,kind:rec.kind,bindings:{...config.bindings,...rec.bindings},title:config.title==="Untitled visualization"?rec.label:config.title});
  }
  async function rename(){
    const title=(await prompt("Visualization name",config.title))?.trim();
    if(title)setDraft({...config,title:title.slice(0,300)});
  }
  return <section className="vz-studio" aria-label="Visualization Studio">
    <header className="vz-heading">
      <div><h1>Visualization Studio</h1><p>{data?.name??"Missing source"}{data?.step?" · "+data.step.label:""}{result?" · "+result.result.rows.length+" chart rows":""}</p></div>
      <div className="vz-inline vz-header-actions" aria-label="Visualization actions">
        <button className="ws-primary" onClick={()=>p.save()}>Save visualization</button>
        <button className="ws-tool" onClick={()=>p.setShowLibrary(!p.showLibrary)} aria-expanded={p.showLibrary}>Library</button>
        <button className="ws-tool" onClick={()=>p.openDraft(initial())}>New visualization</button>
        <button className="ws-tool" aria-expanded={p.showExport} onClick={()=>p.setShowExport(!p.showExport)}>Export</button>
        <button className="ws-tool" aria-expanded={p.showPin} onClick={()=>p.setShowPin(!p.showPin)} disabled={!data||!result}>Add to Dashboard</button>
        <ActionMenu label="More actions">
        <button className="ws-tool" onClick={rename}>Rename</button>
        <button className="ws-tool" onClick={()=>p.save(true)}>Duplicate</button>
          <button className="ws-tool" onClick={p.refresh}>Refresh</button>
          <button className="ws-tool" onClick={()=>setDraft(initial())}>Reset</button>
        </ActionMenu>
      </div>
    </header>
    {p.showLibrary&&<VisualizationLibrary library={library} datasets={datasets} update={update} open={p.openDraft} report={p.report}/>}
    {p.showExport&&<VisualizationExport config={renderConfig} data={result} close={()=>p.setShowExport(false)} report={p.report}/>}
    {data&&result&&p.showPin&&<PinVisualization data={data} project={p.project} config={config} result={result} library={library} report={p.report} close={()=>p.setShowPin(false)}/>}
    <div className="vz-inline vz-layout-actions" aria-label="Studio layout">
      <button className="ws-tool" aria-pressed={layout.showLeft} onClick={()=>resize("showLeft")}>Fields panel</button>
      <button className="ws-tool" aria-pressed={layout.showRight} onClick={()=>resize("showRight")}>Settings panel</button>
      <button className="ws-tool" disabled={!p.history.past.length} onClick={()=>p.time("undo")}>Undo</button>
      <button className="ws-tool" disabled={!p.history.future.length} onClick={()=>p.time("redo")}>Redo</button>
      {p.message&&<small role="status">{p.message}</small>}
    </div>
    {p.error&&<p className="vz-error" role="alert">{p.error}</p>}
    <div className="vz-workbench" data-fields={layout.showLeft} data-settings={layout.showRight} style={layoutStyle}>
      {layout.showLeft&&<aside className="vz-side ws-panel" aria-label="Data and fields">
        <div className="vz-panel-head"><h2>Data &amp; fields</h2><button aria-label="Collapse fields panel" onClick={()=>resize("showLeft")}>−</button></div>
        <div className="vz-controls">
          <label>Visualization dataset<select aria-label="Visualization dataset" value={versionGroup??""} onChange={e=>p.selectDataset(e.target.value)}>
            {!versionGroup&&<option value="">Select dataset</option>}
            {roots.map(d=><option key={d.id} value={rootOf(d,datasets)}>{d.name}</option>)}
          </select></label>
          <label>Visualization version<select aria-label="Visualization version" value={data?.id??""} onChange={e=>p.selectDataset(e.target.value)}>{versions.map(d=><option key={d.id} value={d.id}>{d.step?.label??"Original"} · {d.rowCount.toLocaleString()} rows</option>)}</select></label>
          <label>Chart source<select aria-label="Chart source" value={selectValue} onChange={e=>p.switchSource(e.target.value)}>
            <option value="dataset">Dataset fields</option>
            {p.queries.map(q=><option key={q.id} value={"query:"+q.id}>SQL · {q.name}</option>)}
            {data&&techniqueConfigurations(data).map(a=><option key={a.name} value={"analysis:"+a.name}>Analysis · {a.name}</option>)}
          </select></label>
          <FieldCatalog fields={fields} onPick={setup.click}/>
          <details className="vz-disclosure"><summary>Panel size</summary><label>Fields panel width<input type="range" min="170" max="360" value={layout.left} onChange={e=>update({...library,layout:{...layout,left:+e.target.value}})}/></label></details>
        </div>
      </aside>}
      <div className="vz-main">
        <section className="vz-canvas ws-panel" ref={canvas} aria-label="Chart canvas">
          <div className="vz-panel-head vz-canvas-tools"><strong>{charts[config.kind].label}</strong>
            <div className="vz-inline">
              <button className="ws-tool" onClick={()=>p.setShowData(!p.showData)} aria-pressed={p.showData}>{p.showData?"Chart":"Chart data"}</button>
              <button className="ws-tool" onClick={p.resetZoom} disabled={!result}>Reset zoom</button>
              <button className="ws-tool" onClick={full}>Fullscreen preview</button>
            </div>
          </div>
          <div className="vz-artboard" style={{background:visual.background,borderColor:visual.border,borderWidth:visual.borderWidth,borderRadius:visual.radius,padding:visual.padding,
            boxShadow:visual.shadow?"0 8px 24px #17203824":undefined,color:visual.text}}>
            <div className="vz-chart-heading" style={{textAlign:visual.align,whiteSpace:visual.wrap?"normal":undefined,fontFamily:visual.font,fontWeight:visual.weight,color:visual.text}}>
              <h2 style={{fontWeight:visual.weight}}>{config.title||"Untitled visualization"}</h2>{config.subtitle&&<p>{config.subtitle}</p>}
            </div>
            {result?(p.showData?<VisualizationTable data={result} select={row=>p.pick([row],false)}/>:<VisualizationCanvas config={renderConfig} data={result} onSelect={p.pick} selection={p.selection.keys} zoomKey={p.zoomKey}/>):
              p.warning?<div className="vz-state" role="alert"><strong>Check the chart setup</strong><p>{p.warning}</p></div>:
              mappingMissing?<div className="vz-state"><strong>Map fields to start</strong><p>Choose the required fields in Build or apply a recommendation.</p></div>:
              p.paused?<p className="vz-state" role="status">Preview cancelled. Use Refresh to run it again.</p>:
              <div className="vz-state" role="status"><p>Calculating the local preview…</p><button className="ws-tool" onClick={p.cancel}>Cancel preview</button></div>}
          </div>
          <div className="vz-canvas-footer">
            {p.drill.path.length>0&&<div className="vz-inline"><span>{p.drill.path.map(f=>f.value).join(" / ")}</span><button className="ws-tool" onClick={p.drillUp}>Drill up</button></div>}
            {p.selection.rows.length>0&&<div className="vz-inline"><strong>{p.selection.rows.length} selected</strong>
              <button className="ws-tool" onClick={p.filterSelection}>Filter selected</button>
              {p.drill.level+1<(config.bindings.category?.length??0)+(config.bindings.detail?.length??0)&&p.selection.rows.length===1&&<button className="ws-tool" onClick={p.down}>Drill down</button>}
              <button className="ws-tool" onClick={p.clearSelection}>Clear selection</button></div>}
            {result&&<div className="vz-inline">
              <span>{result.result.rows.length.toLocaleString()} rows · {result.elapsed.toFixed(0)} ms local query</span>
              <button className="ws-tool" disabled={p.recordsBusy} onClick={p.showRecords}>Underlying records</button>
              <button className="ws-tool" onClick={()=>downloadChartRows(result)}>Download chart data</button>
            </div>}
            {config.description&&<p>{config.description}</p>}
            {result?.notes.map(note=><p key={note}>{note}</p>)}
            {forecastNote&&<p>{forecastNote}</p>}
            {config.filters.some(f=>f.enabled)||library.filters.some(f=>f.enabled)?<p>{config.filters.filter(f=>f.enabled).length} chart filters · {library.filters.filter(f=>f.enabled).length} workspace filters active</p>:null}
            {p.records&&<details open><summary>Underlying records · {p.records.result.rows.length}</summary><VisualizationTable data={p.records}/></details>}
          </div>
        </section>
        {peerOptions.length>0&&<section className="vz-peer-panel ws-panel" aria-label="Linked chart preview">
          <div className="vz-panel-head"><h2>Linked chart preview</h2><label>Cross-filter saved chart<select aria-label="Cross-filter saved chart" value={peer} onChange={e=>setPeer(e.target.value)}><option value="">None</option>{peerOptions.map(item=><option value={item.id} key={item.id}>{item.config.title}</option>)}</select></label></div>
          {peerChart&&<VisualizationPeer saved={peerChart} datasets={datasets} project={p.project} filters={library.filters} field={peerBinding&&!peerBinding.period&&!peerBinding.bin&&!peerBinding.datasetId?peerBinding.field:undefined} values={[...p.selection.keys]}/>}
        </section>}
        <section className="vz-recommendations ws-panel" aria-label="Recommended visualizations">
          <div className="vz-panel-head"><h2>Recommended charts</h2>
            <label>Purpose<select value={p.purpose} onChange={e=>p.setPurpose(e.target.value)}>{["automatic","Compare","Trend","Distribution","Composition","Flow","Scorecard","Data"].map(value=><option key={value}>{value}</option>)}</select></label></div>
          <div className="vz-recommend-grid">{!suggestedSource&&recommendations.slice(0,6).map(rec=><button className="vz-recommend" key={rec.kind+"-"+rec.label} onClick={()=>apply(rec)}>
            <strong>{rec.label}</strong><span>{rec.reason}</span></button>)}
            {suggestedSource&&<p>Map the returned columns in Build. Computed sources use their existing grain.</p>}</div>
          <button className="ws-tool" onClick={()=>p.openDraft(newVisualization(basis,"column"))}>Start blank chart</button>
          <VisualizationTemplates open={(kind,title)=>p.openDraft({...newVisualization(basis,kind),title})}/>
        </section>
      </div>
      {layout.showRight&&<aside className="vz-side ws-panel" aria-label="Chart configuration">
        <div className="vz-panel-head"><h2>Chart settings</h2><button aria-label="Collapse settings panel" onClick={()=>resize("showRight")}>−</button></div>
        <div className="vz-tabs" role="group" aria-label="Settings section">
          {(["build","format","analysis"] as const).map(tab=><button key={tab} aria-pressed={p.tab===tab} onClick={()=>p.setTab(tab)}>{tab[0].toUpperCase()+tab.slice(1)}</button>)}
        </div>
        <div className="vz-controls">
          {p.tab==="build"&&<>
            <label>Chart type<select aria-label="Chart type" value={config.kind} onChange={e=>p.choose(e.target.value as ChartKind)}>{chartKinds.map(kind=><option key={kind} value={kind}>{charts[kind].label}</option>)}</select></label>
            <details className="vz-disclosure"><summary>Chart gallery</summary><label className="vz-gallery-search">Find a chart type<input type="search" value={galleryQuery} onChange={event=>setGalleryQuery(event.target.value)} /></label>{!matches.length && <p role="status">No chart types match.</p>}<div className="vz-chart-types">{matches.map(kind=><button key={kind} aria-pressed={config.kind===kind} className="ws-tool" onClick={()=>p.choose(kind)}>{charts[kind].label}</button>)}</div></details>
            <FieldZones config={config} fields={fields} mapping={setup}/>
            {config.kind==="combo"&&<p>Secondary axes can make unrelated scales appear comparable. Review both units and ranges.</p>}
            <VisualizationCalculations config={config} change={setDraft}/>
            <VisualizationFilters label="Chart filters" fields={fields} filters={config.filters} change={filters=>setDraft({...config,filters})}/>
            <VisualizationFilters label="Workspace filters" fields={fields} filters={library.filters} change={p.setWorkspaceFilters}/>
          </>}
          {p.tab==="format"&&<>
            <VisualizationFormatting config={config} change={setDraft} custom={library.themes}/>
            <VisualizationThemeLibrary custom={library.themes} style={config.style} update={themes=>update({...library,themes})}
              apply={theme=>setDraft({...config,style:{...config.style,theme:theme.name,colors:theme.colors,background:theme.background,text:theme.text}})} report={p.report}/>
          </>}
          {p.tab==="analysis"&&<VisualizationDecorations config={config} change={setDraft}/>}
          <details className="vz-disclosure"><summary>Panel size</summary><label>Settings panel width<input type="range" min="220" max="400" value={layout.right} onChange={e=>update({...library,layout:{...layout,right:+e.target.value}})}/></label></details>
        </div>
      </aside>}
    </div>
  </section>;
}

function PinVisualization({data,project,config,result,library,report,close}:{data:Dataset;project:Project;config:Visualization;result:Rendered;library:VizLibrary;report:(e:unknown)=>void;close:()=>void}){
  const [boards,setBoards]=useState<Boards>(noBoards),[id,setId]=useState(""),[name,setName]=useState(""),[linked,setLinked]=useState(false),[message,setMessage]=useState("");
  const saved=library.items.find(item=>item.id===library.draftId&&item.config.source.datasetId===data.id);
  useEffect(()=>{
    let live=true;
    void readBoards(data.id).then(next=>{if(live){setBoards(next);setId(next.active);}}).catch(()=>{if(live)setMessage("Could not read dashboards.");});
    return ()=>{live=false;};
  },[data.id]);
  async function pin(){
    if(!id&&!name.trim())return;
    try{
      await updateBoards(data.id,state=>{
        const existing=state.items.find(board=>board.id===id);
        const board=existing??{id:crypto.randomUUID(),name:name.trim(),filters:[],widgets:[]};
        const widget={...newWidget(data,Math.max(0,...board.widgets.map(w=>w.y+w.h))),title:config.title,visualization:{version:1 as const,config:{...config,dependencies:result.dependencies},filters:library.filters,projectId:project.id,linkedId:linked?saved?.id:undefined}};
        return {active:board.id,items:[...state.items.filter(b=>b.id!==board.id),{...board,widgets:[...board.widgets,widget]}]};
      });
      setMessage("Added to dashboard for "+data.name+".");
    }catch(e){report(e);}
  }
  return <section className="vz-export" aria-label="Dashboard destination"><div className="vz-panel-head"><h3>Add to Dashboard</h3><button className="ws-tool" onClick={close}>Close dashboard options</button></div>
    <div className="vz-inline"><label>Dashboard destination<select aria-label="Dashboard destination" value={id} onChange={e=>setId(e.target.value)}><option value="">Create dashboard</option>{boards.items.map(board=><option key={board.id} value={board.id}>{board.name}</option>)}</select></label>
      {!id&&<label>Dashboard name<input value={name} onChange={e=>setName(e.target.value)}/></label>}
      <label><input type="checkbox" checked={linked} disabled={!saved} onChange={e=>setLinked(e.target.checked)}/>Link to saved visualization</label>
      <button className="ws-primary" disabled={!id&&!name.trim()} onClick={()=>void pin()}>Pin visualization</button></div>
    {message&&<p role="status">{message} <Link href="/workspace/dashboard-builder">Open Dashboard Builder</Link></p>}
  </section>;
}
