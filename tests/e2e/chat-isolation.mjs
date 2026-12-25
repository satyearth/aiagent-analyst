import { mkdir, readFile } from "node:fs/promises";
import assert from "node:assert/strict";

export async function verifyChatIsolation(page, base) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const file = (value) => ({
    name: "same.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("amount,group\n" + value + ",A\n"),
  });
  async function attach(files) {
    const pending = page.waitForEvent("filechooser");
    await button("Attach").click();
    await (await pending).setFiles(files);
  }
  const question = page.getByLabel("Question", { exact: true });
  const ask = async (text) => {
    await question.fill(text);
    await question.press("Enter");
  };
  await page.goto(base);
  await page.getByLabel("Dataset", { exact: true }).locator("option").first().waitFor({ state: "attached" });
  await page.waitForFunction(() => !document.querySelector("[aria-label=Dataset]").disabled);
  await attach([file(17), file(42)]);
  const review = page.getByRole("dialog");
  await review.getByRole("checkbox").nth(1).waitFor();
  await review.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await page.getByLabel("Dataset", { exact: true }).locator("option").count(), 1);
  await attach(file(17));
  await button("Show schema").waitFor();
  await ask("total amount");
  await page.getByRole("cell", { name: "17", exact: true }).waitFor();
  const other = await page.context().newPage();
  await other.goto(base);
  await other.getByRole("navigation").getByText("total amount").click();
  await other.getByRole("article").waitFor();
  await ask("show schema");
  await page.getByRole("article").nth(1).waitFor();
  await other.getByLabel("Question", { exact: true }).fill("check quality");
  await other.getByRole("button", { name: "Send question" }).click();
  await other.getByText(/conversation changed elsewhere/).waitFor();
  await other.close();
  await page.getByRole("button", { name: /New chat/ }).click();
  await attach(file(42));
  await button("Show schema").waitFor();
  await ask("total amount");
  await page.getByRole("cell", { name: "42", exact: true }).waitFor();
  assert.equal(await page.getByRole("cell", { name: "17", exact: true }).count(), 0);
  await page.reload();
  await page.getByRole("navigation").getByText("total amount").nth(1).click();
  await page.getByRole("cell", { name: "17", exact: true }).waitFor();
  assert.equal(await page.getByRole("cell", { name: "42", exact: true }).count(), 0);
  for (const width of [320, 390, 768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(overflow, false, "Root overflow at width " + width);
  }

  async function download(format) {
    const pending = page.waitForEvent("download");
    await page.getByLabel("Download dataset").selectOption(format);
    const result = await pending;
    return readFile(await result.path());
  }
  assert.deepEqual(await download("original"), file(17).buffer);
  const parquet = await download("parquet");
  await page.getByRole("button", { name: /New chat/ }).click();
  await attach({ name: "roundtrip.parquet", mimeType: "application/octet-stream", buffer: parquet });
  await button("Show schema").waitFor();
  await ask("total amount");
  await page.getByRole("cell", { name: "17", exact: true }).waitFor();
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.getByRole("button", { name: /^preview$/i }).click();
  await page.locator(".ss-table tbody td").first().waitFor();
  if (process.env.ANALYST_PREVIEW) {
    await mkdir(process.env.ANALYST_PREVIEW, { recursive: true });
    await page.screenshot({ path: process.env.ANALYST_PREVIEW + "/preview.png" });
  }
}
