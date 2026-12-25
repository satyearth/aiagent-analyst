import { chromium } from 'playwright-core';
// One warm-up, then three fresh browser contexts per server. Start each
// measurement at activation and stop at the first usable route landmark.
const channel = process.env.BROWSER_CHANNEL === 'chromium' ? undefined : (process.env.BROWSER_CHANNEL || 'msedge');
const browser = await chromium.launch({
    ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}),
    ...(channel ? { channel } : {}),
});
try {
    const ports = process.argv.slice(2);
    for (const port of ports.length ? ports : ['3131']) {
        const base = 'http://127.0.0.1:' + port;
        const runs = [];
        for (let i = 0; i < 4; i++) {
            const p = await browser.newPage();
            p.setDefaultTimeout(30000);
            p.on('pageerror', () => console.warn('Page error during navigation'));
            p.on('request', r => { if (/^https?:/.test(r.url()) && !r.url().startsWith(base + '/'))
                throw Error('external request'); });
            await p.addInitScript(() => { window.tasks = []; new PerformanceObserver(l => window.tasks.push(...l.getEntries().map(x => Math.round(x.duration)))).observe({ type: 'longtask' }); });
            const row = {};
            let t = performance.now();
            async function step(name, selector, link = name) {
                if (link) {
                    await p.waitForTimeout(350);
                    t = performance.now();
                    await p.evaluate(l => document.querySelector('a[href="/' + l + '"]').click(), link);
                }
                await p.waitForFunction(([s, n]) => location.pathname === '/' + n && document.querySelector(s) && !(n === 'clean' && document.querySelector(s).textContent.includes('Scanning')), [selector, name.split('-')[0]]);
                row[name || 'home'] = Math.round(performance.now() - t);
            }
            await p.goto(base, { waitUntil: 'domcontentloaded' });
            await step('', '.chat-composer');
            await step('sources', '.excel-choice');
            await step('upload', 'input[type=file]');
            await p.waitForTimeout(350);
            t = performance.now();
            await p.getByLabel('Choose Excel workbook').setInputFiles('tests/fixtures/04_Finance_Budget_Actual.xlsx');
            await p.waitForFunction(() => location.pathname === '/preview' || document.querySelector('main')?.innerText.includes('Open Original Workbook'));
            if (!p.url().endsWith('preview'))
                await p.getByRole('button', { name: 'Open Original Workbook' }).click();
            await step('preview', '.ss-cell', null);
            await step('clean', '.sc-panel-sub');
            await step('cleaned', '.ss-cell');
            await step('dashboard', '.bn-plots svg path');
            await step('report', '.rp-kpi-card');
            await step('preview-repeat', '.ss-cell', 'preview');
            await step('clean-repeat', '.sc-panel-sub', 'clean');
            await step('files', '.bn-header');
            await step('settings', '.ws-settings-section');
            row.longest = await p.evaluate(() => Math.max(0, ...window.tasks));
            console.log(port, i, JSON.stringify(row));
            if (i)
                runs.push(row);
            await p.context().close();
        }
        console.log(port, 'median', JSON.stringify(Object.fromEntries(Object.keys(runs[0]).map(k => [k, runs.map(x => x[k]).sort((a, b) => a - b)[1]]))));
    }
}
finally {
    await browser.close();
}
