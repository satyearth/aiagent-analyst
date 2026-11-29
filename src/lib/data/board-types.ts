import type { Mapping, Filter } from "./analytics";
export interface Position {x:number;y:number;w:number;h:number}
export interface Widget extends Position {
  id:string;title:string;mapping:Mapping;color:string;labels:boolean;queryId:string;drill:string;
}
export interface Board {id:string;name:string;widgets:Widget[];filters:Filter[]}
export interface Boards {active:string;items:Board[]}
export const noBoards:Boards={active:"",items:[]};
