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
            for (const keys of [[], ['d'], ['g'], ['q'], ['m', 'Escape'], ['m', 'Enter'], ['m', 'x', 'Enter', 'd'], ['m', 'Enter', 'Shift+G', 'd']]) {
                const { page, focus } = await open(toggle('keys="restore=shift+g"'));
                if (start !== 'body') await page.focus(`#${start}`);
                for (const key of keys) await page.keyboard.press(key);
                assert.equal(await focus(), start, `${start}: ${keys}`);
                await page.keyboard.press('Tab');
                assert.equal(await focus(), { body: 'first', first: 'second', second: 'field', box: 'last' }[start], `Tab after ${start}: ${keys}`);
                await page.close();
            }
        }
    },
    async 'it brings its own font, even where the page allows none'({ open }) {
        const { page } = await open(`<meta http-equiv="Content-Security-Policy" content="font-src 'none'">${toggle()}`);
        const fonts = await page.evaluate(async () => {
            await document.fonts.ready;
            const style = getComputedStyle(document.querySelector('skiffle-toggle').shadowRoot.querySelector('.next'));
            return { used: style.fontFamily.split(',')[0].replace(/["']/g, ''), loaded: [...document.fonts].map(({ family, status }) => `${family.replace(/["']/g, '')} ${status}`) };
        });
        assert.deepEqual(fonts, { used: 'Skiffle JetBrains Mono', loaded: ['Skiffle JetBrains Mono loaded'] });
        await page.close();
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
    async 'Tab turns ✓ and × solid, light or dark, and clicking them does not'({ open }) {
        const { page, inside } = await open(toggle());
        const look = (button) => page.locator(`skiffle-toggle ${button}`).evaluate((el) => { const { backgroundColor, color, outlineColor } = getComputedStyle(el); return [backgroundColor, color, outlineColor]; });
        const none = 'rgba(0, 0, 0, 0)';
        await page.click('skiffle-toggle .skip');
        assert.notEqual((await look('.skip'))[0], 'rgb(34, 34, 34)');
        await page.focus('#last');
        for (let i = 0; i < 2; i++) await page.keyboard.press('Tab');
        assert.deepEqual(await look('.pick'), ['rgb(34, 34, 34)', 'rgb(255, 255, 255)', none]);
        for (let i = 0; i < 2; i++) await page.keyboard.press('Tab');
        assert.equal(await inside(), 'Skip this option');
        // With the pointer on it too
        await page.hover('skiffle-toggle .skip');
        assert.deepEqual(await look('.skip'), ['rgb(34, 34, 34)', 'rgb(255, 255, 255)', none]);
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.waitForTimeout(100);
        assert.deepEqual(await look('.skip'), ['rgb(238, 238, 238)', 'rgb(42, 42, 42)', none]);
    },
    async 'next, skip, pick and more do their jobs, and survive a reload'({ open }) {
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
        await page.evaluate(() => { document.querySelector('skiffle-toggle').keys = 'restore=shift+g'; });
        for (const key of ['Shift+G', 'g']) await page.keyboard.press(key);
        assert.equal(await page.locator('skiffle-toggle .pill').isVisible(), false);
        await page.reload();
        assert.deepEqual([await attribute(), await page.locator('skiffle-toggle .pill').isVisible()], ['3', false]);
    },
    async 'asking for more shows a note that fits the window, with a fan that never turns back'({ open }) {
        const { page } = await open('<skiffle-toggle name="card" options="One|A much longer label than there is room for on a phone"></skiffle-toggle>');
        const note = page.locator('skiffle-toggle .note');
        assert.equal(await note.isVisible(), false);
        for (const key of ['d', 'm', 'Enter']) await page.keyboard.press(key);
        assert.equal(await note.innerText(), 'Making more like “A much longer label than there is room for on a phone”');
        const back = await page.evaluate(() => {
            const root = document.querySelector('skiffle-toggle').shadowRoot;
            const animations = root.getAnimations().filter((animation) => animation.effect.target.closest('.fan'));
            const angles = () => [...root.querySelectorAll('.note .fan rect')].map((strip) => {
                const { a, b } = new DOMMatrix(getComputedStyle(strip).transform);
                return parseFloat(getComputedStyle(strip.parentNode).rotate) + Math.atan2(b, a) * 180 / Math.PI;
            });
            let [before, back] = [null, 0];
            for (let time = 20; time < 9600; time += 20) {
                animations.forEach((animation) => { animation.pause(); animation.currentTime = time; });
                const now = angles();
                before?.forEach((angle, index) => { back = Math.max(back, -(((now[index] - angle) % 360 + 540) % 360 - 180)); });
                before = now;
            }
            return { back, count: animations.length };
        });
        assert.equal(back.count, 6);
        assert.ok(back.back < 0.01, `${back.back} degrees back`);
        for (const width of [375, 800]) {
            await page.setViewportSize({ width, height: 700 });
            await page.waitForTimeout(600);
            const box = await note.boundingBox();
            assert.ok(box.x + box.width <= width, `${width}: ${JSON.stringify(box)}`);
        }
        await page.emulateMedia({ reducedMotion: 'reduce' });
        assert.equal(await page.evaluate(() => document.querySelector('skiffle-toggle').shadowRoot.getAnimations().length), 0);
    },
    async 'the options go away once more are asked for, and come back with the restore shortcut or after 15 minutes'({ open }) {
        const { page, state, focus, inside, attribute } = await open(toggle('keys="restore=shift+g"'));
        const parts = () => Promise.all(['.next', '.pick', '.skip', '.help-button', '.note'].map((part) => page.locator(`skiffle-toggle ${part}`).isVisible()));
        const gone = [false, false, false, false, true];
        await page.focus('#second');
        for (const key of ['q', 'm', 'Enter']) await page.keyboard.press(key);
        assert.deepEqual([await parts(), await focus()], [gone, 'second']);
        const asked = await state();
        for (const key of ['d', 'q', 'g', 'm']) await page.keyboard.press(key);
        assert.deepEqual([await state(), await attribute(), await page.locator('skiffle-toggle .more').isVisible()], [asked, '2', false]);
        await page.reload();
        assert.deepEqual(await parts(), gone);
        await page.keyboard.press('Shift+G');
        assert.deepEqual([await parts(), (await state()).more, (await state()).rejected], [[true, true, true, true, false], null, [1]]);
        // Asked from inside the toggle, which is about to hide
        await page.focus('skiffle-toggle .next');
        for (const key of ['m', 'Enter']) await page.keyboard.press(key);
        assert.deepEqual([await focus(), await inside()], ['last', undefined]);
        // Nothing came of it
        await page.evaluate(() => {
            const saved = JSON.parse(localStorage.getItem('skiffle.card'));
            saved.more.at = Date.now() - 15 * 60 * 1000 + 1500;
            localStorage.setItem('skiffle.card', JSON.stringify(saved));
        });
        await page.reload();
        assert.deepEqual(await parts(), gone);
        await page.waitForTimeout(2000);
        assert.deepEqual(await parts(), [true, true, true, true, false]);
        // With two, the other one stays and takes the keys
        const two = await open(toggle('', 'low') + toggle('stack="1"', 'high'));
        for (const key of ['m', 'Enter', 'd']) await two.page.keyboard.press(key);
        assert.deepEqual([await two.attribute('low'), await two.attribute('high')], ['1', '2']);
        const [note, pill] = await Promise.all(['[name=low] .note', '[name=high] .pill'].map((part) => two.page.locator(`skiffle-toggle${part}`).boundingBox()));
        assert.ok(note.y + note.height <= pill.y, JSON.stringify([note, pill]));
    },
    async 'an optional shortcut brings back what was skipped, on the outlined toggle only'({ open }) {
        const { page, state, focus, inside, attribute } = await open(toggle('keys="restore=shift+g"') + toggle('keys="restore=shift+g" stack="1"', 'high'));
        const skipped = () => page.evaluate(() => ['card', 'high'].map((name) => JSON.parse(localStorage.getItem(`skiffle.${name}`)).rejected));
        await page.focus('#second');
        for (const key of ['q', 'q', 's', 'q']) await page.keyboard.press(key);
        assert.deepEqual(await skipped(), [[1, 2], [1]]);
        await page.keyboard.press('s');
        await page.keyboard.press('Shift+G');
        assert.deepEqual([await skipped(), await attribute(), await focus()], [[[], [1]], '3', 'second']);
        assert.match(await page.locator('skiffle-toggle[name=card] .label:not(.is-sizer)').innerText(), /3\/3 · Three$/);
        await page.reload();
        assert.deepEqual((await state()).rejected, []);
        // From ×, which was greyed out on the last one
        await page.focus('skiffle-toggle[name=card] .skip');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Enter');
        assert.equal(await inside(), 'next');
        await page.keyboard.press('Shift+G');
        assert.deepEqual([await inside(), await page.locator('skiffle-toggle[name=card] .skip').isDisabled()], ['next', false]);
    },
    async 'without a key for it, nothing brings skipped options back, and one can be added from the ?'({ open }) {
        const { page, state } = await open(toggle());
        await page.keyboard.press('q');
        await page.keyboard.press('Shift+G');
        assert.deepEqual((await state()).rejected, [1]);
        await page.click('skiffle-toggle .help-button');
        await page.click('skiffle-toggle .key[data-action=restore]');
        await page.keyboard.press('r');
        await page.keyboard.press('Escape');
        await page.keyboard.press('r');
        assert.deepEqual((await state()).rejected, []);
    },
    async 'the restore shortcut undoes a pick until the toggle is taken out, then brings back skips'({ open }) {
        const keys = 'keys="restore=shift+g"';
        const { page, state, focus, attribute } = await open(toggle(keys));
        await page.focus('#second');
        for (const key of ['q', 'd', 'g']) await page.keyboard.press(key);
        assert.equal((await state()).picked, 3);
        await page.reload();
        assert.equal(await page.locator('skiffle-toggle .next').isVisible(), false);
        await page.focus('#second');
        await page.keyboard.press('Shift+G');
        assert.deepEqual([(await state()).picked, (await state()).rejected, await attribute(), await focus()], [null, [1], '3', 'second']);
        assert.equal(await page.locator('skiffle-toggle .next').isVisible(), true);
        await page.keyboard.press('Shift+G');
        assert.deepEqual((await state()).rejected, []);
        // With two, whichever was last: a skip on the other one comes back first
        const two = await open(toggle(keys) + toggle(`${keys} stack="1"`, 'high'));
        const saved = () => two.page.evaluate(() => ['card', 'high'].map((name) => { const { picked, rejected } = JSON.parse(localStorage.getItem(`skiffle.${name}`)); return [picked, rejected]; }));
        for (const key of ['g', 'q']) await two.page.keyboard.press(key);
        assert.deepEqual(await saved(), [[3, []], [null, [1]]]);
        await two.page.keyboard.press('Shift+G');
        assert.deepEqual(await saved(), [[3, []], [null, []]]);
        await two.page.keyboard.press('Shift+G');
        assert.deepEqual(await saved(), [[null, []], [null, []]]);
        // Off unless it has a key
        const off = await open(toggle('', 'off'));
        await off.page.keyboard.press('g');
        await off.page.keyboard.press('Shift+G');
        assert.equal(await off.page.locator('skiffle-toggle .next').isVisible(), false);
    },
    async 'typing in a field is never a shortcut'({ open }) {
        const { page, attribute } = await open(toggle());
        await page.focus('#field');
        await page.keyboard.type('dgqm');
        assert.equal(await page.inputValue('#field'), 'dgqm');
        assert.equal(await attribute(), '1');
        // A slider isn't typed in
        await page.evaluate(() => { document.querySelector('#field').type = 'range'; });
        await page.keyboard.press('d');
        assert.equal(await attribute(), '2');
    },
    async 'your own shortcuts replace the defaults'({ open }) {
        const { page, state, attribute } = await open(toggle('keys="next=right pick=shift+p skip=none more=?"'));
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
        const names = await page.locator('skiffle-toggle .key').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label').split(': ')[1]));
        assert.deepEqual([names, await page.locator('skiffle-toggle .key svg').count()], [['→', 'Shift+P', 'off', 'off', '?', 'S'], 1]);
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
    async 'click ?, click a key and press another to change it, and focus goes back afterwards'({ open }) {
        const { page, focus, attribute } = await open(toggle('keys="skip=x"') + toggle('keys="skip=x" stack="1"', 'high'));
        const help = page.locator('skiffle-toggle[name=high] .help-button');
        const key = (action) => page.locator(`skiffle-toggle[name=high] .key[data-action=${action}]`);
        const panel = page.locator('skiffle-toggle[name=high] .keys');
        await page.focus('#field');
        await help.click();
        const size = await panel.boundingBox();
        await key('next').click();
        assert.equal(await key('next').textContent(), 'Press a key');
        assert.deepEqual(await panel.boundingBox(), size);
        await page.keyboard.press('j');
        assert.deepEqual(await panel.boundingBox(), size);
        assert.deepEqual([await key('next').textContent(), await page.inputValue('#field')], ['J', '']);
        // Taking another's key swaps them, Delete turns one off, Escape changes nothing and leaves the panel open
        await key('pick').click();
        await page.keyboard.press('Shift+J');
        await key('next').click();
        await page.keyboard.press('Shift+J');
        await key('skip').click();
        await page.keyboard.press('Backspace');
        await key('more').click();
        await page.keyboard.press('Escape');
        const names = await panel.locator('.key').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label').split(': ')[1]));
        assert.deepEqual(names.slice(0, 5), ['Shift+J', 'J', 'off', 'off', 'M']);
        await page.keyboard.press('Escape');
        assert.deepEqual([await panel.isVisible(), await focus()], [false, 'field']);

        // They work on both toggles, and after a reload
        await page.reload();
        await page.keyboard.press('d');
        await page.keyboard.press('Shift+J');
        await page.keyboard.press('s');
        await page.keyboard.press('Shift+J');
        assert.deepEqual([await attribute('card'), await attribute('high')], ['2', '2']);
        // Shortcuts from the attribute win again once it changes
        await page.evaluate(() => document.querySelectorAll('skiffle-toggle').forEach((element) => { element.keys = 'next=n'; }));
        await page.keyboard.press('n');
        assert.equal(await attribute('high'), '3');
        await help.click();
        await panel.locator('.reset').click();
        assert.deepEqual([await key('next').textContent(), await panel.locator('.reset').isDisabled()], ['D', true]);
        await page.click('#text');
        assert.equal(await panel.isVisible(), false);
        await help.hover();
        assert.equal(await panel.isVisible(), true, 'shows on hover again');
        await page.keyboard.press('Tab');
        assert.equal(await focus(), 'second');
    },
    async 'after clicking ?, Tab goes to the shortcuts and Enter edits one'({ open }) {
        const { page, focus, inside } = await open(toggle());
        const help = page.locator('skiffle-toggle .help-button');
        for (const start of ['body', 'field']) {
            if (start === 'field') await page.focus('#field');
            await help.click();
            const order = [];
            for (let i = 0; i < 3; i++) { await page.keyboard.press('Tab'); order.push((await inside()).split(':')[0]); }
            assert.deepEqual(order, ['Next option', 'Pick this one', 'Skip this one']);
            await page.keyboard.press('Enter');
            assert.equal(await inside(), 'Skip this one: press a key');
            await page.keyboard.press(start === 'body' ? 'x' : 'z');
            assert.equal(await inside(), `Skip this one: ${start === 'body' ? 'X' : 'Z'}`);
            await page.keyboard.press('Escape');
            assert.equal(await inside(), 'Keyboard shortcuts');
        }
        // Closed without using the keyboard in it, focus and Tab go back to the page
        const closes = { '? again': () => help.click(), Escape: () => page.keyboard.press('Escape'), G: () => page.keyboard.press('g') };
        for (const [name, close] of Object.entries(closes)) {
            await page.focus('#second');
            await help.click();
            await close();
            assert.equal(await focus(), 'second', name);
            await page.keyboard.press('Tab');
            assert.equal(await focus(), 'field', name);
        }
    },
    async 'shortcuts can be changed with the keyboard alone, and focus is never dropped'({ open }) {
        const { page, focus, inside, attribute } = await open(toggle());
        const panel = page.locator('skiffle-toggle .keys');
        await page.focus('#last');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Tab');
        for (const press of ['Enter', '+', 'Space', ',', 'Enter', 'Space']) await page.keyboard.press(press);
        assert.equal(await inside(), 'Next option: Space');
        await page.keyboard.press('Enter');
        await page.keyboard.press('+');
        assert.equal(await inside(), 'Next option: +');
        await page.keyboard.press('+');
        assert.equal(await attribute(), '2');
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Shift+Tab');
        assert.equal(await panel.isVisible(), false);
        await page.keyboard.press('Tab');
        await page.keyboard.press('Enter');
        for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
        assert.equal(await inside(), 'Reset shortcuts');
        await page.keyboard.press('Enter');
        assert.equal(await inside(), 'Keyboard shortcuts');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Escape');
        assert.deepEqual([await inside(), await panel.isVisible()], ['Keyboard shortcuts', false]);
        // M and G close it too
        for (const [press, where] of [['m', 'Keyboard shortcuts'], ['g', undefined]]) {
            await page.keyboard.press('Enter');
            await page.keyboard.press('Tab');
            await page.keyboard.press(press);
            if (press === 'm') await page.keyboard.press('Escape');
            assert.deepEqual([await inside(), await page.locator('skiffle-toggle .help-button').getAttribute('aria-expanded')], [where, 'false'], press);
        }
        assert.equal(await focus(), 'last');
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
        const pills = () => page.locator('skiffle-toggle .pill').evaluateAll((all) => all.map((pill) => [getComputedStyle(pill).backgroundImage.includes('rgb(238, 63, 124)'), pill.offsetWidth, pill.offsetHeight]));
        const before = await pills();
        assert.deepEqual(before.map(([outlined]) => outlined), [true, false]);
        await page.keyboard.press('s');
        await page.keyboard.press('d');
        assert.deepEqual([await attribute('low'), await attribute('high')], ['2', '2']);
        // The outline moves over, and neither changes size
        assert.deepEqual(await pills(), before.map(([outlined, ...size]) => [!outlined, ...size]));
        await page.keyboard.press('g');
        await page.keyboard.press('d');
        assert.deepEqual([await attribute('low'), await attribute('high')], ['3', '2']);
        assert.deepEqual([await page.locator('skiffle-toggle[name=low] .pill').isVisible(), await page.locator('skiffle-toggle[name=high] .pill').isVisible()], [true, false]);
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
    async 'the page loads itself again once the agent has changed it, and keeps focus'({ open }) {
        const tell = 'tell="http://127.0.0.1:9/abc"';
        const change = (page, body, status = 200) => page.route('http://skiffle.local/', (route) => route.fulfill({ status, contentType: 'text/html; charset=utf-8', body: `<!DOCTYPE html><script src="/skiffle.js" defer></script><body>${PAGE}${body}` }));
        const start = async (attributes = tell) => {
            const opened = await open(toggle(attributes));
            await opened.page.route('http://127.0.0.1:9/**', (route) => route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } }));
            return { ...opened, loads: () => opened.page.evaluate(() => performance.getEntriesByType('navigation')[0].type), text: () => opened.page.locator('skiffle-toggle .note').innerText() };
        };
        // A new set after M
        const more = await start();
        await more.page.focus('#second');
        for (const key of ['m', 'Enter']) await more.page.keyboard.press(key);
        await more.page.waitForTimeout(2500);
        assert.equal(await more.loads(), 'navigate');
        // The page is broken while the agent's part way through
        await change(more.page, '', 500);
        await more.page.waitForTimeout(3500);
        assert.equal(await more.loads(), 'navigate');
        await change(more.page, toggle(tell, 'card-2'));
        await more.page.locator('skiffle-toggle[name="card-2"]').waitFor({ state: 'attached' });
        await more.page.waitForFunction(() => document.activeElement.id === 'second');
        await more.page.evaluate(() => localStorage.clear());
        // Taken out after a pick, but not while a field is being filled in
        const picked = await start();
        await picked.page.keyboard.press('g');
        await picked.page.waitForFunction(() => document.querySelector('skiffle-toggle').shadowRoot.querySelector('.is-waiting'));
        assert.equal(await picked.text(), 'Finishing off “One”');
        assert.equal(await picked.page.locator('skiffle-toggle .next').isVisible(), false);
        await picked.page.focus('#field');
        await picked.page.keyboard.type('hello');
        await change(picked.page, '');
        await picked.page.waitForTimeout(4500);
        assert.equal(await picked.loads(), 'navigate');
        await picked.page.focus('#last');
        await picked.page.waitForFunction(() => !document.querySelector('skiffle-toggle'));
        // Nobody was told, so there's nothing to wait for
        const alone = await start('');
        await alone.page.keyboard.press('g');
        await change(alone.page, '');
        await alone.page.waitForTimeout(3500);
        assert.equal(await alone.loads(), 'navigate');
        assert.equal(await alone.page.locator('skiffle-toggle .note').isVisible(), false);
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
