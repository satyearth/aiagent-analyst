"use client";

import {useMemo,useRef,useState} from "react";
import {resultCsv} from "@/lib/data/export";
import type {StudioResult} from "@/lib/data/studio-sql";

export function StudioResults({result}:{result:StudioResult}){
  const [search,setSearch]=useState(""),[page,setPage]=useState(0),[pageSize,setPageSize]=useState(25);
  const [columns,setColumns]=useState(()=>result.columns.map((_,i)=>i));
  const [hidden,setHidden]=useState<number[]>([]),[pinned,setPinned]=useState<number[]>([]);
  const [widths,setWidths]=useState<Record<number,number>>({});
  const [sort,setSort]=useState<{column:number;ascending:boolean}>();
  const [row,setRow]=useState<number>(),[cell,setCell]=useState<number>(),[detail,setDetail]=useState(false);
  const [notice,setNotice]=useState("");
  const root=useRef<HTMLDivElement>(null);
  const filtered=useMemo(()=>{
    const rows=result.rows.map((values,index)=>({values,index})).filter(item=>item.values.some(v=>v?.toLowerCase().includes(search.toLowerCase())||!search));
    if(sort)rows.sort((a,b)=>{
      const x=a.values[sort.column],y=b.values[sort.column];
      if(x===y)return a.index-b.index;
      if(x===null)return 1;if(y===null)return -1;
      const compare=x.localeCompare(y,undefined,{numeric:true});return sort.ascending?compare:-compare;
    });
    return rows;
  },[result,search,sort]);
  const order=[...pinned.filter(c=>!hidden.includes(c)),...columns.filter(c=>!hidden.includes(c)&&!pinned.includes(c))];
  const pages=Math.max(1,Math.ceil(filtered.length/pageSize));
  const current=Math.min(page,pages-1);
  const selection=row===undefined?undefined:result.rows[row];
  function move(index:number,delta:number){
    const next=[...columns];
    [next[index],next[index+delta]]=[next[index+delta],next[index]];
    setColumns(next);
  }
  async function copy(kind:"cell"|"row"|"csv"|"json"){
    try{
      const chosen=selection?[selection]:filtered.map(x=>x.values);
      const projected={columns:order.map(c=>result.columns[c]),rows:chosen.map(r=>order.map(c=>r[c]))};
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
      <label>Rows per page<select aria-label="Result page size" value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(0);}}>{[25,50,100].map(n=><option key={n}>{n}</option>)}</select></label>
      <button onClick={()=>void copy("cell")} disabled={row===undefined||cell===undefined}>Copy cell</button>
      <button onClick={()=>void copy("row")} disabled={!selection}>Copy row</button>
      <button onClick={()=>void copy("csv")}>Copy preview as CSV</button>
      <button onClick={()=>void copy("json")}>Copy preview as JSON</button>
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
    <div className="ws-grid-scroll"><table>
      <thead><tr><th scope="col" className="ws-studio-row-number">#</th>{order.map(c=><th key={c} scope="col" style={{minWidth:widths[c]??150,left:positions.get(c)}} className={positions.has(c)?"ws-studio-pinned":undefined}>
        <button className="ws-tool" onClick={()=>setSort({column:c,ascending:sort?.column===c?!sort.ascending:true})}>{result.columns[c]}{sort?.column===c?(sort.ascending?" ↑":" ↓"):""}</button>
      </th>)}</tr></thead>
      <tbody>{filtered.slice(current*pageSize,(current+1)*pageSize).map(item=><tr key={item.index}>
        <th scope="row" className="ws-studio-row-number"><button className="ws-tool" aria-label={"Select result row "+(item.index+1)} aria-pressed={row===item.index} onClick={()=>{setRow(item.index);setCell(undefined);}}>{item.index+1}</button></th>
        {order.map(c=><td tabIndex={0} key={c} data-selected={row===item.index&&cell===c} style={{left:positions.get(c)}} className={positions.has(c)?"ws-studio-pinned":undefined}
          onClick={()=>{setRow(item.index);setCell(c);}} onKeyDown={e=>{if(e.key==="Enter"){setRow(item.index);setCell(c);}}}>{item.values[c]??<em>NULL</em>}</td>)}
      </tr>)}</tbody>
    </table></div>
    <div className="ws-bar-group"><button className="ws-tool" disabled={!current} onClick={()=>setPage(current-1)}>Previous result page</button>
      <span>{filtered.length} preview rows · Page {current+1} of {pages}</span>
      <button className="ws-tool" disabled={current+1>=pages} onClick={()=>setPage(current+1)}>Next result page</button>
    </div>
    {detail&&selection&&<dl className="ws-statistics">{result.columns.map((c,i)=><div key={i}><dt>{c}</dt><dd>{selection[i]??"NULL"}</dd></div>)}</dl>}
    {notice&&<p role="status">{notice}</p>}
  </div>;
}
