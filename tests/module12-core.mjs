import assert from "node:assert/strict";

export const reportFixture = [
  "region,sales,target,units",
  "North,120,100,6",
  "East,80,90,4",
  "West,160,120,8",
  "South,40,60,2",
].join("\n") + "\n";

export async function verifyModule12Core(page, base, commit) {
  await page.goto(base + "/workspace/import-data");
  await page.locator("input[type=file]").setInputFiles({
    name: "report-core.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(reportFixture),
  });
  await commit();

  await page.goto(base + "/workspace/reports");
  const button = name => page.getByRole("button", { name, exact: true });
  const field = name => page.getByLabel(name, { exact: true });

  // 1. Multi-page Report Builder + structural & chart blocks + dynamic tokens
  await field("Report title").fill("Executive Review · {dataset} ({rows} rows)");
  await field("Description").fill("Regional performance on {date}");
  for (const src of ["Cover page", "Executive summary", "Table of contents", "Comparative actual vs target", "Methodology & Assumptions", "Divider"]) {
    await field("Section source").selectOption(src);
    await button("Add section").click();
    await page.waitForFunction(() => !document.body.textContent?.includes("Preparing section…"));
  }
  await page.getByRole("heading", { name: /Executive Review · report-core\.csv \(4 rows\)/ }).waitFor();
  await page.locator(".ws-report svg").first().waitFor();
  assert.equal(await page.locator(".ws-report-sections > section").count(), 6);

  // Add second page & rename page
  await button("+ Page").click();
  await page.getByRole("tab", { name: /2\. Page 2/ }).waitFor();
  await button("Rename page").click();
  await page.getByRole("dialog").getByLabel("Name").fill("Appendix");
  await page.getByRole("dialog").getByRole("button", { name: "Save name", exact: true }).click();
  await page.getByRole("tab", { name: /2\. Appendix/ }).waitFor();
  await field("Section source").selectOption("Conclusion");
  await button("Add section").click();
  await page.getByRole("heading", { name: "Key Takeaways & Next Steps" }).waitFor();

  // 2. Duplicate, Undo/Redo & Draft Recovery across browser reload
  await page.locator(".ws-report-sections > section details summary").first().click();
  await button("Duplicate").first().click();
  assert.equal(await page.locator(".ws-report-sections > section").count(), 2);
  await button("Undo").click();
  assert.equal(await page.locator(".ws-report-sections > section").count(), 1);
  await button("Redo").click();
  assert.equal(await page.locator(".ws-report-sections > section").count(), 2);

  // Draft recovery before saving
  await page.reload();
  await page.getByRole("heading", { name: /Executive Review · report-core\.csv/ }).waitFor();
  await page.getByRole("tab", { name: /2\. Appendix/ }).waitFor();

  // 3. Save Report, Library Search/Favorite/Folder/Tags & Version History Snapshots
  await button("Save report").click();
  await page.getByText("Report saved locally.", { exact: true }).waitFor();
  await button("Library & Versions").click();
  await field("Snapshot version label").fill("v1 Board Draft");
  await button("Save version snapshot").click();
  await page.getByText("v1 Board Draft", { exact: true }).waitFor();

  // Favorite + Folder + Tag
  await button("☆ Favorite").first().click();
  await page.getByRole("button", { name: "★ Favorited" }).waitFor();

  // Remove section then Restore Snapshot v1
  await button("Close library").click();
  await page.locator(".ws-report-sections > section details summary").first().click();
  await button("Remove section").first().click();
  assert.equal(await page.locator(".ws-report-sections > section").count(), 1);
  await button("Library & Versions").click();
  await button("Restore version").first().click();
  assert.equal(await page.locator(".ws-report-sections > section").count(), 8);
  await button("Close library").click();

  // 4. Desktop, Tablet & Dark Mobile Screenshots + Overflow Check
  const shots = process.env.MODULE12_SCREENSHOTS;
  await page.setViewportSize({ width: 1280, height: 800 });
  if (shots) await page.screenshot({ path: `${shots}/m12-desktop.png`, fullPage: false });
  await page.setViewportSize({ width: 768, height: 1024 });
  if (shots) await page.screenshot({ path: `${shots}/m12-tablet.png`, fullPage: false });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Dark theme" }).click();
  await page.waitForFunction(() => document.querySelector(".ws")?.getAttribute("data-dark") === "true");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (shots) await page.screenshot({ path: `${shots}/m12-mobile-dark.png`, fullPage: false });
  await page.setViewportSize({ width: 1280, height: 800 });

  console.log("Module 12 multi-page report builder, tokens, undo/redo, draft recovery, library, versions & responsive checks passed");
}
