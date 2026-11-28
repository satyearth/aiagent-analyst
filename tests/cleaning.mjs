import assert from "node:assert/strict";

export async function verifyCleaning(page,base) {
  await page.goto(base+"/workspace/import-data");
  const rows = [
    [" Ada ","11",1],[" Ada ","11",1],["Bea","12",2],["Carl","bad",3],
    [null,"13",3],["Eli","14",4],["Fay","15",100],
  ].map(([name,code,amount])=>({name,code,amount}));
  await page.locator('input[type=file]').setInputFiles({name:"quality.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(rows))});
  const button = name => page.getByRole("button",{name,exact:true});
  await button("Import dataset").click();
  await page.waitForURL("**/data-preview");
  await page.goto(base+"/workspace/cleaning-studio");
  await page.getByText(/Quality score \d+%/).waitFor();
  const profileRow = name => page.locator("tbody tr").filter({has:page.getByRole("rowheader",{name,exact:true})});
  assert.deepEqual(await profileRow("name").locator("td").allTextContents(), ["VARCHAR","5","1","2","0","0"]);
  assert.match(await profileRow("code").innerText(),/1 \(DOUBLE expected\)/);
  assert.equal(await profileRow("amount").locator("td").last().textContent(),"1");

  async function apply(expected) {
    await page.getByText(new RegExp("^"+expected+" affected rows")).waitFor();
    const previous = await page.getByLabel("Current dataset").inputValue();
    await button("Apply cleaned version").click();
    await page.waitForFunction(old => document.querySelector('[aria-label="Current dataset"]').value !== old,previous);
    await page.getByText(/Quality score \d+%/).waitFor();
  }
  async function choose(op,column,value,replacement) {
    await page.getByLabel("Operation",{exact:true}).selectOption(op);
    if(column) await page.getByLabel("Column",{exact:true}).selectOption(column);
    if(value !== undefined) await page.getByLabel(op==="Rename column"?"New name":"Value",{exact:true}).fill(value);
    if(replacement) await page.getByLabel("Replacement",{exact:true}).fill(replacement);
    await button("Preview changes").click();
  }
  await button("Review Trim whitespace · name").click();
  await apply(2);
  await button("Undo").click();
  await button("Redo").click();
  await page.reload();
  await page.getByText("1. Trim whitespace · name · 2 affected rows").waitFor();
  await choose("Remove duplicates");
  await apply(1);
  await choose("Convert type","code");
  await page.getByRole("alert").filter({hasText:"1 values cannot convert"}).waitFor();
  await choose("Replace value","code","bad","20");
  await apply(1);
  await choose("Convert type","code");
  await apply(6);
  await choose("Fill missing values","name","Unknown");
  await apply(1);
  await choose("Uppercase","name");
  await apply(6);
  await choose("Rename column","name","Person");
  await apply(6);
  await choose("Remove column","amount");
  await apply(6);
  await page.goto(base+"/workspace/data-preview");
  await page.getByRole("cell",{name:"UNKNOWN",exact:true}).waitFor();
  assert.equal(await page.locator("th").count(),2);
  await page.getByLabel("Current dataset").selectOption({label:"quality.json"});
  await page.waitForFunction(()=>document.querySelectorAll("tbody tr").length===7);
  assert.equal(await page.locator("tbody td").first().textContent()," Ada ");
  await page.goto(base+"/workspace/cleaning-studio");
  await choose("Drop missing rows","name");
  await apply(1);
  console.log("Profiles, suggestions, reviewed transforms, cast validation, snapshots, history, undo/redo and originals passed");
}
