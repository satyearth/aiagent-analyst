import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");

const flags = new Set(process.argv.slice(2));
const port = process.env.TEST_PORT || "3175";
const base = process.env.TEST_URL || `http://127.0.0.1:${port}`;
const executablePath = process.env.BROWSER_EXECUTABLE || undefined;
const channel = executablePath || process.env.BROWSER_CHANNEL === "chromium"
  ? undefined
  : (process.env.BROWSER_CHANNEL || "msedge");
const launchOpts = {
  ...(executablePath ? { executablePath } : {}),
  ...(channel ? { channel } : {}),
  headless: true,
};

function stopServer(proc) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
  if (process.platform === "win32" && proc.pid) {
    spawnSync("taskkill", ["/T", "/F", "/PID", String(proc.pid)], { stdio: "ignore", windowsHide: true });
  } else {
    proc.kill("SIGTERM");
  }
}

async function runBrowserSuite(label, fn) {
  const browser = await chromium.launch(launchOpts);
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const external = [];
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === new URL(base).origin) return route.continue();
      external.push(url.origin);
      return route.abort();
    });
    const page = await context.newPage();
    page.on("pageerror", error => console.error(error.message));
    page.on("console", message => {
      if (message.type() === "error") console.error(message.text());
    });
    page.setDefaultTimeout(15000);
    await fn(page, context);
    assert.deepEqual(external, [], `Unexpected external requests in ${label}: ${external.join(", ")}`);
    console.log(`PASS [${label}] (external requests blocked: 0)`);
  } finally {
    await browser.close();
  }
}

const server = process.env.TEST_URL
  ? undefined
  : spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", port], {
      stdio: "inherit",
      windowsHide: true,
    });
if (server) {
  process.on("exit", () => stopServer(server));
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.once(sig, () => {
      stopServer(server);
      process.exit(130);
    });
  }
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) {
      throw new Error(`Test server exited early with code ${server.exitCode} (is port ${port} busy?)`);
    }
    if (await fetch(base).then(r => r.ok).catch(() => false)) {
      ready = true;
      break;
    }
    await delay(250);
  }
  if (!ready) {
    stopServer(server);
    throw new Error(`Test server did not become ready at ${base} within 15s`);
  }
}

try {
  if (flags.has("--bench")) {
    await runBrowserSuite("bench", page => import("./benchmarks/excel-benchmark.mjs").then(m => m.runExcelFirstBenchmarks(page, base)));
  } else {
    const runAll = flags.has("--all");
    const runE2e = runAll || flags.has("--e2e") || flags.size === 0;
    const runIntegration = runAll || flags.has("--integration");

    if (flags.has("--provider") || runAll) {
      await runBrowserSuite("mock-provider",page=>import("./integration/provider.mjs").then(m=>m.verifyProvider(page,base)));
    }
    if (flags.has("--edges") || runAll) {
      await runBrowserSuite("study-edges",page=>import("./e2e/study-edges.mjs").then(m=>m.verifyStudyEdges(page,base)));
    }
    if (flags.has("--chat-isolation") || runAll) {
      await runBrowserSuite("chat-isolation",page=>import("./e2e/chat-isolation.mjs").then(m=>m.verifyChatIsolation(page,base)));
    }
    if (flags.has("--transform") || runAll) {
      await runBrowserSuite("transform",page=>import("./e2e/transform.mjs").then(m=>m.verifyTransforms(page,base)));
    }
    if (flags.has("--analyst") || runAll) {
      await runBrowserSuite("analyst",page=>import("./e2e/analyst.mjs").then(m=>m.verifyAnalyst(page,base)));
    }
    if (flags.has("--refinement") || runAll) {
      await runBrowserSuite("e2e:refinement", page => import("./e2e/refinement.mjs").then(m => m.verifyRefinement(page, base)));
    }
    if (flags.has("--layout") || runAll) {
      await runBrowserSuite("e2e:workspace-layout", page => import("./e2e/workspace-layout.mjs").then(m => m.verifyWorkspaceLayout(page, base)));
    }
    if(flags.has("--unchanged-retail") || runE2e){
      await import("./e2e/unchanged-retail.mjs").then(m=>m.unchangedRetail(chromium,launchOpts,base));
    }
    if (flags.has("--seven") || runE2e) {
      await import("./e2e/real-workbook.mjs").then(m=>m.verifyExcelSuite(chromium,launchOpts,base,process.env.TEST_CASES));
    }
    if (flags.has("--isolation") || runE2e) {
      await runBrowserSuite("e2e:dataset-isolation", async page => {
        const mod = await import("./e2e/dataset-isolation.mjs");
        await mod.verifyDatasetIsolation(page, base);
        await mod.verifyIsolationRestart(chromium, base, launchOpts);
      });
    }
    if (flags.has("--workbook") || runE2e) {
      await runBrowserSuite("e2e:real-workbook", page => import("./e2e/real-workbook.mjs").then(m => m.verifyRealWorkbook(page, base)));
    }
    if (flags.has("--messy") || runE2e) {
      await runBrowserSuite("e2e:messy-500", page => import("./e2e/real-workbook.mjs").then(m => m.verifyMessyWorkbook(page, base)));
    }
    if (flags.has("--sales") || runIntegration) {
      await runBrowserSuite("integration:sales", page => import("./sales.mjs").then(m => m.verifySales(page, base)));
    }
    if (flags.has("--security") || runIntegration) {
      await runBrowserSuite("integration:security-and-backup", page => import("./integration/security-and-backup.mjs").then(m => m.verifySecurityAndBackup(page, base)));
    }
    if (flags.has("--intelligent-workbook") || runIntegration) {
      await runBrowserSuite("integration:intelligent-workbook", page => import("./integration/intelligent-workbook.mjs").then(m => m.verifyIntelligentWorkbook(page, base)));
    }
  }
} finally {
  stopServer(server);
}
