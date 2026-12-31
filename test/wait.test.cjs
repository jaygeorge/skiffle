// The toggle telling scripts/wait.mjs about picks, with a real page, server and key presses. Takes about 25 seconds, as it waits for real
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const path = require('node:path');
const playwright = require('playwright');

const WAIT = path.join(__dirname, '../skills/skiffle/scripts/wait.mjs');
const SCRIPT = path.join(__dirname, '../skills/skiffle/starter/skiffle.js');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function start(address, ...names) {
    const child = spawn(process.execPath, [WAIT, address, ...names]);
    process.on('exit', () => child.kill());
    const wait = { text: '', ended: false, stop: () => child.kill() };
    child.stdout.on('data', (chunk) => { wait.text += chunk; });
    child.stderr.on('data', (chunk) => { wait.text += chunk; });
    wait.end = new Promise((resolve) => child.on('close', () => { wait.ended = true; resolve(wait.text.trim()); }));
    return wait;
}

const tests = {
    async 'a tick from before it started still arrives, skips included'({ open, address }) {
        const page = await open('card');
        await page.keyboard.press('q');
        await page.keyboard.press('g');
        await sleep(1000);
        assert.equal(await start(address, 'card').end, 'card: ticked #2 · Two; skipped #1 · One');
    },
    async 'with one of two ticked, it gives time for the other'({ open, address }) {
        const wait = start(address, 'low', 'high');
        const page = await open('low', 'high');
        await page.keyboard.press('g');
        await sleep(12000);
        assert.equal(wait.ended, false);
        assert.equal(await wait.end, 'low: ticked #1 · One\nhigh: nothing picked yet');
    },
    async 'M passes the comment on, as one line'({ open, address }) {
        const wait = start(address, 'card');
        const page = await open('card');
        await page.keyboard.press('d');
        await page.keyboard.press('m');
        await page.keyboard.type('“softer”, é');
        await page.keyboard.press('Enter');
        assert.equal(await wait.end, 'card: asked for more like #2 · Two, with the comment "“softer”, é"');
    },
    async 'while a pick is being built, undoing or changing it gets through, and a reload does not'({ open, address }) {
        const page = await open('card');
        const press = async (...keys) => { for (const key of keys) await page.keyboard.press(key); };
        await press('g');
        assert.equal(await start(address, 'card').end, 'card: ticked #1 · One');
        const building = start(address, '--picked', 'card=1');
        await page.reload();
        await page.locator('skiffle-toggle .is-finishing').waitFor();
        await sleep(1500);
        assert.equal(building.ended, false);
        await press('Shift+G');
        assert.equal(await building.end, 'card: pick undone, so the options are back on the page');
        assert.equal(await page.locator('skiffle-toggle .next').isVisible(), true);
        assert.equal(await page.locator('skiffle-toggle .note').isVisible(), false);
        // Undone and picked again before anything was listening
        await press('g', 'Shift+G', 'd', 'g');
        assert.equal(await start(address, '--picked', 'card=1').end, 'card: pick undone, then ticked #2 · Two');
    },
    async 'it ignores other addresses, other toggles and nonsense'({ address }) {
        const wait = start(address, 'card');
        for (let i = 0; i < 50 && !(await fetch(address).catch(() => null)); i++) await sleep(100);
        const send = (url, body) => fetch(url, { method: 'POST', body: JSON.stringify(body) }).then(({ status }) => status);
        const pick = { name: 'card', labels: ['One'], rejected: [], picked: 1, more: null, at: 1 };
        assert.equal(await send(address.slice(0, -1), pick), 404);
        assert.equal(await send(address, { ...pick, name: 'other' }), 204);
        for (const wrong of [{ picked: 2 }, { at: 'now' }, { rejected: null }, { labels: 'One' }, { more: { option: 1 } }]) assert.equal(await send(address, { ...pick, ...wrong }), 400);
        await sleep(6000);
        assert.equal(wait.ended, false);
        wait.stop();
        assert.match(await start(address.replace('127.0.0.1', 'example.com'), 'card').end, /Give the address/);
    },
};

(async () => {
    const name = process.env.BROWSER ?? 'chromium';
    const browser = await playwright[name].launch(name === 'chromium' && process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
    const results = await Promise.all(Object.entries(tests).map(async ([title, test]) => {
        const address = execFileSync(process.execPath, [WAIT], { encoding: 'utf8' }).trim();
        const context = await browser.newContext();
        let markup = '';
        const server = createServer((request, response) => {
            const isScript = request.url === '/skiffle.js';
            response.setHeader('Content-Type', `text/${isScript ? 'javascript' : 'html'}; charset=utf-8`);
            response.end(isScript ? readFileSync(SCRIPT) : `<!DOCTYPE html><script src="/skiffle.js" defer></script><body><p>Page</p>${markup}`);
        });
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        const open = async (...names) => {
            markup = names.map((toggle, stack) => `<skiffle-toggle name="${toggle}" options="One|Two|Three" stack="${stack}" keys="restore=shift+g" tell="${address}"></skiffle-toggle>`).join('');
            const page = await context.newPage();
            await page.goto(`http://127.0.0.1:${server.address().port}/`);
            return page;
        };
        try {
            await Promise.race([test({ open, address }), sleep(40000).then(() => { throw new Error('Took too long'); })]);
            console.log(`✓ ${title}`);
            return true;
        } catch (error) {
            console.log(`✗ ${title}\n  ${error.message.split('\n').join('\n  ')}`);
            return false;
        } finally {
            await context.close();
            server.close();
        }
    }));
    await browser.close();
    process.exit(results.every(Boolean) ? 0 : 1);
})();
