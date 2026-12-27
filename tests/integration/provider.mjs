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
  await settings.getByText("1 model available").waitFor();
  assert.equal(calls, 1);
  await settings.getByLabel("Model ID").fill("synthetic");
  await button("Save and use").click();
  await settings.getByText("Active · OpenAI").waitFor();
  assert.equal(await settings.getByLabel("Model ID").inputValue(), "synthetic");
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
  const approve = async () => {
    const review = page.getByRole("dialog");
    await review.waitFor();
    const text = await review.innerText();
    assert.ok(text.includes("api.openai.com") && !text.includes("email"));
    await review.getByRole("button", { name: "Approve & plan", exact: true }).click();
  };
  await button("Send question").click();
  await approve();
  await page.getByLabel(/Unlock OpenAI/).fill(crypto.randomUUID());
  await button("Unlock").click();
  await page.getByText(/Could not unlock/).waitFor();
  assert.equal(calls, 1);
  await button("Send question").click();
  await approve();
  await page.getByLabel(/Unlock OpenAI/).fill(password);
  await button("Unlock").click();
  await page.getByText(/2 rows · 2 columns/).waitFor();
  assert.equal(calls, 2);
  await page.getByLabel("Question", { exact: true }).fill("Delayed question");
  const sent = page.waitForRequest((request) => request.url().endsWith("/chat/completions"));
  await button("Send question").click();
  await approve();
  await sent;
  await page.getByRole("button", { name: /New chat/ }).click();
  release();
  await page.getByText("What would you like to analyze?").waitFor();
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
  await verifyNim(page, settings, button);
}

async function verifyNim(page, settings, button) {
  await page.route("https://integrate.api.nvidia.com/v1/**", async (route) => {
    const request = route.request();
    if (request.url().endsWith("/models"))
      return route.fulfill({
        json: { data: ["org/alpha-chat", "org/beta-chat", "org/embed-1"].map((id) => ({ id })) },
      });
    const { model } = request.postDataJSON();
    if (model === "org/hangs") return;
    if (model === "org/unknown") return route.fulfill({ status: 404, body: "404 page not found" });
    if (model === "org/offline") return route.abort("connectionrefused");
    if (request.headers().authorization !== "Bearer good") return route.fulfill({ status: 401, json: {} });
    if (model === "org/limited")
      return route.fulfill({
        status: 429,
        json: {},
        headers: { "Retry-After": "60", "Access-Control-Expose-Headers": "Retry-After" },
      });
    return route.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"choices":[{"delta":{"content":"{\\"tool\\":\\"schema\\",\\"sql\\":\\"\\"}"}}]}\n\n',
    });
  });
  await settings.locator("select").first().selectOption("NVIDIA NIM");
  await settings.getByLabel("Credential storage").selectOption("browser");
  await button("Refresh models").click();
  await settings.getByText("2 models available").waitFor();
  const model = settings.getByRole("combobox", { name: "Model ID" });
  const options = settings.getByRole("listbox").getByRole("option");
  await model.click();
  assert.deepEqual(await options.allTextContents(), ["org/alpha-chat", "org/beta-chat"]);
  await model.fill("BETA");
  assert.deepEqual(await options.allTextContents(), ["org/beta-chat"]);
  if (process.env.ANALYST_PREVIEW)
    await page.screenshot({ path: process.env.ANALYST_PREVIEW + "/model-search.png" });
  await model.press("ArrowDown");
  await model.press("Enter");
  assert.equal(await model.inputValue(), "org/beta-chat");
  await model.click();
  assert.equal(await options.count(), 2);
  await options.first().click();
  assert.equal(await model.inputValue(), "org/alpha-chat");

  page.on("dialog", (dialog) => dialog.accept());
  const expectStatus = async (id, key, pattern) => {
    await model.fill(id);
    await settings.getByLabel("API key").fill(key);
    await button("Test connection").click();
    await settings.getByRole("status").getByText(pattern).waitFor();
  };
  await expectStatus("org/alpha-chat", "", /No saved API key/);
  await button("Save and use").click();
  await settings.getByText(/No saved API key/).waitFor();
  await expectStatus("org/alpha-chat", "bad", /API key rejected \(HTTP 401\)/);
  await expectStatus("org/unknown", "good", /"org\/unknown" is unavailable for chat \(HTTP 404\)/);
  await expectStatus("org/limited", "good", /Rate limit exceeded \(HTTP 429\)/);
  await expectStatus("org/offline", "good", /Could not reach the provider/);
  await model.fill("org/hangs");
  await button("Test connection").click();
  await button("Stop").click();
  await settings.getByText("Stopped", {exact:true}).waitFor();
  await settings.getByLabel("Timeout in seconds").fill("5");
  await expectStatus("org/hangs", "good", /Timed out after 5 seconds/);
  await expectStatus("org/manual-entry", "good", /Connection and plan validation succeeded/);
}
