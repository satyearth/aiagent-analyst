import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Use real client transitions. Full page reloads would miss scroll restoration
// and controls that move only while the next stage is computing.
export async function verifyWorkspaceLayout(page, base) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(base + "/workspace", { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForURL("**/upload");
  const input = page.getByLabel("Choose Excel workbook");
  await input.setInputFiles({ name: "invalid.xlsx", mimeType: "", buffer: Buffer.alloc(0) });
  await page.getByRole("alert").filter({hasText: /empty/}).waitFor();
  await input.setInputFiles({
    name: "Quarterly Finance ".repeat(9) + ".xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: await readFile("tests/fixtures/04_Finance_Budget_Actual.xlsx"),
  });
  await page.waitForURL("**/preview");
  await page.locator(".ss-cell").first().waitFor();
  await page.evaluate(() => document.fonts.ready);

  for (const width of [1920, 1440, 1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : width === 390 ? 844 : 900 });
    const geometry = () => page.evaluate(() => {
      const strip = document.querySelector(".app-stage-strip");
      const box = (selector) => {
        const {x, y, width, height} = document.querySelector(selector).getBoundingClientRect();
        return [x,y,width,height];
      };
      return {
        header: [".brand", ".app-top-nav a", ".app-theme-btn", ".app-top-nav a:last-child"].map(box),
        stages: [strip.getBoundingClientRect().top, strip.offsetHeight, ...[...document.querySelectorAll(".app-stage-link")].map(el => el.getBoundingClientRect().x)],
        grid: document.querySelector(".ss-table")?.getBoundingClientRect().top,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        top: window.scrollY,
      };
    });
    const initial = await geometry();
    assert.equal(initial.overflow, false);
    const go = async (route, ready) => {
      await page.locator('.app-stage a[href="/' + route + '"]').click();
      await page.waitForURL("**/" + route);
      await page.locator(ready).first().waitFor();
      const next = await geometry();
      assert.deepEqual(next.header, initial.header, route + " header at " + width);
      assert.deepEqual(next.stages, initial.stages, route + " steps at " + width);
      assert.equal(next.overflow, false, route + " overflow at " + width);
      assert.equal(next.top, 0, route + " scroll at " + width);
      if (next.grid !== undefined) assert.equal(next.grid, initial.grid, route + " grid at " + width);
    };
    await page.locator(".app-theme-btn").click();
    await go("clean", ".sc-panel-body");
    await go("dashboard", ".bn-metrics");
    await go("report", ".rp-kpi-card");
    await go("preview", ".ss-cell");
  }
  await page.locator('.app-top-nav a[href="/files"]').click();
  await page.locator(".files-tools select").selectOption("name");
  await page.getByLabel("Search workbooks").fill("no such sheet");
  await page.getByRole("button", {name: "Clear search"}).click();
  const menu = page.locator(".ws-action-menu summary").first();
  await menu.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.locator(":focus").innerText(), "Clean");
  await page.keyboard.press("Escape");
  assert.ok(await menu.evaluate(el => document.activeElement === el));
  await menu.click();
  await page.getByRole("button", {name: "Rename"}).click();
  await page.getByRole("textbox", {name: "Name in My Files"}).fill("Quarterly review");
  await page.getByRole("button", {name: "Save name"}).click();
  await page.getByRole("heading", {name: "Quarterly review"}).waitFor();
  await menu.click();
  await page.getByRole("button", {name: "Delete", exact:true}).click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.reload();
  await page.getByRole("heading", {name: "Quarterly review"}).waitFor();
}
