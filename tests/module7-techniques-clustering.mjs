import assert from "node:assert/strict";
import { clusterObservations } from "../src/lib/data/module7-techniques-clustering.ts";

const rows=[[0,0],[0,1],[1,0],[10,10],[10,11],[11,10]];
const result=clusterObservations(rows,2,42,false);
assert.deepEqual(result,clusterObservations(rows,2,42,false));
assert.deepEqual(result.groups.map(g=>g.size),[3,3]);
assert.ok(Math.abs(result.inertia-8/3)<1e-10);
assert.ok(result.silhouette>.9 && result.silhouette<=1);
assert.ok(result.converged);
const scaled=clusterObservations(rows.map(([x,y])=>[x,y*100]),2,42,true);
assert.deepEqual(scaled.groups.map(g=>g.size),[3,3]);
assert.ok(Math.abs(scaled.silhouette-result.silhouette)<1e-10);
assert.throws(()=>clusterObservations([[0,1],[0,1],[0,1]],2,42,true),/fewer distinct/);
assert.throws(()=>clusterObservations([[0,1],[1,Infinity]],2,42,true),/finite/);
console.log("Seeded k-means, size, inertia, silhouette, scaling and invalid vectors passed");
