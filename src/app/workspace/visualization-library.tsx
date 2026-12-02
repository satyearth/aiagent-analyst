"use client";

import { useWorkspaceDialog } from "./workspace-dialog";

import Image from "next/image";
import { useRef,useState } from "react";
import { resultCsv } from "@/lib/data/export";
import { download } from "@/lib/data/download";
import { charts,themeSchema,themes,visualizationSchema,type SavedViz,type Visualization,type VizLibrary,type VizTheme } from "@/lib/data/visualization-config";
import { downloadVisualization,visualizationBlob,type VizExportOptions } from "@/lib/data/visualization-export";
import { paperChart, workspaceChart } from "@/lib/data/chart-theme";
import type { VizResult } from "@/lib/data/visualization-query";
import type { Dataset } from "@/lib/data/catalog";

export function VisualizationLibrary({library,datasets,update,open,report}:{library:VizLibrary;datasets:Dataset[];update:(library:VizLibrary)=>void;open:(config:Visualization,id?:string)=>void;report:(error:unknown)=>void}){
  const { confirm } = useWorkspaceDialog();
  const [search,setSearch]=useState(""),[sort,setSort]=useState("recent"),[favorites,setFavorites]=useState(false);
  const list=library.items.filter(item=>(!favorites||item.favorite)&&[item.config.title,item.folder,...item.tags].join(" ").toLowerCase().includes(search.toLowerCase()))
    .sort((a,b)=>sort==="name"?a.config.title.localeCompare(b.config.title):sort==="oldest"?a.created-b.created:b.changed-a.changed);
  const info=(item:SavedViz)=>datasets.find(d=>d.id===item.config.source.datasetId);
  function revise(item:SavedViz,patch:Partial<SavedViz>){update({...library,items:library.items.map(v=>v.id===item.id?{...v,...patch}:v)});}
  function duplicate(item:SavedViz){
    if(library.items.length>=100){report("The project library supports up to 100 visualizations.");return;}
    const now=Date.now(),copy={...item,id:crypto.randomUUID(),config:{...item.config,title:item.config.title+" copy"},created:now,changed:now,history:[]};
    update({...library,items:[...library.items,copy]});open(copy.config,copy.id);
  }
  async function importConfig(file?:File){
    try{
      if(!file)return;
      if(file.size>128_000)throw new Error("Import a configuration smaller than 128 KB.");
      const parsed=visualizationSchema.safeParse(JSON.parse(await file.text()));
      if(!parsed.success)throw new Error("The configuration contains unsupported or invalid settings.");
      if(!datasets.some(d=>d.id===parsed.data.source.datasetId))throw new Error("This configuration references a dataset outside the project.");
      open(parsed.data);
    }catch(e){report(e);}
  }
  return <section className="vz-library ws-panel" aria-label="Visualization library">
    <div className="vz-panel-head"><h2>Visualization library</h2><span>{library.items.length} saved</span></div>
    <div className="vz-inline vz-library-controls">
      <label>Search visualizations<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <label>Sort by<select value={sort} onChange={e=>setSort(e.target.value)}><option value="recent">Recently edited</option><option value="name">Name</option><option value="oldest">Oldest first</option></select></label>
      <label><input type="checkbox" checked={favorites} onChange={e=>setFavorites(e.target.checked)}/>Favorites only</label>
      <button className="ws-tool" onClick={()=>update({...library,layout:{...library.layout,view:library.layout.view==="grid"?"list":"grid"}})}>{library.layout.view==="grid"?"List view":"Grid view"}</button>
      <label>Import visualization configuration<input type="file" accept=".json,application/json" onChange={e=>{const f=e.target.files?.[0];e.target.value="";void importConfig(f);}}/></label>
    </div>
    <div className={"vz-library-items "+(library.layout.view==="list"?"vz-library-list":"")}>
      {list.map(item=><article key={item.id}>
        <div className="vz-library-title"><button onClick={()=>open(item.config,item.template?undefined:item.id)}>{item.config.title}</button><button aria-pressed={item.favorite} className="ws-tool" onClick={()=>revise(item,{favorite:!item.favorite})}>{item.favorite?"Favorited":"Favorite"}</button></div>
        <p>{charts[item.config.kind].label} · {info(item)?.name??"Missing source"} · {new Date(item.changed).toLocaleDateString()}</p>
        <details className="vz-disclosure"><summary>Details and versions</summary>
          <p>Created {new Date(item.created).toLocaleString()}. Last edited {new Date(item.changed).toLocaleString()}.</p>
          <label>Collection<input value={item.folder} maxLength={100} onChange={e=>revise(item,{folder:e.target.value})}/></label>
          <label>Tags (comma-separated)<input defaultValue={item.tags.join(", ")} onBlur={e=>revise(item,{tags:e.target.value.split(",").map(x=>x.trim().slice(0,100)).filter(Boolean).slice(0,20)})}/></label>
          <label><input type="checkbox" checked={item.template??false} onChange={e=>revise(item,{template:e.target.checked})}/>Use as template</label>
          {item.history.map((version,index)=><button className="ws-tool" key={index} onClick={()=>open(version.config,item.id)}>Restore {new Date(version.at).toLocaleString()} as draft</button>)}
          <div className="vz-inline"><button className="ws-tool" onClick={()=>duplicate(item)}>Duplicate saved visualization</button><button className="ws-tool" onClick={async()=>{if(await confirm("Delete "+item.config.title+" from this project?", "Delete visualization", true))update({...library,items:library.items.filter(v=>v.id!==item.id)});}}>Delete visualization</button></div>
        </details>
      </article>)}
      {!list.length&&<p>{library.items.length?"No saved visualizations match.":"Save a visualization to build your project library."}</p>}
    </div>
  </section>;
}

const presets=[
  {domain:"Sales",name:"Revenue trend",kind:"line",fields:["Date","Recorded amount"]},
  {domain:"Finance",name:"Actual versus target",kind:"bullet",fields:["Actual","Target"]},
  {domain:"Human Resources",name:"Employee distribution",kind:"histogram",fields:["Numeric measure"]},
  {domain:"Marketing",name:"Conversion funnel",kind:"funnel",fields:["Ordered stage","Stage count"]},
  {domain:"E-commerce",name:"Contribution by product",kind:"pareto",fields:["Product","Additive measure"]},
  {domain:"Education",name:"Performance by subject",kind:"column",fields:["Subject","Score"]},
  {domain:"Healthcare",name:"Operational volume",kind:"line",fields:["Date","Approved operational count"]},
  {domain:"Inventory",name:"Inventory classification",kind:"treemap",fields:["Product category","Stock measure"]},
  {domain:"Supply Chain",name:"Supplier comparison",kind:"bar",fields:["Supplier","Comparable measure"]},
  {domain:"Customer Analytics",name:"Cohort activity",kind:"heatmap",fields:["Cohort","Period offset","Active count"]},
] as const;
export function VisualizationTemplates({open}:{open:(kind:Visualization["kind"],title:string)=>void}){
  const [domain,setDomain]=useState<string>(presets[0].domain);
  const template=presets.find(p=>p.domain===domain)??presets[0];
  return <details className="vz-disclosure"><summary>Business templates</summary><div className="vz-controls">
    <label>Business domain<select value={domain} onChange={e=>setDomain(e.target.value)}>{presets.map(p=><option key={p.domain}>{p.domain}</option>)}</select></label>
    <p>{template.name} · Confirm {template.fields.join(", ").toLowerCase()} at a consistent row grain.</p>
    <button className="ws-tool" onClick={()=>open(template.kind,template.name)}>Use template and map fields</button>
  </div></details>;
}
export function VisualizationThemeLibrary({custom,style,update,apply,report}:{custom:VizTheme[];style:Visualization["style"];update:(themes:VizTheme[])=>void;apply:(theme:VizTheme)=>void;report:(error:unknown)=>void}){
  const { confirm } = useWorkspaceDialog();
  const [name,setName]=useState(""),[current,setCurrent]=useState("");
  const selected=custom.find(theme=>theme.id===current);
  const colors=style.colors??[...(themes[style.theme as keyof typeof themes]??themes.Professional)];
  function save(copy:boolean){
    const parsed=themeSchema.safeParse({id:!copy&&selected?selected.id:crypto.randomUUID(),name:name.trim(),colors:[...colors],background:style.background,text:style.text});
    if(!parsed.success||!parsed.data.name||Object.hasOwn(themes,parsed.data.name)||custom.some(t=>t.name===parsed.data.name&&t.id!==parsed.data.id)){report("Enter a unique theme name.");return;}
    if(custom.length>=30&&!custom.some(t=>t.id===parsed.data.id)){report("The project supports up to 30 custom themes.");return;}
    const theme=parsed.data;
    update([...custom.filter(t=>t.id!==theme.id),theme]);setCurrent(theme.id);apply(theme);
  }
  async function upload(file?:File){
    try{
      if(!file)return;
      if(file.size>8192||custom.length>=30)throw new Error("Use a theme file under 8 KB and keep at most 30 themes.");
      const proposed=themeSchema.parse(JSON.parse(await file.text()));
      if(!proposed.name.trim()||Object.hasOwn(themes,proposed.name)||custom.some(t=>t.name===proposed.name))throw new Error("Use a unique theme name.");
      const theme={...proposed,id:crypto.randomUUID()};update([...custom,theme]);setCurrent(theme.id);setName(theme.name);apply(theme);
    }catch(e){report("Theme import failed. "+String(e));}
  }
  return <details className="vz-disclosure"><summary>Custom themes</summary><div className="vz-controls">
    <label>Saved theme<select value={current} onChange={e=>{const theme=custom.find(t=>t.id===e.target.value);setCurrent(e.target.value);setName(theme?.name??"");if(theme)apply(theme);}}>
      <option value="">New theme</option>{custom.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
    <label>Theme name<input value={name} maxLength={120} onChange={e=>setName(e.target.value)}/></label>
    <button className="ws-tool" disabled={!name.trim()} onClick={()=>save(false)}>{selected?"Update or rename theme":"Save current colors as theme"}</button>
    {selected&&<><button className="ws-tool" onClick={()=>{setName(selected.name+" copy");setCurrent("");}}>Duplicate theme as draft</button>
      <button className="ws-tool" onClick={()=>download(new Blob([JSON.stringify(selected)],{type:"application/json"}),"visualization-theme.json")}>Export theme JSON</button>
      <button className="ws-tool" onClick={async()=>{if(await confirm("Remove "+selected.name+"?", "Remove theme", true)){update(custom.filter(t=>t.id!==current));setCurrent("");setName("");}}}>Remove theme</button></>}
    <label>Import theme JSON<input type="file" accept=".json,application/json" onChange={e=>{const f=e.target.files?.[0];e.target.value="";void upload(f);}}/></label>
  </div></details>;
}

export function VisualizationExport({config,data,close,report}:{config:Visualization;data?:VizResult;close:()=>void;report:(e:unknown)=>void}){
  const [settings,setSettings]=useState<VizExportOptions>({format:"png",width:1200,height:720,ratio:2,title:true,legend:true,background:"",name:config.title});
  const [busy,setBusy]=useState(false),[preview,setPreview]=useState(""),[status,setStatus]=useState("");
  const panel=useRef<HTMLDivElement>(null);
  const edit=(patch:Partial<VizExportOptions>)=>{setSettings({...settings,...patch});setPreview("");setStatus("");};
  async function perform(mode:"download"|"copy"|"preview"){
    setBusy(true);setStatus("");
    try{
      const theme=panel.current?workspaceChart(panel.current):paperChart;
      if(mode==="download")await downloadVisualization(config,data,settings,theme);
      else{
        const blob=await visualizationBlob(config,data,{...settings,format:"png",ratio:mode==="preview"?1:settings.ratio},theme);
        if(mode==="copy"){
          if(!navigator.clipboard?.write||typeof ClipboardItem==="undefined")throw new Error("Image clipboard is unavailable. Use PNG download.");
          await navigator.clipboard.write([new ClipboardItem({"image/png":blob})]);setStatus("Chart copied as PNG.");
        }else{
          const reader=new FileReader();
          const result=await new Promise<string>((resolve,reject)=>{reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(blob);});
          setPreview(result);
        }
      }
    }catch(e){report(e);}
    finally{setBusy(false);}
  }
  return <div className="vz-export" ref={panel} aria-label="Visualization export options">
    <div className="vz-panel-head"><h3>Export filtered visualization</h3><button className="ws-tool" onClick={close}>Close export</button></div>
    <div className="vz-inline">
      <label>Export format<select aria-label="Export format" value={settings.format} onChange={e=>edit({format:e.target.value as VizExportOptions["format"]})}>{["png","jpeg","svg","pdf","csv","json"].map(format=><option key={format}>{format}</option>)}</select></label>
      <label>Filename<input value={settings.name} onChange={e=>edit({name:e.target.value})}/></label>
      {!["csv","json"].includes(settings.format)&&<>
        {(["width","height","ratio"] as const).map(key=><label key={key}>{key==="ratio"?"Pixel ratio":key}<input type="number" value={settings[key]} min={key==="ratio"?1:key==="width"?320:200} max={key==="ratio"?3:4000} onChange={e=>edit({[key]:+e.target.value})}/></label>)}
        <label>Export background<input type="color" value={settings.background||"#ffffff"} onChange={e=>edit({background:e.target.value})}/></label>
        <button className="ws-tool" onClick={()=>edit({background:""})}>Use chart background</button>
        <label><input type="checkbox" checked={settings.title} onChange={e=>edit({title:e.target.checked})}/>Include title</label>
        <label><input type="checkbox" checked={settings.legend} onChange={e=>edit({legend:e.target.checked})}/>Include legend</label>
      </>}
    </div>
    <div className="vz-inline"><button className="ws-primary" disabled={busy||(!data&&settings.format!=="json")} onClick={()=>void perform("download")}>Download visualization</button>
      <button className="ws-tool" disabled={busy||!data} onClick={()=>void perform("preview")}>Preview export</button>
      <button className="ws-tool" disabled={busy||!data} onClick={()=>void perform("copy")}>Copy PNG</button>
      <p>{settings.format==="svg"?"Vector image":settings.format==="pdf"?"PDF with a raster chart":"Chart data and images use the current filtered result."}</p>
    </div>
    {status&&<p role="status">{status}</p>}
    {preview&&<figure><figcaption>Export preview</figcaption><Image src={preview} alt="Preview of chart export" width={settings.width} height={settings.height} unoptimized/></figure>}
  </div>;
}
export function downloadChartRows(data:VizResult){download(resultCsv(data.result),"visualization-data.csv");}
