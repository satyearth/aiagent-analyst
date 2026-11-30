import { clusterObservations } from "./module7-techniques-clustering";

self.onmessage=(message:MessageEvent<Parameters<typeof clusterObservations>>)=>{
  try {
    self.postMessage({result:clusterObservations(...message.data)});
  } catch(error){
    self.postMessage({error:error instanceof Error?error.message:String(error)});
  }
};
