import type {Parameters} from "./studio-sql";

export interface StudioChartSettings {
  kind:string; x:number; y:number; series:string; title:string; color:string; labels:boolean; legend:boolean; sort:string; aggregation?:"none"|"sum"|"mean"|"count";
}
export interface StudioDraft {
  id:string;
  name:string;
  sql:string;
  parameters:Parameters;
  savedSql?:string;
  chart?:StudioChartSettings;
}
export interface StudioSession {
  active:string;
  drafts:StudioDraft[];
  wrap:boolean;
  fontSize:number;
  showSchema?:boolean;
}

export const initialSql="SELECT * FROM dataset LIMIT 25";
export const defaultSession:StudioSession={
  active:"query-1",drafts:[{id:"query-1",name:"Query 1",sql:initialSql,parameters:{},savedSql:initialSql}],
  wrap:true,fontSize:14,
};
