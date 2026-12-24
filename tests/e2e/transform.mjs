import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function verifyTransforms(page, base) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const dataset = page.getByLabel("Dataset", { exact: true });
  const source = Buffer.from("amount,day\n10,2025-01-15\n20,2025-02-20\n30,2025-03-25\n");
  const response = await page.goto(base);
  assert.equal(response.headers()["x-frame-options"], "DENY");
  assert.equal(response.headers()["x-content-type-options"], "nosniff");
  await page.waitForFunction(() => document.querySelector("[aria-label=Dataset]:enabled"));
  const attach = async (name, buffer) => {
    await page
      .locator("input[type=file]")
      .setInputFiles({ name, mimeType: "application/octet-stream", buffer });
    await button("Show schema").waitFor({ timeout: 60000 });
  };
  await attach("measures.csv", source);
  const id = await dataset.inputValue();
  const download = async (format) => {
    const pending = page.waitForEvent("download");
    await page.getByLabel("Download dataset").selectOption(format);
    return readFile(await (await pending).path());
  };
  assert.deepEqual(await download("original"), source);
  const parquet = await download("parquet");
  assert.equal(parquet.subarray(0, 4).toString(), "PAR1");
  const cases = [
    ["Rank", [1, 2, 3]],
    ["Normalize", [0, 0.5, 1]],
    ["Standardize", [-1, 0, 1]],
    ["Cumulative sum", [10, 30, 60]],
    ["Percentage change", [null, 100, 50]],
    ["Month start", ["2025-01-01", "2025-02-01", "2025-03-01"]],
    ["Sort", [30, 20, 10]],
    ["Filter", [20, 30]],
  ];
  for (const [action, expected] of cases) {
    await dataset.selectOption(id);
    await button("Data tools").click();
    await button("Transform").click();
    await dialog.getByLabel("Operation").selectOption(action);
    if (action === "Sort") await dialog.getByLabel("Direction").selectOption("Descending");
    if (action === "Filter") await dialog.getByLabel(/Condition/).fill("amount >= 20");
    if (action === "Month start") await dialog.getByRole("combobox", { name: "Column", exact: true }).selectOption("day");
    const count = await page.getByRole("article").count();
    page.once("dialog", (prompt) => prompt.accept());
    await button("Preview changes").click();
    const result = page.getByRole("article").nth(count);
    const failure = page.locator("main [role=alert]");
    await result.or(failure).first().waitFor();
    if (await failure.count()) throw Error(action + " " + (await failure.innerText()));
    const cells = await result
      .locator(["Sort", "Filter"].includes(action) ? "tbody td:first-child" : "tbody td:last-child")
      .allTextContents();
    const values = cells.map((cell) =>
      action === "Month start" ? cell.slice(0, 10) : cell === "NULL" ? null : Number(cell),
    );
    assert.deepEqual(values, expected, action);
    console.log("PASS", action);
  }
  await page.getByRole("button", { name: /New chat/ }).click();
  await attach("roundtrip.parquet", parquet);
  await page.getByLabel("Question", { exact: true }).fill("total amount");
  await button("Send question").click();
  await page.getByRole("article").getByText("60", { exact: true }).waitFor();
}
