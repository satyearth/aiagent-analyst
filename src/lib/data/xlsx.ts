import {Zip,ZipDeflate,strToU8} from "fflate";
import type {AsyncDuckDBConnection} from "@duckdb/duckdb-wasm";
const xml=(v:string)=>v.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const main="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg="http://schemas.openxmlformats.org/package/2006/relationships";
function column(i:number){let s="";for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;}
function cell(value:string|null,ref:string,type:string){
 if(value===null)return "";
 if(value.length>32767)throw new Error("Excel cells support 32,767 characters. Use CSV, JSON or Parquet for this dataset.");
 if(type==="BOOLEAN")return `<c r="${ref}" t="b"><v>${value==="true"?1:0}</v></c>`;
 if(/INT|DECIMAL|DOUBLE|FLOAT|REAL/.test(type)&&/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(value)&&value.replace(/[^0-9]/g,"").length<=15)return `<c r="${ref}"><v>${value}</v></c>`;
 const safe=value.replace(/_x[0-9a-f]{4}_/gi,m=>"_x005F_"+m.slice(1)).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\r]/g,c=>"_x"+c.charCodeAt(0).toString(16).padStart(4,"0")+"_");
 return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(safe)}</t></is></c>`;
}
export async function workbookExport(conn:AsyncDuckDBConnection,sql:string,signal:AbortSignal,progress:(s:string)=>void){
 const desc=await conn.query("DESCRIBE ("+sql+")");
 const fields=desc.toArray().map(r=>({name:String(r.column_name),type:String(r.column_type)}));
 if(fields.length>16384)throw new Error("Too many columns for Excel.");
 const parts:BlobPart[]=[];const zip=new Zip((err,chunk)=>{if(err)throw err;parts.push(new Uint8Array(chunk));});
 function add(path:string,text:string){const entry=new ZipDeflate(path);zip.add(entry);entry.push(strToU8(text),true);}
 add("[Content_Types].xml",'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
 add("_rels/.rels",`<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
 add("xl/workbook.xml",`<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`);
 add("xl/_rels/workbook.xml.rels",`<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`);
 const sheet=new ZipDeflate("xl/worksheets/sheet1.xml",{level:3});zip.add(sheet);
 const push=(s:string,end=false)=>sheet.push(strToU8(s),end);
 const cols=fields.map((_,i)=>column(i));let row=1;
 push(`<worksheet xmlns="${main}"><sheetData><row r="1">${fields.map((f,i)=>cell(f.name,cols[i]+"1","VARCHAR")).join("")}</row>`);
 const stream=await conn.send("SELECT COLUMNS(*)::VARCHAR FROM ("+sql+") exported",true);
 for await(const batch of stream){const vectors=cols.map((_,i)=>batch.getChildAt(i)!);let chunk="";
   for(let j=0;j<batch.numRows;j++){signal.throwIfAborted();if(++row>1048576)throw new Error("Excel sheet row limit reached. Choose CSV or Parquet.");
     chunk+='<row r="'+row+'">'+vectors.map((v,i)=>cell(v.get(j),cols[i]+row,fields[i].type)).join("")+"</row>";
     if(chunk.length>262144){push(chunk);chunk="";await new Promise(r=>setTimeout(r,0));}
   }
   if(chunk)push(chunk);progress((row-1).toLocaleString()+" rows written");
 }
 push("</sheetData></worksheet>",true);zip.end();
 return new Blob(parts,{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
