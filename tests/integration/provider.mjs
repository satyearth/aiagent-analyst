import assert from "node:assert/strict";

export async function verifyProvider(page, base) {
  const key = crypto.randomUUID(),
    password = crypto.randomUUID();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const settings = page.locator("#providers");
  let calls = 0;
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("https://api.openai.com/v1/**", async (route) => {
    const request = route.request();
    assert.equal(request.headers().authorization === "Bearer " + key, true);
    calls++;
    if (request.url().endsWith("/models")) return route.fulfill({ json: { data: [{ id: "synthetic" }] } });
    assert.equal(request.postDataJSON().model, "synthetic");
    assert.equal(request.postData().includes("hidden@example.org"), false);
    if (request.postData().includes("Delayed question")) await held;
    await route.fulfill({
      contentType: "text/event-stream",
      body:
        "data: " +
        JSON.stringify({ choices: [{ delta: { content: JSON.stringify({ tool: "schema", sql: "" }) } }] }) +
        "\n\ndata: [DONE]\n\n",
    });
  });
  await page.goto(base + "/settings");
  await settings.getByLabel("Credential storage").selectOption("browser");
  await settings.getByLabel("API key").fill(key);
  await settings.getByLabel("Vault passphrase").fill(password);
  await button("Refresh models").click();
  await settings.getByText("1 models available").waitFor();
  await settings.getByLabel("Model ID").fill("synthetic");
  await button("Save and use").click();
  await settings.getByText("Active · OpenAI").waitFor();
  assert.equal(await settings.getByLabel("API key").inputValue(), "");
  assert.ok(
    await page.evaluate(async (sentinel) => {
      const request = indexedDB.open("analyst-vault");
      const record = await new Promise((resolve) => {
        request.onsuccess = () => {
          const get = request.result.transaction("providers").objectStore("providers").get("OpenAI");
          get.onsuccess = () => resolve(get.result);
        };
      });
      return (
        record.secret.bytes instanceof ArrayBuffer &&
        !JSON.stringify([localStorage, sessionStorage, record]).includes(sentinel)
      );
    }, key),
  );
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector("[aria-label=Dataset]:enabled"));
  await page.locator("input[type=file]").setInputFiles({
    name: "sample.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("region,email\nNorth,hidden@example.org\nSouth,other@example.org\n"),
  });
  await button("Show schema").waitFor({ timeout: 60000 });
  await page.getByLabel("Question", { exact: true }).fill("Describe my data");
  const approve = () =>
    page.once("dialog", async (dialog) => {
      assert.ok(dialog.message().includes("api.openai.com") && !dialog.message().includes("email"));
      await dialog.accept();
    });
  approve();
  await button("Send question").click();
  await page.getByLabel(/Unlock OpenAI/).fill(crypto.randomUUID());
  await button("Unlock").click();
  await page.getByText(/Could not unlock/).waitFor();
  assert.equal(calls, 1);
  approve();
  await button("Send question").click();
  await page.getByLabel(/Unlock OpenAI/).fill(password);
  await button("Unlock").click();
  await page.getByText(/2 rows · 2 columns/).waitFor();
  assert.equal(calls, 2);
  await page.getByLabel("Question", { exact: true }).fill("Delayed question");
  approve();
  const sent = page.waitForRequest((request) => request.url().endsWith("/chat/completions"));
  await button("Send question").click();
  await sent;
  await page.getByRole("button", { name: /New chat/ }).click();
  release();
  await page.getByText("Your Personal AI Data Analyst.").waitFor();
  assert.equal(await page.getByLabel("Question", { exact: true }).inputValue(), "");
  await page.reload();
  await page.getByRole("navigation").getByText("Describe my data").click();
  assert.equal(await page.getByRole("article").count(), 1);
  assert.equal(await page.getByLabel("Question", { exact: true }).inputValue(), "Delayed question");
  assert.equal(await page.getByRole("article").getByText("Delayed question", { exact: true }).count(), 0);
  await page.goto(base + "/settings");
  await settings.getByText("Active · OpenAI").waitFor();
  page.once("dialog", (dialog) => dialog.accept());
  await button("Delete configuration").click();
  await settings.getByText("Removed · Offline").waitFor();
}
