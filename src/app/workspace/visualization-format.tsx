"use client";

import { themes,type Visualization,type VizOverlay,type VizRule,type VizStyle,type VizTheme } from "@/lib/data/visualization-config";

type Update=(config:Visualization)=>void;
const palette=(names:readonly string[])=>names.map(name=>({value:name,label:name}));
type Option={value:string;label:string};
function Pick({label,value,options,change}:{label:string;value:string;options:Option[];change:(value:string)=>void}){
  return <label>{label}<select value={value} onChange={e=>change(e.target.value)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
}
function Num({label,value,min,max,change}:{label:string;value?:number;min:number;max:number;change:(value:number|undefined)=>void}){
  return <label>{label}<input type="number" value={value??""} min={min} max={max} step="any" placeholder="Auto" onChange={e=>change(e.target.value===""?undefined:Math.max(min,Math.min(max,Number(e.target.value))))}/></label>;
}
function Color({label,value,change}:{label:string;value?:string;change:(value:string|undefined)=>void}){
  return <div className="vz-inline"><label>{label}<input type="color" value={value??"#5048c6"} onChange={e=>change(e.target.value)}/></label>
    {value&&<button className="ws-tool" onClick={()=>change(undefined)} aria-label={"Reset "+label}>Reset</button>}</div>;
}

export function VisualizationFormatting({config,change,custom}:{config:Visualization;change:Update;custom:VizTheme[]}){
  const {style,kind}=config, set=(patch:Partial<VizStyle>)=>change({...config,style:{...style,...patch}});
  const select=(key:keyof VizStyle,label:string,values:readonly string[],fallback:string)=> <Pick label={label} value={String(style[key]??fallback)} options={palette(values)} change={value=>set({[key]:value})}/>;
  const toggle=(key:"labels"|"legend"|"shadow"|"wrap"|"gradient"|"total",label:string)=> <label className="vz-toggle"><input type="checkbox" checked={Boolean(style[key])} onChange={e=>set({[key]:e.target.checked})}/>{label}</label>;
  const num=(key:keyof VizStyle,label:string,min:number,max:number)=> <Num label={label} value={style[key] as number|undefined} min={min} max={max} change={value=>set({[key]:value})}/>;
  const color=(key:keyof VizStyle,label:string)=> <Color label={label} value={style[key] as string|undefined} change={value=>set({[key]:value})}/>;
  const themed=custom.find(t=>t.name===style.theme);
  const colors=style.colors??themed?.colors??themes[style.theme as keyof typeof themes]??themes.Professional;
  const axisChart=!["pie","donut","treemap","funnel","radar","gauge","sankey","kpi","table"].includes(kind);
  return <div className="vz-controls">
    <label>Chart title<input value={config.title} maxLength={300} onChange={e=>change({...config,title:e.target.value})}/></label>
    <label>Subtitle<input value={config.subtitle} maxLength={300} onChange={e=>change({...config,subtitle:e.target.value})}/></label>
    <label>Description<textarea rows={2} maxLength={1600} value={config.description} onChange={e=>change({...config,description:e.target.value})}/></label>
    <Pick label="Chart theme" value={style.theme} options={palette([...Object.keys(themes),...custom.map(t=>t.name)])} change={name=>{
      const theme=custom.find(t=>t.name===name);
      set({theme:name,colors:theme?.colors,background:theme?.background??(name==="Dark"?"#171d2e":name==="Light"||name==="High Contrast"?"#ffffff":undefined),
        text:theme?.text??(name==="Dark"?"#f1f2fb":name==="Light"||name==="High Contrast"?"#1b2238":undefined)});
    }}/>
    <div className="vz-palette" aria-label="Active palette">{colors.map((c,i)=><label key={i} title={"Series or category color "+(i+1)}>
      <input type="color" value={c} aria-label={"Palette color "+(i+1)} onChange={e=>set({colors:colors.map((color,j)=>i===j?e.target.value:color)})}/></label>)}</div>
    {toggle("labels","Show data labels")}{toggle("legend","Show legend")}
    <details className="vz-disclosure"><summary>Typography, labels and tooltip</summary><div className="vz-controls">
      {select("font","Font family",["inherit","sans-serif","serif","monospace"],"inherit")}
      {num("size","Chart font size",9,30)}{select("weight","Font weight",["normal","bold"],"normal")}{select("align","Title alignment",["left","center","right"],"left")}{toggle("wrap","Wrap title")}
      {color("text","Text color")}
      {select("legendPosition","Legend position",["top","bottom","left","right"],"bottom")}{select("legendOrientation","Legend orientation",["horizontal","vertical"],"horizontal")}
      {num("legendSize","Legend font size",8,24)}{color("legendColor","Legend color")}
      {select("labelKind","Data label content",["value","percent","category"],"value")}{select("labelPosition","Data label position",["top","inside","outside","bottom"],"top")}
      {num("labelSize","Label size",8,24)}{color("labelColor","Label color")}
      {select("format","Number format",["integer","decimal","currency","percentage","scientific","compact"],"decimal")}{num("digits","Decimal places",0,8)}
      {style.format==="currency"&&<label>Currency code<input maxLength={3} value={style.currency??"USD"} onChange={e=>set({currency:e.target.value.toUpperCase()})}/></label>}
      <label>Locale<input maxLength={6} value={style.locale??""} placeholder="Browser locale" onChange={e=>set({locale:e.target.value||undefined})}/></label>
      <label>Prefix<input maxLength={24} value={style.prefix??""} onChange={e=>set({prefix:e.target.value})}/></label>
      <label>Suffix<input maxLength={24} value={style.suffix??""} onChange={e=>set({suffix:e.target.value})}/></label>
      <label>Tooltip title<input maxLength={300} value={style.tooltipTitle??""} onChange={e=>set({tooltipTitle:e.target.value})}/></label>
    </div></details>
    <details className="vz-disclosure"><summary>Appearance</summary><div className="vz-controls">
      {color("background","Chart background")}{color("border","Border color")}{num("borderWidth","Border width",0,8)}{num("radius","Corner radius",0,32)}
      {num("padding","Padding",0,60)}{num("margin","Chart margin",0,60)}{num("opacity","Color opacity",.1,1)}{toggle("shadow","Add shadow")}
      {["bar","column","line","area","stacked","combo"].includes(kind)&&select("variant","Chart variant",kind==="line"?["default","smooth","step","sparkline"]:kind==="area"?["default","stack","percent","smooth","step"]:["default","grouped","stack","percent","diverging"],"default")}
      {["column","bar","stacked","line","area","combo","sankey"].includes(kind)&&num("width","Bar, line or node width",1,kind==="line"||kind==="area"?12:80)}
      {["bar","column","stacked","sankey"].includes(kind)&&num("gap","Spacing",0,100)}
      {["column","bar","stacked","area"].includes(kind)&&toggle("gradient","Apply a gradient")}
      {["line","area","combo"].includes(kind)&&select("lineStyle","Line style",["solid","dashed","dotted"],"solid")}
      {["line","area","scatter","bubble"].includes(kind)&&<>{select("marker","Marker shape",["circle","rect","diamond","triangle"],"circle")}{num("markerSize","Marker size",1,60)}</>}
      {kind==="bubble"&&num("maxBubble","Largest bubble",6,100)}
      {kind==="donut"&&num("inner","Inner radius (%)",0,85)}
      {kind==="histogram"&&num("bins","Bin count",3,60)}
      {["heatmap","gauge","bullet"].includes(kind)&&<>{num("min","Scale minimum",-1e12,1e12)}{num("max","Scale maximum",-1e12,1e12)}</>}
      {["heatmap","candlestick"].includes(kind)&&<>{color("low",kind==="heatmap"?"Low color":"Falling price color")}{color("high",kind==="heatmap"?"High color":"Rising price color")}</>}
      {["gauge","bullet"].includes(kind)&&<label>Performance thresholds (comma-separated)<input key={kind} defaultValue={style.thresholds?.join(",")??""} onBlur={e=>set({thresholds:e.target.value.split(",").filter(v=>v.trim()&&Number.isFinite(Number(v))).map(Number).slice(0,5)})}/></label>}
      {kind==="waterfall"&&toggle("total","Include total")}
      {kind==="box"&&select("whiskers","Whiskers",["iqr","range"],"iqr")}
    </div></details>
    {axisChart&&<details className="vz-disclosure"><summary>Axes</summary><div className="vz-controls">
      {select("dateFormat","Date label format",["iso","month","year"],"iso")}
      {(kind==="combo"||kind==="pareto"?["x","y","y2"] as const:["x","y"] as const).map(key=>{
        const axis=style[key]??{},update=(patch:Partial<NonNullable<VizStyle["x"]>>)=>set({[key]:{...axis,...patch}});
        return <details key={key}><summary>{key==="y2"?"Secondary axis":key.toUpperCase()+" axis"}</summary>
          <label>Axis title<input value={axis.title??""} onChange={e=>update({title:e.target.value})}/></label>
          <label><input type="checkbox" checked={axis.show!==false} onChange={e=>update({show:e.target.checked})}/>Show axis</label>
          <label><input type="checkbox" checked={axis.log??false} onChange={e=>update({log:e.target.checked})}/>Logarithmic scale</label>
          <label><input type="checkbox" checked={axis.inverse??false} onChange={e=>update({inverse:e.target.checked})}/>Reverse axis</label>
          <label><input type="checkbox" checked={axis.grid??true} onChange={e=>update({grid:e.target.checked})}/>Gridlines</label>
          <Num label="Axis minimum" value={axis.min} min={-1e12} max={1e12} change={min=>update({min})}/>
          <Num label="Axis maximum" value={axis.max} min={-1e12} max={1e12} change={max=>update({max})}/>
          <Num label="Tick interval" value={axis.interval} min={.00001} max={1e12} change={interval=>update({interval})}/>
          <Num label="Label rotation" value={axis.rotation} min={-90} max={90} change={rotation=>update({rotation})}/>
          <Color label="Gridline color" value={axis.gridColor} change={gridColor=>update({gridColor})}/>
          <Pick label="Gridline style" value={axis.gridStyle??"solid"} options={palette(["solid","dashed","dotted"])} change={gridStyle=>update({gridStyle:gridStyle as typeof axis.gridStyle})}/>
        </details>;
      })}
    </div></details>}
  </div>;
}

export function VisualizationCalculations({config,change}:{config:Visualization;change:Update}){
  const options=config.options, set=(patch:Partial<Visualization["options"]>)=>change({...config,options:{...options,...patch}});
  return <details className="vz-disclosure"><summary>Data and calculations</summary><div className="vz-controls">
    <Num label="Point or category limit" value={options.limit} min={1} max={1000} change={limit=>set({limit:Math.trunc(limit??40)})}/>
    <Pick label="Sort and top/bottom N" value={options.sort} options={[{value:"category",label:"Category / chronological"},{value:"descending",label:"Top N by value"},{value:"ascending",label:"Bottom N by value"},{value:"query",label:"Source order"},{value:"manual",label:"Custom order"}]} change={sort=>set({sort:sort as typeof options.sort})}/>
    {options.sort==="manual"&&<label>Category order (one per line)<textarea defaultValue={options.order?.join("\n")} onBlur={e=>set({order:e.target.value.split(/\r?\n/).slice(0,100)})}/></label>}
    <label><input type="checkbox" checked={options.other} onChange={e=>set({other:e.target.checked})}/>Group remaining categories as Other</label>
    <Pick label="Missing values" value={options.missing} options={palette(["keep","drop","zero"])} change={missing=>set({missing:missing as typeof options.missing})}/>
    <Pick label="Calculation" value={options.calculation} options={palette(["none","percent","running","moving","rank"])} change={calculation=>set({calculation:calculation as typeof options.calculation})}/>
    {options.calculation==="moving"&&<Num label="Moving window" value={options.window} min={2} max={60} change={window=>set({window:Math.trunc(window??3)})}/>}
    <Num label="Fiscal year starts in month" value={options.fiscalMonth} min={1} max={12} change={fiscalMonth=>set({fiscalMonth:Math.trunc(fiscalMonth??1)})}/>
  </div></details>;
}

export function VisualizationDecorations({config,change}:{config:Visualization;change:Update}){
  const addRule=()=>change({...config,rules:[...config.rules,{id:crypto.randomUUID(),op:"greater",value:"0",color:"#0072b2"}]});
  const overlayKinds= config.kind==="scatter"||config.kind==="bubble"?["regression","trend"]:["average","median","min","max","target","constant","percentile","trend","moving","regression","forecast","band","highlight","note","event","peak","trough"];
  const canOverlay=["column","line","area","combo","scatter","bubble"].includes(config.kind);
  const canColor=["bar","column","line","area","combo","scatter","bubble","pie","donut","treemap","funnel","pareto","bullet","stacked"].includes(config.kind);
  return <>
    {canColor&&<details className="vz-disclosure"><summary>Conditional formatting · {config.rules.length}</summary>
      <p>The first matching rule sets the point color.</p>
      {config.rules.map((rule,i)=>{
        const edit=(patch:Partial<VizRule>)=>change({...config,rules:config.rules.map((r,j)=>j===i?{...r,...patch}:r)});
        return <div className="vz-filter vz-controls" key={rule.id}>
          <Pick label="Condition" value={rule.op} options={palette(["greater","less","equal","between","above-target","below-target","positive","negative","top","bottom","category","gradient","band"])} change={op=>edit({op:op as VizRule["op"]})}/>
          {["greater","less","equal","between","top","bottom","category","band"].includes(rule.op)&&<label>Rule value<input value={rule.value} maxLength={300} onChange={e=>edit({value:e.target.value})}/></label>}
          {["between","band"].includes(rule.op)&&<label>Rule upper bound<input value={rule.to??""} onChange={e=>edit({to:e.target.value})}/></label>}
          <label>Rule color<input type="color" value={rule.color} onChange={e=>edit({color:e.target.value})}/></label>
          <div className="vz-inline"><button className="ws-tool" disabled={i===0} onClick={()=>{const rules=[...config.rules];[rules[i-1],rules[i]]=[rules[i],rules[i-1]];change({...config,rules});}}>Move rule up</button>
            <button className="ws-tool" onClick={()=>change({...config,rules:config.rules.filter((_,j)=>i!==j)})}>Remove rule</button></div>
        </div>;
      })}
      <button className="ws-tool" disabled={config.rules.length>=24} onClick={addRule}>Add rule</button>
    </details>}
    {canOverlay&&<details className="vz-disclosure"><summary>Overlays and annotations · {config.overlays.length}</summary>
      <p>Overlays use the displayed series. A forecast requires a complete, ordered time series.</p>
      {config.overlays.map((overlay,i)=>{
        const edit=(patch:Partial<VizOverlay>)=>change({...config,overlays:config.overlays.map((o,j)=>j===i?{...o,...patch}:o)});
        return <div className="vz-filter vz-controls" key={overlay.id}>
          <Pick label="Overlay method" value={overlay.kind} options={palette(overlayKinds)} change={kind=>edit({kind:kind as VizOverlay["kind"]})}/>
          <label>Annotation label<input value={overlay.label??""} maxLength={300} onChange={e=>edit({label:e.target.value})}/></label>
          {["constant","percentile","moving","forecast","band"].includes(overlay.kind)&&<Num label="Overlay value" value={overlay.value} min={-1e12} max={1e12} change={value=>edit({value})}/>}
          {overlay.kind==="band"&&<Num label="Band end" value={overlay.end} min={-1e12} max={1e12} change={end=>edit({end})}/>}
          {["highlight","note","event"].includes(overlay.kind)&&<label>Category or date<input value={overlay.category??""} onChange={e=>edit({category:e.target.value})}/></label>}
          <Color label="Overlay color" value={overlay.color} change={color=>edit({color})}/>
          <button className="ws-tool" onClick={()=>change({...config,overlays:config.overlays.filter((_,j)=>i!==j)})}>Remove overlay</button>
        </div>;
      })}
      <button className="ws-tool" disabled={config.overlays.length>=24} onClick={()=>change({...config,overlays:[...config.overlays,{id:crypto.randomUUID(),kind:overlayKinds[0] as VizOverlay["kind"]}]})}>Add overlay</button>
    </details>}
  </>;
}
