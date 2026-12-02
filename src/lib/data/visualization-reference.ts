import type { Visualization,VizFilter,VizLibrary } from "./visualization-config";

export type Versions=Map<string,{before:string;after:string}>;
const newId=(id:string,ids:Map<string,string>)=>ids.get(id)??id;
const newVersion=(id:string,value:string,versions:Versions)=>{
  const version=versions.get(id);
  return version?.before===value?version.after:value;
};
export function remapDependencies(entries:{id:string;version?:string}[]|undefined,ids:Map<string,string>,versions:Versions){
  return entries?.map(dep=>({id:newId(dep.id,ids),version:dep.version===undefined?undefined:newVersion(dep.id,dep.version,versions)}));
}
export function remapVizFilters(filters:VizFilter[],ids:Map<string,string>){
  return filters.map(f=>({...f,datasetId:f.datasetId&&newId(f.datasetId,ids)}));
}
export function remapVisualization(config:Visualization,ids:Map<string,string>,versions:Versions):Visualization{
  const {source}=config;
  return {...config,source:{...source,datasetId:newId(source.datasetId,ids),version:newVersion(source.datasetId,source.version,versions)},
    bindings:Object.fromEntries(Object.entries(config.bindings).map(([zone,items])=>[zone,items.map(b=>({...b,datasetId:b.datasetId&&newId(b.datasetId,ids)}))])),
    filters:remapVizFilters(config.filters,ids),
    dependencies:config.dependencies?.map(dep=>({id:newId(dep.id,ids),version:newVersion(dep.id,dep.version,versions)}))};
}
export function remapVizLibrary(library:VizLibrary,ids:Map<string,string>,versions:Versions):VizLibrary{
  return {...library,filters:remapVizFilters(library.filters,ids),draft:library.draft&&remapVisualization(library.draft,ids,versions),
    items:library.items.map(item=>({...item,config:remapVisualization(item.config,ids,versions),
      history:item.history.map(v=>({...v,config:remapVisualization(v.config,ids,versions)}))}))};
}
