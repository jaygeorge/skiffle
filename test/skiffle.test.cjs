// Real key presses in a real browser: npm test
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const SCRIPT = path.join(__dirname, '../skills/skiffle/starter/skiffle.js');
const PAGE = '<a id="first" href="#">1</a><p id="text">Some text</p><button id="second">2</button><input id="field"><input id="box" type="checkbox"><button id="last">3</button>';
const toggle = (attributes = '', name = 'card') => `<skiffle-toggle name="${name}" options="One|Two|Three" ${attributes}></skiffle-toggle>`;

const tests = {
    async 'every key leaves focus and Tab where they were'({ open }) {
        for (const start of ['body', 'first', 'second', 'box']) {
            for (const keys of [[], ['d'], ['g'], ['q'], ['m', 'Escape'], ['m', 'Enter'], ['g', 'Shift+G'], ['m', 'x', 'Enter', 'd']]) {
                const { page, focus } = await open(toggle());
                if (start !== 'body') await page.focus(`#${start}`);
                for (const key of keys) await page.keyboard.press(key);
                assert.equal(await focus(), start, `${start}: ${keys}`);
                await page.keyboard.press('Tab');
                assert.equal(await focus(), { body: 'first', first: 'second', second: 'field', box: 'last' }[start], `Tab after ${start}: ${keys}`);
                await page.close();
            }
        }
    },
    async 'M and a click on the toggle carry on from where the page was last clicked'({ open }) {
        const { page, focus } = await open(toggle());
        await page.click('#text');
        await page.keyboard.press('m');
        await page.keyboard.press('Escape');
        await page.keyboard.press('Tab');
        assert.equal(await focus(), 'second');
        await page.click('#text');
        await page.click('skiffle-toggle .next');
        assert.equal(await focus(), 'body');
        await page.keyboard.press('Tab');
        assert.equal(await focus(), 'second');
        await page.click('skiffle-toggle .next');
        assert.equal(await focus(), 'second');
        await page.keyboard.press('Tab');
        assert.equal(await focus(), 'field');
        assert.equal(await page.locator('[tabindex]').count(), 0);
    },
    async 'the toggle works with Tab, Enter and Space, and never drops focus'({ open }) {
        const { page, focus, inside, state } = await open(toggle());
        await page.focus('#last');
        const order = [];
        for (let i = 0; i < 4; i++) { await page.keyboard.press('Tab'); order.push(await inside()); }
        assert.deepEqual(order, ['Keyboard shortcuts', 'Pick this option', 'next', 'Skip this option']);
        await page.keyboard.press('Space');
        await page.keyboard.press('Space');
        assert.equal((await state()).rejected.length, 2);
        assert.equal(await inside(), 'next');
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Enter');
        assert.equal((await state()).picked, 3);
        assert.equal(await focus(), 'last');
    },
    async 'next, skip, pick, show and more do their jobs, and survive a reload'({ open }) {
        const { page, state, attribute } = await open(toggle());
        await page.keyboard.press('d');
        assert.equal(await attribute(), '2');
        await page.keyboard.press('q');
        assert.equal(await attribute(), '3');
        assert.equal(await page.locator('skiffle-toggle .label:not(.is-sizer)').innerText().then((text) => text.replace(/\s+/g, ' ')), '2/2 · Three (#3)');
        await page.keyboard.press('m');
        await page.keyboard.type('dqg “bigger”');
        await page.keyboard.press('Enter');
        const saved = await state();
        assert.deepEqual([saved.current, saved.rejected, saved.more.option, saved.more.comment], [3, [2], 3, 'dqg “bigger”']);
        assert.match(await page.evaluate(() => localStorage.getItem('skiffle.card')), /^[\x20-\x7e]+$/);
        await page.keyboard.press('g');
        assert.equal(await page.locator('skiffle-toggle .pill').isVisible(), false);
        await page.reload();
        assert.deepEqual([await attribute(), await page.locator('skiffle-toggle .pill').isVisible()], ['3', false]);
        await page.keyboard.press('Shift+G');
        await page.keyboard.press('g');
        assert.equal((await state()).picked, null);
    },
    async 'typing in a field is never a shortcut'({ open }) {
        const { page, attribute } = await open(toggle());
        await page.focus('#field');
        await page.keyboard.type('dgqm');
        assert.equal(await page.inputValue('#field'), 'dgqm');
        assert.equal(await attribute(), '1');
    },
    async 'your own shortcuts replace the defaults'({ open }) {
        const { page, state, attribute } = await open(toggle('keys="next=right pick=shift+p skip=none more=? show=alt+x"'));
        await page.keyboard.press('d');
        assert.equal(await attribute(), '1');
        await page.keyboard.press('ArrowRight');
        assert.equal(await attribute(), '2');
        await page.keyboard.press('q');
        assert.deepEqual((await state()).rejected, []);
        await page.keyboard.press('Shift+Slash');
        assert.equal(await page.locator('skiffle-toggle .more').isVisible(), true);
        await page.keyboard.press('Escape');
        await page.keyboard.press('p');
        assert.equal((await state()).picked, null);
        await page.keyboard.press('Shift+P');
        assert.equal((await state()).picked, 2);
        await page.keyboard.press('Alt+x');
        assert.equal(await page.locator('skiffle-toggle .pill').isVisible(), true);
        const hints = await page.locator('skiffle-toggle kbd').allTextContents();
        assert.equal(hints.length, 4);
        assert.equal(hints[0], '→');
    },
    async 'Enter or Space as a shortcut still presses buttons, and bad shortcuts warn'({ open }) {
        const { page, attribute, warnings } = await open(toggle('keys="next=space pick=tab jump=j skip=m"'));
        await page.focus('#second');
        await page.keyboard.press('Space');
        assert.equal(await attribute(), '1');
        await page.evaluate(() => document.activeElement.blur());
        await page.keyboard.press('Space');
        assert.equal(await attribute(), '2');
        assert.equal(warnings.filter((text) => /can't be the pick|no "jump"|are both/.test(text)).length >= 3, true, warnings.join('\n'));
    },
    async 'attributes can be set as properties, as Vue and React do'({ open }) {
        const { page, attribute } = await open(toggle());
        await page.evaluate(() => Object.assign(document.querySelector('skiffle-toggle'), { keys: 'next=j', options: 'A|B', name: 'other', storageKey: 'round-2' }));
        await page.keyboard.press('j');
        assert.deepEqual([await attribute('other'), await attribute('card')], ['2', null]);
        assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('round-2')).labels), ['A', 'B']);
    },
    async 'with two toggles, the keys follow the outlined one'({ open }) {
        const { page, attribute } = await open(toggle('', 'low') + toggle('stack="1"', 'high'));
        await page.keyboard.press('d');
        assert.deepEqual([await attribute('low'), await attribute('high')], ['2', '1']);
        await page.keyboard.press('s');
        await page.keyboard.press('d');
        assert.deepEqual([await attribute('low'), await attribute('high')], ['2', '2']);
        await page.keyboard.press('g');
        await page.keyboard.press('d');
        assert.deepEqual([await attribute('low'), await attribute('high')], ['3', '2']);
        const low = await page.locator('skiffle-toggle[name=low] .pill').boundingBox();
        await page.keyboard.press('Shift+G');
        const high = await page.locator('skiffle-toggle[name=high] .pill').boundingBox();
        assert.ok(high.y + high.height < low.y);
    },
    async 'Before and After can only be flipped, and the pill keeps its width'({ open }) {
        const { page, state, attribute } = await open('<skiffle-toggle name="card" options="Before|After"></skiffle-toggle>');
        for (const key of ['g', 'q', 'm']) await page.keyboard.press(key);
        assert.deepEqual([(await state()).picked, (await state()).rejected, await page.locator('skiffle-toggle .skip').isVisible()], [null, [], false]);
        await page.keyboard.press('d');
        assert.equal(await attribute(), '2');
        const other = await open('<skiffle-toggle name="card" options="A|A much longer label|B"></skiffle-toggle>');
        const width = () => other.page.locator('skiffle-toggle .pill').boundingBox().then((box) => box.width);
        const widths = [await width()];
        for (const key of ['d', 'q', 'd']) { await other.page.keyboard.press(key); widths.push(await width()); }
        assert.equal(new Set(widths).size, 1, String(widths));
    },
};

(async () => {
    const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
    const results = await Promise.all(Object.entries(tests).map(async ([name, test]) => {
        const context = await browser.newContext();
        const open = async (markup) => {
            const page = await context.newPage();
            const warnings = [];
            page.on('console', (message) => warnings.push(message.text()));
            page.on('pageerror', (error) => warnings.push(`Error: ${error}`));
            await page.route('http://skiffle.local/**', (route) => (route.request().url().endsWith('.js')
                ? route.fulfill({ path: SCRIPT, contentType: 'text/javascript; charset=utf-8' })
                : route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!DOCTYPE html><script src="/skiffle.js" defer></script><body>${PAGE}${markup}` })));
            await page.goto('http://skiffle.local/');
            return {
                page,
                warnings,
                focus: () => page.evaluate(() => document.activeElement.id || document.activeElement.tagName.toLowerCase()),
                inside: () => page.evaluate(() => { const el = document.querySelector('skiffle-toggle').shadowRoot.activeElement; return el?.getAttribute('aria-label') ?? el?.className; }),
                state: () => page.evaluate(() => JSON.parse(localStorage.getItem('skiffle.card'))),
                attribute: (name = 'card') => page.evaluate((key) => document.documentElement.getAttribute(`data-option-${key}`), name),
            };
        };
        try {
            await test({ open });
            console.log(`✓ ${name}`);
            return true;
        } catch (error) {
            console.log(`✗ ${name}\n  ${error.message.split('\n').join('\n  ')}`);
            return false;
        } finally {
            await context.close();
        }
    }));
    await browser.close();
    process.exit(results.every(Boolean) ? 0 : 1);
})();
