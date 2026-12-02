import assert from "node:assert/strict";

export const aiFixture = [
  "region,date,sales,units",
  "North,2024-01-05,100,5",
  "North,2024-02-05,120,6",
  "East,2024-03-05,80,4",
  "East,2024-04-05,160,8",
  "West,2024-05-05,40,2",
  "South,2024-06-05,180,9",
].join("\n") + "\n";

export async function verifyModule11Core(page, base, commit) {
  await page.addInitScript(() => Object.defineProperty(navigator, "gpu", { value: undefined }));
  await page.goto(base + "/workspace/import-data");
  await page.locator("input[type=file]").setInputFiles({
    name: "assistant-core.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(aiFixture),
  });
  await commit();

  await page.goto(base + "/workspace/smart-assistant");
  const field = name => page.getByLabel(name, { exact: true });
  const button = name => page.getByRole("button", { name, exact: true });

  async function ask(q) {
    await field("Dataset question").fill(q);
    await button("Ask").click();
  }

  // 1. Grounded SQL answer, Module 9 SVG chart, copy, regenerate & delete message
  await ask("Summary of sales");
  await page.getByText(/rows = 6/).waitFor();
  await ask("Top 2 region by sales");
  await page.getByText("2 result rows.", { exact: true }).waitFor();
  await page.locator(".ws-answer svg").first().waitFor();

  // Context-aware follow-up & SQL explanation
  await ask("now as line chart");
  await page.getByText(/Recommended chart · line by region/).waitFor();
  await ask("explain that SQL");
  await page.getByText(/SQL logic: SELECT/i).waitFor();

  // Copy & Regenerate controls
  await button("Copy response").first().click();
  await page.getByText(/Copied|Clipboard/).waitFor();
  const countBeforeRegen = await page.locator(".ws-answer").count();
  await button("Regenerate").first().click();
  await page.waitForFunction(n => document.querySelectorAll(".ws-answer").length === n + 1, countBeforeRegen);

  // Delete 1 message cleanly
  await button("Delete message").first().click();
  await page.waitForFunction(n => document.querySelectorAll(".ws-answer").length === n, countBeforeRegen);

  // 2. Multi-thread Conversation History: new chat, rename, search, switch, delete
  await button("New chat").click();
  await page.getByText("Conversations (2)").waitFor();
  await page.getByRole("button", { name: /^Rename / }).first().click();
  await page.getByRole("dialog").getByLabel("Name").fill("Q1 Follow-ups");
  await page.getByRole("dialog").getByRole("button", { name: "Save name", exact: true }).click();
  await page.getByText("Q1 Follow-ups").waitFor();
  await ask("How many rows");
  await page.getByText("rows = 6", { exact: true }).waitFor();

  await field("Search conversations").fill("Q1 Follow-ups");
  await page.getByRole("button", { name: "Q1 Follow-ups", exact: true }).waitFor();
  await field("Search conversations").fill("");

  // Switch back to first thread and reload browser persistence
  await button("assistant-core chat").click();
  await page.getByText("2 result rows.", { exact: true }).waitFor();
  await page.waitForTimeout(250);
  await page.reload();
  await page.getByText("2 result rows.", { exact: true }).waitFor();

  // 3. Detailed mode + Bilingual English & Hindi support
  await page.getByText("Assistant preferences & context controls").click();
  await field("Assistant language").selectOption("bilingual");
  await field("Assistant detail level").selectOption("detailed");
  await ask("औसत sales बताओ");
  await page.locator(".ws-answer").getByText(/metric = 113\.33/).first().waitFor();
  await page.getByText("Calculated Facts", { exact: true }).first().waitFor();
  await page.getByText("Interpretation", { exact: true }).first().waitFor();

  // 4. Desktop + Mobile Dark visual responsiveness
  const shots = process.env.MODULE11_SCREENSHOTS;
  await page.setViewportSize({ width: 1280, height: 800 });
  if (shots) await page.screenshot({ path: `${shots}/m11-desktop.png`, fullPage: false });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Dark theme" }).click();
  await page.waitForFunction(() => document.querySelector(".ws")?.getAttribute("data-dark") === "true");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (shots) await page.screenshot({ path: `${shots}/m11-mobile-dark.png`, fullPage: false });
  await page.setViewportSize({ width: 1280, height: 800 });

  console.log("Module 11 core chat, multi-thread history, follow-ups, bilingual Hindi, preferences & persistence passed");
}
