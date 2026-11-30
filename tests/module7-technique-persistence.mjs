import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const configurationName = "Top West groups";
const fixture = "item,amount,region\nA,5,West\nA,7,West\nB,8,West\nC,30,East\n";

export async function verifyTechniquePersistence(chromium, base, launchOptions) {
  const root = resolve(".next");
  const profile = await mkdtemp(resolve(root, "technique-test-"));
  const origin = new URL(base).origin;
  const external = [];
  let context;

  async function launch() {
    context = await chromium.launchPersistentContext(profile, { ...launchOptions, serviceWorkers: "block" });
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      external.push(url.origin);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    return page;
  }

  const button = (page, name) => page.getByRole("button", { name, exact: true });
  const field = (page, name) => page.getByLabel(name, { exact: true });
  async function openTechniques(page) {
    await button(page, "Explore").click();
    await button(page, "Advanced techniques").click();
    return page.getByRole("region", { name: "Advanced analytical techniques", exact: true });
  }

  async function restoreAndRun(page) {
    const pane = await openTechniques(page);
    await field(pane, "Saved technique configurations").selectOption({ label: configurationName });
    assert.equal(await field(pane, "Technique").inputValue(), "Ranking");
    assert.equal(await field(pane, "Group").inputValue(), "item");
    assert.equal(await field(pane, "Measure").inputValue(), "amount");
    assert.equal(await field(pane, "Technique row limit").inputValue(), "1");
    await button(page, "region equals West ×").waitFor();
    const results = pane.getByRole("region", { name: "Technique results", exact: true });
    assert.equal(await results.count(), 0);
    await button(pane, "Run technique").click();
    await results.waitFor();
    assert.equal(await results.locator("tbody tr").count(), 1);
    const cells = await results.locator("tbody td").allTextContents();
    assert.equal(cells[0], "A");
    assert.deepEqual(cells.slice(1).map(Number), [12, 1, 60, 60]);
  }

  try {
    let page = await launch();
    await page.goto(base + "/workspace/import-data");
    await page.locator("input[type=file]").setInputFiles({ name: "technique-settings.csv", mimeType: "text/csv", buffer: Buffer.from(fixture) });
    await button(page, "Import dataset").click();
    await page.waitForURL("**/data-preview");
    await page.locator("tbody td").first().waitFor();
    const original = await field(page, "Current dataset").inputValue();

    await page.goto(base + "/workspace/analytics");
    const pane = await openTechniques(page);
    await field(page, "Filter field").selectOption("region");
    await field(page, "Equals").fill("West");
    await button(page, "Apply filter").click();
    await field(pane, "Technique").selectOption("Ranking");
    await field(pane, "Group").selectOption("item");
    await field(pane, "Measure").selectOption("amount");
    await field(pane, "Technique row limit").fill("1");
    await field(pane, "Technique configuration name").fill(configurationName);
    await button(pane, "Save technique configuration").click();
    await pane.getByText("Technique configuration saved.", { exact: true }).waitFor();

    await page.reload();
    await restoreAndRun(page);

    await context.close();
    context = undefined;
    page = await launch();
    await page.goto(base + "/workspace/analytics");
    await restoreAndRun(page);

    await page.goto(base + "/workspace/cleaning-studio");
    await field(page, "Operation").selectOption("Uppercase");
    await field(page, "Column").selectOption("region");
    await button(page, "Preview changes").click();
    await page.getByText(/^4 affected rows/).waitFor();
    await button(page, "Apply cleaned version").click();
    await page.waitForFunction(id => document.querySelector('[aria-label="Current dataset"]')?.value !== id, original);
    await page.goto(base + "/workspace/analytics");
    const version = await openTechniques(page);
    assert.notEqual(await field(page, "Analytics version").inputValue(), original);
    assert.equal(await field(version, "Saved technique configurations").getByRole("option", { name: configurationName, exact: true }).count(), 0);
    await field(page, "Analytics version").selectOption(original);
    await restoreAndRun(page);

    assert.deepEqual(external, []);
    console.log("Technique settings, filters and computed results recovered after reload and browser restart, with dataset version isolation");
  } finally {
    await context?.close();
    if (dirname(resolve(profile)) === root) await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
  }
}
