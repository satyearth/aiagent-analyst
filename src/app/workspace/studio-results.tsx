"use client";

import {useMemo,useRef,useState} from "react";
import {download} from "@/lib/data/download";
import {resultCsv} from "@/lib/data/export";
import type {StudioResult} from "@/lib/data/studio-sql";
import { numeric } from "@/lib/data/analytics";

export function StudioResults({result}:{result:StudioResult}){
  const [search,setSearch]=useState(""),[page,setPage]=useState(0),[pageSize,setPageSize]=useState(25);
  const [columns,setColumns]=useState(()=>result.columns.map((_,i)=>i));
  const [hidden,setHidden]=useState<number[]>([]),[pinned,setPinned]=useState<number[]>([]);
  const [widths,setWidths]=useState<Record<number,number>>({});
  const [sort,setSort]=useState<{column:number;ascending:boolean}>();
  const [row,setRow]=useState<number>(),[cell,setCell]=useState<number>(),[detail,setDetail]=useState(false);
  const [notice,setNotice]=useState(""),[field,setField]=useState(-1),[format,setFormat]=useState(false),[scrolled,setScrolled]=useState(0);
  const root=useRef<HTMLDivElement>(null);
  const filtered=useMemo(()=>{
    const rows=result.rows.map((values,index)=>({values,index})).filter(item=>!search||(field>=0?[item.values[field]]:item.values).some(v=>(v??"NULL").toLowerCase().includes(search.toLowerCase())));
    if(sort)rows.sort((a,b)=>{
      const x=a.values[sort.column],y=b.values[sort.column];
      if(x===y)return a.index-b.index;
      if(x===null)return 1;if(y===null)return -1;
      const kind=result.types[sort.column];
      const compare=/INT|FLOAT|DOUBLE|DECIMAL/.test(kind)&&Number.isFinite(Number(x))&&Number.isFinite(Number(y))&&!/HUGEINT|BIGINT/.test(kind)?Number(x)-Number(y):x.localeCompare(y,undefined,{numeric:true});return sort.ascending?compare:-compare;
    });
    return rows;
  },[result,search,sort,field]);
  const order=[...pinned.filter(c=>!hidden.includes(c)),...columns.filter(c=>!hidden.includes(c)&&!pinned.includes(c))];
  const pages=Math.max(1,Math.ceil(filtered.length/pageSize));
  const current=Math.min(page,pages-1);
  const selection=row===undefined?undefined:result.rows[row];
  const pageRows=filtered.slice(current*pageSize,(current+1)*pageSize),rowHeight=36;
  const windowed=pageRows.length>50;
  const start=windowed?Math.min(pageRows.length-20,Math.max(0,Math.floor(scrolled/rowHeight)-5)):0;
  const end=windowed?Math.min(pageRows.length,start+30):pageRows.length;
  const numberFormatter=new Intl.NumberFormat(undefined,{maximumFractionDigits:10});
  const dateFormatter=new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeZone:"UTC"});
  function display(value:string|null,column:number){
    if(value===null)return <em>NULL</em>;
    if(!format)return value;
    const type=result.types[column];
    if(/^(U?TINYINT|U?SMALLINT|U?INTEGER|FLOAT|DOUBLE|DECIMAL)/.test(type)&&Number.isFinite(Number(value)))return numberFormatter.format(Number(value));
    if(type==="DATE"&&Number.isFinite(Date.parse(value)))return dateFormatter.format(new Date(value));
    return value;
  }
  function move(index:number,delta:number){
    const next=[...columns];
    [next[index],next[index+delta]]=[next[index+delta],next[index]];
    setColumns(next);
  }
  function project(rows:StudioResult["rows"]){return {columns:order.map(c=>result.columns[c]),rows:rows.map(r=>order.map(c=>r[c]))};}
  async function copy(kind:"cell"|"row"|"csv"|"json"){
    try{
      const chosen=selection?[selection]:filtered.map(x=>x.values);
      const projected=project(chosen);
      const text=kind==="csv"?await resultCsv(projected).text():kind==="json"?JSON.stringify(projected):
        kind==="cell"?String(selection?.[cell??0]??""):selection?.map(c=>c??"").join("\t")??"";
      await navigator.clipboard.writeText(text);setNotice("Copied preview "+kind+".");
    }catch(e){setNotice(String(e));}
  }
  let offset=48;
  const positions=new Map<number,number>();
  for(const index of pinned.filter(c=>!hidden.includes(c))){positions.set(index,offset);offset+=widths[index]??150;}
  return <div className="ws-studio-results" ref={root}>
    <fieldset><legend>Preview controls</legend>
      <label>Search result preview<input aria-label="Search result preview" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/></label>
      <label>Search column<select value={field} onChange={e=>{setField(+e.target.value);setPage(0);}}><option value={-1}>All columns</option>{result.columns.map((name,i)=><option key={i} value={i}>{name}</option>)}</select></label>
      <label><input type="checkbox" checked={format} onChange={e=>setFormat(e.target.checked)}/>Format numbers and dates</label>
      <label>Rows per page<select aria-label="Result page size" value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(0);}}>{[25,50,100].map(n=><option key={n}>{n}</option>)}</select></label>
      <button onClick={()=>void copy("cell")} disabled={row===undefined||cell===undefined}>Copy cell</button>
      <button onClick={()=>void copy("row")} disabled={!selection}>Copy row</button>
      <button onClick={()=>void copy("csv")}>Copy preview as CSV</button>
      <button onClick={()=>void copy("json")}>Copy preview as JSON</button>
      <button onClick={()=>download(resultCsv(project(filtered.map(item=>item.values))),"filtered-preview.csv")}>Download filtered preview CSV</button>
      <button disabled={!selection} onClick={()=>selection&&download(resultCsv(project([selection])),"selected-row.csv")}>Download selected row CSV</button>
      <button onClick={()=>setDetail(!detail)} disabled={!selection}>Row details</button>
      <button onClick={()=>void (document.fullscreenElement?document.exitFullscreen():root.current?.requestFullscreen())?.catch(e=>setNotice(String(e)))}>Toggle fullscreen results</button>
    </fieldset>
    <details><summary>Result columns</summary><fieldset>{columns.map((c,i)=><div key={c}>
      <strong>{result.columns[c]}</strong> <small>{result.types[c]}</small>
      <label><input type="checkbox" checked={!hidden.includes(c)} onChange={e=>setHidden(e.target.checked?hidden.filter(x=>x!==c):[...hidden,c])}/>Visible</label>
      <label><input type="checkbox" checked={pinned.includes(c)} onChange={e=>setPinned(e.target.checked?[...pinned,c]:pinned.filter(x=>x!==c))}/>Pinned</label>
      <button disabled={i===0} aria-label={"Move "+result.columns[c]+" left"} onClick={()=>move(i,-1)}>←</button>
      <button disabled={i===columns.length-1} aria-label={"Move "+result.columns[c]+" right"} onClick={()=>move(i,1)}>→</button>
      <label>Width<input type="range" min="85" max="400" value={widths[c]??150} onChange={e=>setWidths({...widths,[c]:Number(e.target.value)})}/></label>
    </div>)}</fieldset></details>
    <div className="ws-grid-scroll" onScroll={e=>{if(windowed)setScrolled(e.currentTarget.scrollTop);}}><table>
      <thead><tr><th scope="col" className="ws-studio-row-number">#</th>{order.map(c=><th key={c} scope="col" style={{minWidth:widths[c]??150,left:positions.get(c)}} className={positions.has(c)?"ws-studio-pinned":undefined}>
        <button className="ws-tool" onClick={()=>setSort({column:c,ascending:sort?.column===c?!sort.ascending:true})}>{result.columns[c]}{sort?.column===c?(sort.ascending?" ↑":" ↓"):""}</button>
      </th>)}</tr></thead>
      <tbody>{start>0&&<tr aria-hidden="true"><td colSpan={order.length+1} style={{height:start*rowHeight,padding:0,border:0}}/></tr>}
      {pageRows.slice(start,end).map(item=><tr key={item.index} style={windowed?{height:rowHeight}:undefined}>
        <th scope="row" className="ws-studio-row-number"><button className="ws-tool" aria-label={"Select result row "+(item.index+1)} aria-pressed={row===item.index} onClick={()=>{setRow(item.index);setCell(undefined);}}>{item.index+1}</button></th>
        {order.map(c=><td tabIndex={0} key={c} data-numeric={numeric(result.types[c]) || undefined} data-selected={row===item.index&&cell===c} style={{left:positions.get(c)}} className={positions.has(c)?"ws-studio-pinned":undefined}
          onClick={()=>{setRow(item.index);setCell(c);}} onKeyDown={e=>{if(e.key==="Enter"){setRow(item.index);setCell(c);}}}>{display(item.values[c],c)}</td>)}
      </tr>)}{end<pageRows.length&&<tr aria-hidden="true"><td colSpan={order.length+1} style={{height:(pageRows.length-end)*rowHeight,padding:0,border:0}}/></tr>}</tbody>
    </table></div>
    <div className="ws-bar-group"><button className="ws-tool" disabled={!current} onClick={()=>setPage(current-1)}>Previous result page</button>
      <span>{filtered.length} preview rows · Page {current+1} of {pages}</span>
      <button className="ws-tool" disabled={current+1>=pages} onClick={()=>setPage(current+1)}>Next result page</button>
    </div>
    {detail&&selection&&<dl className="ws-statistics">{result.columns.map((c,i)=><div key={i}><dt>{c}</dt><dd>{selection[i]??"NULL"}</dd></div>)}</dl>}
    {notice&&<p role="status">{notice}</p>}
  </div>;
}
