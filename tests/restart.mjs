import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve, dirname } from "node:path";

export async function verifyRestart(chromium, base) {
  const root = resolve(".next");
  const profile = await mkdtemp(resolve(root, "project-test-"));
  const launch = () => chromium.launchPersistentContext(profile, { channel: process.env.BROWSER_CHANNEL || "msedge", headless:true });
  let context;
  try {
    context = await launch();
    let page = await context.newPage();
    await page.goto(base);
    await page.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("cleanlytics-originals",{create:true});
      const writer = await (await dir.getFileHandle("legacy",{create:true})).createWritable();
      await writer.write("city\nParis\n"); await writer.close();
      await new Promise((resolve,reject) => {
        const request = indexedDB.open("cleanlytics-data",1);
        request.onupgradeneeded = () => {
          const db = request.result;
          db.createObjectStore("originals");
          db.createObjectStore("preferences").put("legacy","active");
          db.createObjectStore("datasets",{keyPath:"id"}).add({id:"legacy",name:"legacy.csv",format:"csv",backend:"opfs",rowCount:1,columns:[{name:"city",type:"VARCHAR"}]});
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => { request.result.close(); resolve(); };
      });
    });
    await page.goto(base+"/workspace/projects");
    await page.getByRole("button",{name:"Duplicate",exact:true}).click();
    await page.getByRole("heading",{name:"My workspace (copy)"}).waitFor();
    await context.close();
    context = await launch();
    page = await context.newPage();
    await page.goto(base+"/workspace/data-preview");
    await page.getByRole("cell",{name:"Paris",exact:true}).waitFor();
    await page.goto(base+"/workspace/projects");
    await page.getByRole("heading",{name:"My workspace (copy)"}).waitFor();
    for (let i=0;i<2;i++) {
      await page.getByRole("button",{name:"Delete project"}).click();
      await page.getByRole("dialog").getByRole("button", { name: "Delete project", exact: true }).click();
      if (!i) await page.getByRole("heading",{name:"My workspace",exact:true}).waitFor();
    }
    await page.getByText("This project is empty.",{exact:false}).waitFor();
    assert.deepEqual(await page.evaluate(async ()=>{
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("cleanlytics-originals");
      const keys=[]; for await(const key of dir.keys()) keys.push(key);return keys;
    }),[]);
    console.log("Legacy migration, browser restart, shared OPFS retention and final deletion passed");
  } finally {
    await context?.close();
    if (dirname(resolve(profile)) === root) await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200});
  }
}
