export type ClusterResult = {
  groups: {centroid:number[]; size:number; inertia:number}[];
  inertia: number;
  silhouette: number|null;
  iterations: number;
  converged: boolean;
};
const squared=(a:number[],b:number[])=>a.reduce((sum,x,i)=>sum+(x-b[i])**2,0);
const closest=(point:number[],centers:number[][])=>{
  let index=0;
  let distance=squared(point,centers[0]);
  for (let i=1;i<centers.length;i++){
    const candidate=squared(point,centers[i]);
    if(candidate<distance){distance=candidate;index=i;}
  }
  return {index,distance};
};

/** Seeded k-means++ with standardized features and a bounded silhouette estimate. */
export function clusterObservations(raw:number[][],count:number,seed:number,scale:boolean):ClusterResult {
  const p=raw[0]?.length??0;
  if(!Number.isInteger(count)||count<2||count>12||raw.length<count||raw.length>2000||p<2||p>8||
    !Number.isSafeInteger(seed)||raw.some(row=>row.length!==p||row.some(n=>!Number.isFinite(n)))) {
    throw new Error("K-means needs 2–12 clusters, 2–8 finite features and at most 2,000 complete observations.");
  }
  if(new Set(raw.map(row=>row.join(","))).size<count)throw new Error("There are fewer distinct feature vectors than clusters.");
  const centersOfScale=Array.from({length:p},(_,i)=>raw.reduce((sum,r)=>sum+r[i]/raw.length,0));
  const deviations=centersOfScale.map((m,i)=>Math.sqrt(raw.reduce((sum,r)=>sum+(r[i]-m)**2/raw.length,0)));
  if(deviations.some(v=>!Number.isFinite(v)))throw new Error("Feature magnitudes are too large for stable distances.");
  if(deviations.every(v=>v===0))throw new Error("All selected features are constant.");
  const points=scale?raw.map(row=>row.map((x,i)=>deviations[i]?(x-centersOfScale[i])/deviations[i]:0)):raw;
  let rng=(seed>>>0);
  function random(){rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng/4294967296;}
  let centers=[points[Math.floor(random()*points.length)]];
  while(centers.length<count){
    const weights=points.map(x=>closest(x,centers).distance);
    const total=weights.reduce((sum,w)=>sum+w,0);
    if(!Number.isFinite(total)||total<=0)throw new Error("The selected features cannot produce distinct finite centroids.");
    let remaining=random()*total;
    const selected=weights.findIndex(w=>(remaining-=w)<0);
    centers.push(points[selected<0?weights.findLastIndex(w=>w>0):selected]);
  }
  let iterations=0;
  let converged=false;
  for(let iteration=0;iteration<100;iteration++){
    iterations++;
    const assignments=points.map(point=>closest(point,centers));
    const sums=Array.from({length:count},()=>Array(p).fill(0) as number[]);
    const sizes=Array(count).fill(0) as number[];
    for(const [i,point] of points.entries()){
      const {index}=assignments[i]; sizes[index]++;
      for(let j=0;j<p;j++)sums[index][j]+=point[j];
    }
    const farthest=assignments.map(({distance},i)=>({distance,i})).sort((a,b)=>b.distance-a.distance);
    const next=sums.map((row,i)=>sizes[i]?row.map(x=>x/sizes[i]):points[farthest.shift()!.i]);
    converged=next.every((value,i)=>squared(value,centers[i])<1e-12);
    centers=next;
    if(converged)break;
  }
  const assignments=points.map(point=>closest(point,centers));
  const members=Array.from({length:count},()=>[] as number[]);
  for(const [i,a] of assignments.entries())members[a.index].push(i);
  const groups=centers.map((center,i)=>({
    centroid:scale?center.map((value,j)=>value*deviations[j]+centersOfScale[j]):center,
    size:members[i].length,
    inertia:members[i].reduce((sum,index)=>sum+assignments[index].distance,0),
  }));
  // Evenly spaced probes from the seeded sample retain the full sample as the reference population.
  const probes=Math.min(150,points.length);
  const silhouette=members.some(group=>group.length===0)||count>=points.length ? null :
    Array.from({length:probes},(_,probe)=>{
      const i=Math.floor(probe*points.length/probes), own=assignments[i].index;
      if(members[own].length===1)return 0;
      const averageDistance=(group:number[])=>group.reduce((sum,j)=>sum+Math.sqrt(squared(points[i],points[j])),0)/(group.length-(group===members[own]?1:0));
      const a=averageDistance(members[own]), b=Math.min(...members.filter((_,j)=>j!==own).map(averageDistance));
      return Math.max(a,b)>0?(b-a)/Math.max(a,b):0;
    }).reduce((sum,value)=>sum+value,0)/probes;
  const inertia=groups.reduce((sum,g)=>sum+g.inertia,0);
  if(!Number.isFinite(inertia)||groups.some(g=>g.centroid.some(v=>!Number.isFinite(v))))throw new Error("Cluster distances exceed finite precision.");
  return {groups,inertia,silhouette,iterations,converged};
}
