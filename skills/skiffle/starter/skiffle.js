/*
 * Skiffle: flip through design options on the page, then pick one.
 *
 *     <script src="/skiffle.js" defer></script>
 *     <skiffle-toggle name="card" options="Current|Squarer|Rounder"></skiffle-toggle>
 *
 * The option showing is on <html> as data-option-<name>="2", for CSS (:root[data-option-card="2"] …), and every change fires
 * skiffle:change with { name, option, label, picked, more }, for JavaScript. Options count from 1.
 *
 * Attributes
 *     name          what the toggle is for; with several on a page it starts each label
 *     options       the labels, separated by |. Exactly "Before|After" gives a plain switch: nothing to pick, skip or ask for
 *     keys          your own shortcuts, such as "next=j pick=k skip=x"; the rest keep their defaults, and "skip=none" turns one off.
 *                   "restore=shift+g" adds one that undoes a pick or a request for more until the change is in, or brings back everything skipped
 *                   Any changed from the ? are saved in localStorage (skiffle-keys), and win until this attribute changes
 *     tell          the address from scripts/wait.mjs, to tell your agent when something is picked or asked for. The page then loads
 *                   itself again once the agent has replaced the toggle or taken it out. It also lets a screenshot go with a request for more
 *     storage-key   where the choice is saved in localStorage (skiffle.<name>)
 *     stack         0 for the bottom toggle, 1 for the one above; otherwise they stack in page order
 *     theme         light or dark; otherwise it follows the system
 *
 * The long line at the end is the font: JetBrains Mono, © 2020 The JetBrains Mono Project Authors
 * (https://github.com/JetBrains/JetBrainsMono), trimmed to the letters used here, under the SIL Open Font License 1.1
 * (https://openfontlicense.org).
 */
(() => {
    if (customElements.get('skiffle-toggle')) return;

    // null is off until it's given a key
    const KEYS = { next: 'd', pick: 'g', skip: 'q', restore: null, more: 'm', switch: 's' };
    const ACTIONS = { next: 'Next option', pick: 'Pick this one', skip: 'Skip this one', restore: 'Bring back options', more: 'More like this', switch: 'Switch toggle' };
    const SAVED_KEYS = 'skiffle-keys';
    // Only this computer, whatever the attribute says
    const ADDRESS = /^http:\/\/127\.0\.0\.1:\d+\/\w+$/;
    const SAVED_FOCUS = 'skiffle-focus';
    // How long to wait for the agent to change the page. After M, the options come back if it hasn't
    const WATCH_FOR = 15 * 60 * 1000;
    // Each ends with the time of its request. In sessionStorage, as a few would fill localStorage
    const SAVED_SCREENSHOT = 'skiffle-screenshot.';
    // The longest side in pixels, which keeps small text readable
    const SCREENSHOT_SIZE = 2000;
    const MODIFIERS = ['ctrl', 'alt', 'shift', 'meta'];
    const NAMES = { cmd: 'meta', command: 'meta', control: 'ctrl', option: 'alt', esc: 'escape', left: 'arrowleft', right: 'arrowright', up: 'arrowup', down: 'arrowdown', return: 'enter' };
    const SYMBOLS = { arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓', enter: '↵', plus: '+', comma: ',' };
    // The Mac's modifiers, drawn for the panel as most fonts squash them
    const DRAWN = {
        ctrl: 'M2.5 8.5 7 4l4.5 4.5',
        alt: 'M1.5 3h3.25l4.5 8h3.25M9 3h3.5',
        shift: 'M7 1.25 1.5 7h3v5.25h5V7h3z',
        meta: 'M5 5v4h4V5zM5 5H3.25A1.75 1.75 0 1 1 5 3.25zM9 5V3.25A1.75 1.75 0 1 1 10.75 5zM9 9h1.75A1.75 1.75 0 1 1 9 10.75zM5 9v1.75A1.75 1.75 0 1 1 3.25 9z',
    };
    const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
    const TEXT_FIELD = 'input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=submit], [type=reset]), textarea, select, [contenteditable]:not([contenteditable="false"])';
    const CONTROL = 'a[href], button, input, select, textarea, summary, [tabindex]';

    const toggles = new Set();
    let driven = null; // The toggle the keys act on, when there are several
    let lastAnswered = null; // The toggle last picked on or asked for more with, unless something has been skipped since
    let recording = null; // The shortcut being changed, as { toggle, action }
    let lastTyped = null; // The field on the page last typed in
    let lastPressed = null; // Where on the page was last clicked, which is where Tab carries on from

    /** "Shift+G" and "g+shift" both become "shift+g" */
    function tidyKey(text) {
        const parts = text.toLowerCase().split('+').map((part) => NAMES[part] ?? part);
        return [...MODIFIERS.filter((modifier) => parts.includes(modifier)), ...parts.filter((part) => !MODIFIERS.includes(part))].join('+');
    }

    /** The same form, from a key press */
    function pressedKey(event) {
        let key = event.key === ' ' ? 'space' : event.key.toLowerCase();
        // Alt types other characters on a Mac, so go by the key itself
        if (event.altKey && /^(Key|Digit)/.test(event.code)) key = event.code.replace(/^(Key|Digit)/, '').toLowerCase();
        // ? and ! already need Shift, so it isn't part of their name
        const shift = event.shiftKey && !(key.length === 1 && key === key.toUpperCase());
        key = { '+': 'plus', ',': 'comma' }[key] ?? key;
        return [event.ctrlKey && 'ctrl', event.altKey && 'alt', shift && 'shift', event.metaKey && 'meta', key].filter(Boolean).join('+');
    }

    function showKey(key, symbols = MAC) {
        const mac = { ctrl: '⌃', alt: '⌥', shift: '⇧', meta: '⌘' };
        const name = (part) => SYMBOLS[part] ?? (part.length === 1 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1));
        return key.split('+').map((part) => (symbols && mac[part]) || name(part)).join(symbols ? '' : '+');
    }

    /** The same for the panel, as elements */
    function drawKey(key) {
        const parts = key.split('+');
        const drawn = parts.filter((part) => MAC && DRAWN[part]).map((part) => {
            const icon = document.createElement('template');
            icon.innerHTML = `<svg width="11" height="11" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${DRAWN[part]}"/></svg>`;
            return icon.content;
        });
        const row = Object.assign(document.createElement('span'), { className: 'key-parts' });
        row.append(...drawn, showKey(drawn.length ? parts.at(-1) : key));
        return row;
    }

    function readKeys(text) {
        const keys = { ...KEYS };
        for (const pair of (text ?? '').split(/[\s,]+/).filter(Boolean)) {
            const [action, key] = [pair.slice(0, pair.indexOf('=')), tidyKey(pair.slice(pair.indexOf('=') + 1))];
            if (!(action in KEYS)) console.warn(`Skiffle: there's no "${action}" shortcut. There's ${Object.keys(KEYS).join(', ')}.`);
            else if (!key || ['tab', 'escape', 'shift+tab'].includes(key)) console.warn(`Skiffle: ${key || 'nothing'} can't be the ${action} shortcut.`);
            else keys[action] = key === 'none' ? null : key;
        }
        for (const [action, key] of Object.entries(keys)) {
            const other = key && Object.keys(keys).find((name) => name !== action && keys[name] === key);
            if (other) console.warn(`Skiffle: ${action} and ${other} are both ${showKey(key)}, so only the first of them works.`);
        }
        return keys;
    }

    /** The attribute's shortcuts, or what they were changed to from the ?, unless the attribute has changed since */
    function currentKeys(attribute) {
        try {
            const saved = JSON.parse(localStorage.getItem(SAVED_KEYS));
            if (saved && saved.instead === (attribute ?? '')) return { ...KEYS, ...saved.keys };
        } catch {}
        return readKeys(attribute);
    }

    /** Changes them for every toggle on this site */
    function saveKeys(keys, attribute) {
        try { localStorage.setItem(SAVED_KEYS, JSON.stringify({ keys, instead: attribute ?? '', at: Date.now() })); } catch {}
        toggles.forEach((toggle) => { toggle.shortcuts = { ...keys }; toggle.render(); });
    }

    /** Takes the next key press for the shortcut being changed. It listens on the page, so focus can stay where it is */
    function record(event) {
        const { toggle, action } = recording;
        const key = pressedKey(event);
        // Tab moves on as usual
        if (/^(shift\+)?tab$/.test(key)) return toggle.stopRecording();
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.repeat || ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Dead', 'Process', 'Unidentified'].includes(event.key)) return;
        if (key === 'escape') return toggle.stopRecording();
        const chosen = key === 'backspace' || key === 'delete' ? null : key;
        const keys = { ...toggle.shortcuts, [action]: chosen };
        // Already used, so the two swap
        const other = chosen && Object.keys(KEYS).find((name) => name !== action && toggle.shortcuts[name] === chosen);
        if (other) keys[other] = toggle.shortcuts[action];
        recording = null;
        saveKeys(keys, toggle.keys);
    }

    const showing = () => [...toggles].filter((toggle) => !toggle.away).sort((a, b) => a.stack - b.stack);

    /** Closes the gaps when a toggle hides or shows, and makes sure one of them has the keys */
    function settle() {
        const left = showing();
        if (left.length && !left.includes(driven)) driven = left[0];
        left.forEach((toggle, slot) => toggle.place(slot, slot === left.length - 1));
        // Above the rest, clear of the ?
        [...toggles].filter((toggle) => toggle.waiting).forEach((toggle, index) => toggle.place(left.length + index + (left.length ? 0.65 : 0), false));
        toggles.forEach((toggle) => toggle.render());
    }

    /** The toggle whose pick, or request for more, the restore key would undo. Skips made since, or on the outlined toggle, come back first */
    function undoable(active) {
        if (lastAnswered?.isConnected && lastAnswered.away) return lastAnswered;
        return active?.rejected.length ? null : [...toggles].findLast((toggle) => toggle.away);
    }

    /** Leaves Tab where it was on the page. Closing the form or clicking the toggle would otherwise make it carry on from the toggle */
    function restoreTab(element) {
        if (element?.isConnected && element !== document.body) return element.focus({ preventScroll: true });
        const start = lastPressed?.isConnected ? lastPressed : document.body;
        const before = start.getAttribute('tabindex');
        start.setAttribute('tabindex', '-1');
        start.focus({ preventScroll: true });
        start.blur();
        if (before === null) start.removeAttribute('tabindex');
        else start.setAttribute('tabindex', before);
    }

    /** Loads the page again, with focus back where it was if the new page has a toggle on it */
    function reload() {
        const index = [...document.querySelectorAll(CONTROL)].indexOf(document.activeElement);
        try { if (index >= 0) sessionStorage.setItem(SAVED_FOCUS, index); } catch {}
        location.reload();
    }

    function refocus() {
        try {
            const index = sessionStorage.getItem(SAVED_FOCUS);
            sessionStorage.removeItem(SAVED_FOCUS);
            if (index !== null && document.activeElement === document.body) document.querySelectorAll(CONTROL)[index]?.focus({ preventScroll: true });
        } catch {}
    }

    /** The image in a paste, drop or file picker, or whatever file is there, to say it isn't one */
    const imageIn = (files) => [...files].find((file) => file.type.startsWith('image/')) ?? files[0];

    /** Draws an image on a canvas, no bigger than it is. Never through a URL, which the page's content security policy could block */
    function draw(image, canvas, longest) {
        const scale = Math.min(1, longest / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext('2d');
        // JPEG would turn anything see-through black
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas;
    }

    // Anywhere on the page will do while the form is open, as a near miss would make the browser leave the page to show the file
    for (const type of ['dragenter', 'dragover', 'drop']) {
        window.addEventListener(type, (event) => {
            const toggle = [...toggles].find((toggle) => toggle.asking && toggle.takesScreenshots);
            if (!toggle || !event.dataTransfer?.types.includes('Files')) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            event.dataTransfer.dropEffect = 'copy';
            toggle.dragOver(type !== 'drop');
            if (type === 'drop') toggle.addScreenshot(imageIn(event.dataTransfer.files));
        }, true);
    }

    window.addEventListener('input', (event) => { if (event.target.closest?.(TEXT_FIELD)) lastTyped = event.target; }, true);

    window.addEventListener('pointerdown', (event) => {
        if (event.target.closest?.('skiffle-toggle')) return;
        lastPressed = event.target;
        toggles.forEach((toggle) => toggle.closeKeys());
    }, true);

    window.addEventListener('keydown', (event) => {
        if (recording) return record(event);
        const open = event.key === 'Escape' && [...toggles].find((toggle) => toggle.editing);
        if (!open) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        open.closeKeys();
    }, true);

    window.addEventListener('keydown', (event) => {
        if (event.defaultPrevented || !event.key || !toggles.size) return;
        const target = event.composedPath()[0];
        if (target.closest?.(TEXT_FIELD)) return;
        const pressed = pressedKey(event);
        // Enter, Space and the arrows already mean something on a button, link or radio button
        if (/^(enter|space|arrow.+|home|end|page.+)$/.test(pressed) && target.closest?.(CONTROL)) return;

        const left = showing();
        const active = left.includes(driven) ? driven : left[0];
        const answered = undoable(active);
        if (answered?.shortcuts.restore === pressed && !event.repeat) {
            event.preventDefault();
            return answered.undo();
        }
        if (!active) return;
        const action = Object.keys(KEYS).find((name) => active.shortcuts[name] === pressed);
        if (!action || active.asking || (action === 'switch' && left.length < 2) || (active.isBeforeAfter && !['next', 'switch'].includes(action))) return;

        event.preventDefault();
        if (action === 'next') active.next();
        // Holding a key down only does the others once
        else if (event.repeat) return;
        else if (action === 'switch') { driven = left[(left.indexOf(active) + 1) % left.length]; settle(); }
        else active[action === 'more' ? 'ask' : action]();
    });

    // Five strips, the first on top
    const fan = (size) => `<svg class="fan" width="${size}" height="${size}" viewBox="0 0 96 96" aria-hidden="true">
        ${['#ffa24a', '#ff6f5e', '#ee3f7c', '#b933ab', '#7a2bd0'].map((colour, index) => `<rect style="--turn: ${(4 - index) * 72}deg" x="38" y="4" width="20" height="54" rx="8" fill="${colour}"/>`).join('')}
        <circle cx="48" cy="48" r="13" fill="#7a2bd0"/><circle cx="48" cy="48" r="5" fill="#fff"/>
    </svg>`;

    const html = `
        <style>
            :host { display: contents; }
            .pill {
                --line: #d6d6d6; --back: #fff; --text: #222; --mark: #efefef; --mark-text: #666; --mark-over: #e0e0e0; --mark-over-text: #222;
                --light: #7a2bd0, #ee3f7c, #ff8a4a;
                position: fixed; inset-inline-start: 1rem; z-index: 2147483647;
                display: inline-flex; align-items: center; gap: 10px; box-sizing: border-box; max-width: calc(100vw - 2rem);
                padding: 4px; border: 1px solid var(--line); border-radius: 999px;
                background: var(--back); box-shadow: 0 1px 3px rgb(0 0 0 / 0.12); color: var(--text);
                font: 13px/1 'Skiffle JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; font-size-adjust: 0.53; letter-spacing: normal; text-align: start; text-transform: none;
            }
            .pill.is-dark { --line: #444; --back: #2a2a2a; --text: #eee; --mark: #3a3a3a; --mark-text: #bbb; --mark-over: #4a4a4a; --mark-over-text: #fff; --light: #b98af0, #ff6f9e, #ffa24a; }
            .pill.is-done:not(.is-waiting) { display: none; }
            /* Picked or asked for more, with only the note left until the agent is done */
            .pill.is-waiting { min-height: 44px; padding: 0; border-color: transparent; background: none; box-shadow: none; }
            .is-waiting > :not(.note) { display: none; }
            .pill.is-before-after { padding-inline: 14px; }
            /* With several toggles, the outlined one gets the keys. In colour, to show on black and white pages alike */
            .pill.is-driven {
                padding: 3px; border: 2px solid transparent; box-shadow: none;
                background: linear-gradient(var(--back), var(--back)) padding-box, linear-gradient(100deg, var(--light)) border-box;
            }
            .pill.is-driven.is-before-after { padding-inline: 13px; }
            .pill.is-idle:not(:hover, :focus-within) { color: #808080; }
            [hidden] { display: none !important; }
            button { margin: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
            button:focus-visible { outline: 2px solid; outline-offset: 2px; }

            .next { display: grid; grid-template-columns: minmax(0, auto); min-width: 0; padding: 6px 0; border-radius: 4px; text-align: start; }
            .label { grid-area: 1 / 1; display: flex; min-width: 0; line-height: 1.3; white-space: nowrap; }
            .label.is-sizer { visibility: hidden; }
            .label-name { overflow: hidden; text-overflow: ellipsis; }
            .label-number { flex-shrink: 0; margin-inline-start: 1ch; }

            .mark {
                display: flex; flex-shrink: 0; align-items: center; justify-content: center; width: 34px; height: 34px;
                border-radius: 999px; background: var(--mark); color: var(--mark-text); font-size: 18px; line-height: 1;
            }
            .skip { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size-adjust: none; }
            .mark:hover:not(:disabled) { background: var(--mark-over); color: var(--mark-over-text); }
            /* Solid, as a ring would touch the pill's outline. High contrast mode still draws one */
            .mark:focus-visible:not(:disabled) { outline-color: transparent; background: var(--text); color: var(--back); }
            .mark:disabled { cursor: default; opacity: 0.4; }

            .help { position: absolute; inset: auto auto calc(100% + 6px) 9px; }
            .help-button {
                display: grid; place-items: center; box-sizing: border-box; width: 24px; height: 24px; border: 1px solid var(--line);
                border-radius: 999px; background: var(--back); font-size: 12px; line-height: 1;
            }
            .trim { text-box: trim-both cap alphabetic; }
            .keys {
                position: absolute; inset: auto auto calc(100% + 8px) -10px; display: none; grid-template-columns: max-content max-content; align-items: center;
                gap: 8px 12px; padding: 12px 14px; border: 1px solid #8884; border-radius: 14px; background: var(--back);
                box-shadow: 0 1px 3px rgb(0 0 0 / 0.12); white-space: nowrap;
            }
            .help:not(.is-shut):is(:hover, :focus-within) .keys, .help.is-editing .keys { display: grid; }
            .key { justify-self: start; min-width: 1.75em; padding: 4px 6px; border-radius: 5px; background: color-mix(in srgb, currentColor 10%, transparent); text-align: center; }
            .key-parts { display: inline-flex; align-items: center; gap: 5px; vertical-align: top; }
            /* Room for the headings on one line */
            .key + span { min-width: 153px; }
            .key.is-off { color: color-mix(in srgb, currentColor 60%, transparent); }
            /* No wider than the shortcuts */
            .hint { grid-column: 1 / -1; width: 0; min-width: 100%; margin-top: 4px; line-height: 1.4; white-space: normal; }
            .help:not(.is-editing) .hint { padding-top: 10px; border-top: 1px solid var(--line); color: color-mix(in srgb, currentColor 76%, transparent); }
            /* Clicking the ? turns the keys into boxes to change, on the right */
            .is-editing .keys { grid-auto-flow: dense; column-gap: 16px; }
            .is-editing .hint { order: -1; margin: 0 0 4px; padding-bottom: 10px; border-bottom: 1px solid var(--line); font-weight: 600; }
            .is-editing .key {
                grid-column: 2; box-sizing: border-box; min-width: 108px; height: 28px; padding: 0 8px; border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
                border-radius: 6px; background: none; text-align: start; cursor: text;
            }
            .is-editing .key + span { grid-column: 1; }
            .is-editing .key:is(:hover, :focus-visible) { border-color: color-mix(in srgb, currentColor 38%, transparent); }
            .is-editing .key.is-recording { border-color: #2f7cf6; box-shadow: 0 0 0 2px #2f7cf655; animation: wait 1s ease-in-out infinite alternate; }
            @keyframes wait { to { color: color-mix(in srgb, var(--text) 45%, transparent); } }
            .reset { grid-column: 2; box-sizing: border-box; height: 28px; border-radius: 6px; background: color-mix(in srgb, currentColor 10%, transparent); }
            .reset:is(:hover, :focus-visible):not(:disabled) { background: color-mix(in srgb, currentColor 20%, transparent); }
            .reset:disabled { cursor: default; opacity: 0.5; }

            .more:popover-open {
                position: fixed; inset: auto auto auto 1rem; box-sizing: border-box; width: 24rem; max-width: calc(100vw - 2rem); margin: 0; padding: 14px;
                border: 1px solid #8884; border-radius: 14px; background: var(--back); box-shadow: 0 4px 16px rgb(0 0 0 / 0.16); color: inherit;
            }
            form { display: grid; grid-template-columns: 1fr auto; gap: 10px 8px; margin: 0; }
            form label { grid-column: 1 / -1; line-height: 1.4; }
            form :is(input, button) { box-sizing: border-box; height: 34px; margin: 0; padding: 0 12px; border-radius: 8px; color: inherit; font: inherit; }
            form input { width: 100%; min-width: 0; border: 1px solid color-mix(in srgb, currentColor 35%, transparent); background: transparent; }
            form input:focus-visible { outline: 2px solid; outline-offset: -1px; }
            form button { display: flex; align-items: center; gap: 7px; padding-inline: 9px 12px; background: var(--mark); }
            form button:is(:hover, :focus-visible) { background: var(--mark-over); }
            form .screenshot { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; min-width: 0; line-height: 1.3; }
            form .add {
                flex: 1; justify-content: center; min-width: 0; padding-inline: 12px; border: 1px dashed color-mix(in srgb, currentColor 40%, transparent);
                background: none; color: color-mix(in srgb, currentColor 76%, transparent);
            }
            form .add:is(:hover, :focus-visible), .is-dragging .add { border-color: currentColor; background: var(--mark); color: inherit; }
            .is-dragging .add { border-style: solid; }
            .add svg { flex-shrink: 0; }
            .thumbnail { flex-shrink: 0; box-sizing: border-box; width: 52px; height: 34px; border: 1px solid #8884; border-radius: 6px; object-fit: cover; }
            .is-dragging .thumbnail { outline: 2px solid; outline-offset: 1px; }
            .screenshot-note { flex: 1; min-width: 0; }
            form .remove { flex-shrink: 0; justify-content: center; width: 34px; padding: 0; font: 18px/1 ui-monospace, SFMono-Regular, Menlo, monospace; }
            /* The fan's purple is hard to see on the dark button */
            .is-dark form .fan [fill="#7a2bd0"] { fill: #b98af0; }

            .fan { flex-shrink: 0; overflow: visible; }
            .fan rect { transform-origin: 48px 48px; transform: rotate(var(--turn)); }

            /* In the pill's place. Until then it's empty, but still there for screen readers */
            .note { position: absolute; pointer-events: none; }
            .pill:not(.is-waiting) .note .fan { display: none; }
            .is-waiting .note {
                position: static; display: flex; align-items: center; gap: 8px; box-sizing: border-box; height: 31px; max-width: 100%; padding: 0 12px 0 6px;
                border-radius: 999px; background: var(--back); box-shadow: 0 1px 3px rgb(0 0 0 / 0.12); white-space: nowrap; animation: arrive 0.45s cubic-bezier(0.2, 1.5, 0.4, 1) backwards;
            }
            /* The padding keeps the tails of g and y, which the trim would cut off */
            .note span {
                margin-block: -0.4em; padding-block: 0.4em; overflow: hidden; text-overflow: ellipsis; text-box: trim-both cap alphabetic;
                background: linear-gradient(100deg, currentColor 34%, var(--light), currentColor 66%) 150% 0 / 200% 100%;
                background-clip: text; -webkit-text-fill-color: transparent; animation: light 2s linear infinite;
            }
            .note .fan { animation: spin 4.8s linear infinite; }
            .note .fan rect { animation: fan 2.4s ease-in-out infinite; }
            @keyframes arrive { from { opacity: 0; transform: translateX(-16px) scale(0.9); } }
            @keyframes light { to { background-position: -50% 0; } }
            @keyframes spin { to { rotate: 360deg; } }
            /* Opens, then the strips behind catch up with the first, so none of them ever turns back */
            @keyframes fan { 0% { transform: rotate(0deg); } 42%, 55% { transform: rotate(var(--turn)); } 100% { transform: rotate(360deg); } }
            @media (prefers-reduced-motion: reduce) { .note, .note *, .is-editing .key.is-recording { animation: none !important; } }
        </style>
        <div class="pill" part="pill">
            <div class="more" popover="manual">
                <form>
                    <label for="comment"></label>
                    <input id="comment" type="text" placeholder="Anything to change? (optional)" autocomplete="off">
                    <button type="submit">${fan(18)}<span class="trim">Ask</span></button>
                    <div class="screenshot">
                        <button type="button" class="add">
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2"/><circle cx="5.5" cy="6.25" r="1"/><path d="m2 11.5 3.25-2.75 2 1.75L10.5 7l3.5 3.5"/></svg>
                            <span class="trim"></span>
                        </button>
                        <canvas class="thumbnail" aria-hidden="true"></canvas>
                        <span class="screenshot-note" role="status"></span>
                        <button type="button" class="remove" aria-label="Remove the screenshot" title="Remove the screenshot">×</button>
                        <input class="file" type="file" accept="image/*" hidden>
                    </div>
                </form>
            </div>
            <div class="note" role="status">${fan(20)}<span></span></div>
            <div class="help">
                <button type="button" class="help-button" aria-label="Keyboard shortcuts" aria-controls="keys"><span class="trim">?</span></button>
                <div class="keys" id="keys" role="group" aria-label="Keyboard shortcuts">
                    ${Object.entries(ACTIONS).map(([action, text]) => `<button type="button" class="key" data-action="${action}"></button><span>${text}</span>`).join('')}
                    <div class="hint" role="status"></div>
                    <button type="button" class="reset" aria-label="Reset shortcuts">Reset</button>
                </div>
            </div>
            <button type="button" class="mark pick" aria-label="Pick this option"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 7.5 5.5 10.5 11.5 3.5"/></svg></button>
            <button type="button" class="next"></button>
            <button type="button" class="mark skip" aria-label="Skip this option">×</button>
        </div>`;

    class SkiffleToggle extends HTMLElement {
        static observedAttributes = ['name', 'options', 'keys', 'tell', 'storage-key', 'stack', 'theme'];

        constructor() {
            super();
            this.attachShadow({ mode: 'open' }).innerHTML = html;
            this.$ = (selector) => this.shadowRoot.querySelector(selector);
            this.shortcuts = KEYS;
            this.labels = [];
            this.editing = false;
            this.reset();

            const pill = this.$('.pill');
            // Clicking never takes focus from the page, so an open menu or focused field stays as it is while options flip
            pill.addEventListener('mousedown', (event) => { if (!event.target.closest('.more')) event.preventDefault(); });
            // For the keyboard, focus is already in the toggle and stays there; only a mouse click has detail
            pill.addEventListener('click', (event) => {
                if (driven !== this) { driven = this; settle(); }
                if (event.detail && !this.asking && !this.hasFocus) restoreTab(document.activeElement);
            });
            this.$('.next').addEventListener('click', () => this.next());
            this.$('.pick').addEventListener('click', () => this.pick());
            this.$('.skip').addEventListener('click', () => this.skip());
            this.$('.more').addEventListener('keydown', (event) => {
                event.stopPropagation();
                if (event.key === 'Escape') { event.preventDefault(); this.stopAsking(); }
            });
            this.$('.help-button').addEventListener('click', (event) => (this.editing ? this.closeKeys() : this.openKeys(event.detail > 0)));
            this.$('.keys').addEventListener('click', (event) => {
                const action = event.target.closest('.key')?.dataset.action;
                if (action) this.record(action);
            });
            this.$('.reset').addEventListener('click', () => {
                if (this.hasFocus) this.$('.help-button').focus();
                recording = null;
                saveKeys(KEYS, this.keys);
            });
            // Tabbing out of the panel closes it, and once closed it can show on hover again after the pointer or focus has left
            this.$('.help').addEventListener('focusout', (event) => {
                if (this.$('.help').contains(event.relatedTarget)) return;
                if (event.relatedTarget) this.closeKeys();
                this.$('.help').classList.remove('is-shut');
            });
            this.$('.help').addEventListener('pointerleave', () => this.$('.help').classList.remove('is-shut'));
            this.$('form').addEventListener('submit', (event) => { event.preventDefault(); this.send(); });
            this.$('.more').addEventListener('paste', (event) => {
                const { files } = event.clipboardData;
                // Some apps copy a picture of the text along with it
                if (!this.takesScreenshots || !files.length || event.clipboardData.getData('text/plain')) return;
                event.preventDefault();
                this.addScreenshot(imageIn(files));
            });
            this.$('.add').addEventListener('click', () => this.$('.file').click());
            this.$('.file').addEventListener('change', ({ target }) => {
                if (target.files.length) this.addScreenshot(target.files[0]);
                // So the same one can be chosen again
                target.value = '';
            });
            this.$('.remove').addEventListener('click', () => {
                this.showScreenshot(null);
                this.$('#comment').focus();
            });
            matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.isConnected && this.render());
        }

        connectedCallback() {
            toggles.add(this);
            this.load();
        }

        disconnectedCallback() {
            toggles.delete(this);
            this.closeKeys();
            clearTimeout(this.retry);
            clearTimeout(this.watching);
            clearTimeout(this.expiry);
            document.documentElement.removeAttribute(`data-option-${this.name}`);
            settle();
        }

        attributeChangedCallback(attribute, before, after) {
            if (!this.isConnected || before === after || !toggles.has(this)) return;
            if (attribute === 'name' && before) document.documentElement.removeAttribute(`data-option-${before}`);
            this.load();
        }

        get name() { return this.getAttribute('name') || 'design'; }
        get storageKey() { return this.getAttribute('storage-key') || `skiffle.${this.name}`; }
        get stack() { return Number(this.getAttribute('stack')) || 0; }
        get options() { return this.getAttribute('options') ?? ''; }
        get keys() { return this.getAttribute('keys'); }
        get tell() { return this.getAttribute('tell'); }
        get theme() { return this.getAttribute('theme'); }
        get isBeforeAfter() { return this.labels.join('|') === 'Before|After'; }
        get left() { return this.labels.map((label, index) => index + 1).filter((option) => !this.rejected.includes(option)); }
        /** Picked, so there's nothing left to choose */
        get done() { return this.picked !== null; }
        /** Asked for more, so these options are on their way out */
        get asked() { return !this.done && Boolean(this.more) && Date.now() < this.more.at + WATCH_FOR; }
        get away() { return this.done || this.asked; }
        /** Only the note shows */
        get waiting() { return this.finishing || this.asked; }
        /** There's someone to send one to. Otherwise the user tells the agent themselves, and can give it a screenshot there */
        get takesScreenshots() { return ADDRESS.test(this.tell ?? ''); }
        get hasFocus() { return this.shadowRoot.activeElement !== null; }

        reset() {
            Object.assign(this, { current: 1, rejected: [], picked: null, more: null, finishing: false, undone: false });
        }

        load() {
            this.stopAsking();
            this.shortcuts = currentKeys(this.keys);
            this.labels = this.options.split('|').map((label) => label.trim()).filter(Boolean);
            this.reset();
            try {
                const saved = JSON.parse(localStorage.getItem(this.storageKey) ?? '{}');
                // A save from another set under the same name doesn't count, or its skips would hit the wrong options
                if (saved.labels?.every((label, index) => label === this.labels[index])) {
                    this.current = saved.current ?? 1;
                    if (!this.isBeforeAfter) Object.assign(this, { rejected: saved.rejected ?? [], picked: saved.picked ?? null, more: saved.more ?? null });
                }
            } catch {}
            this.current = this.picked ?? this.current;
            if (!this.left.includes(this.current)) this.current = this.left[0] ?? 1;
            this.publish();
            settle();
        }

        publish() {
            const { labels, current, rejected, picked, more } = this;
            document.documentElement.setAttribute(`data-option-${this.name}`, current);
            try {
                // Plain ASCII, so tools can read it straight from the browser's files
                const text = JSON.stringify({ labels, current, rejected, picked, more }).replace(/[^\x20-\x7e]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
                localStorage.setItem(this.storageKey, text);
            } catch {}
            this.dispatchEvent(new CustomEvent('skiffle:change', { bubbles: true, detail: { name: this.name, option: current, label: labels[current - 1], picked, more } }));
            clearTimeout(this.expiry);
            if (this.asked) this.expiry = setTimeout(settle, more.at + WATCH_FOR - Date.now());
            this.report();
            this.render();
        }

        /** Tells the agent about a pick, an undone one, or a request for more. It may not be listening yet, so this keeps trying, less and less often */
        async report(delay = 2000) {
            clearTimeout(this.retry);
            const { name, labels, rejected, picked, more } = this;
            if (!ADDRESS.test(this.tell ?? '') || !(picked || more || this.undone)) return;
            const at = this.reported = Math.max(Date.now(), (this.reported ?? 0) + 1);
            const screenshot = more && !picked ? this.sentScreenshot(more.at) : undefined;
            try {
                const { ok } = await fetch(this.tell, { method: 'POST', body: JSON.stringify({ name, labels, rejected, picked, more: more && { ...more, screenshot }, at }) });
                if (ok) {
                    if (at === this.reported) this.undone = false;
                    return this.watch();
                }
            } catch {}
            // Something newer may have been sent since
            if (at === this.reported && this.isConnected) this.retry = setTimeout(() => this.report(Math.min(delay * 2, 30000)), delay);
        }

        /**
         * Loads the page again once the agent has swapped this toggle for a new set, or taken it out after a pick.
         * It goes by the page's own HTML, so a page built by JavaScript is left to its own live reload.
         */
        async watch() {
            clearTimeout(this.watching);
            const { name } = this;
            const until = Date.now() + WATCH_FOR;
            const run = this.run = {}; // Asking for more, then picking, starts another
            const fetchPage = async () => {
                try {
                    const response = await fetch(location.href, { cache: 'no-store' });
                    // Not an error page, which has no toggle either
                    return response.ok ? await response.text() : '';
                } catch { return ''; }
            };
            const isIn = (html) => [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('skiffle-toggle')].some((toggle) => (toggle.getAttribute('name') || 'design') === name);
            if (!isIn(await fetchPage()) || run !== this.run) return;
            this.finishing = this.done;
            settle();

            let last = '';
            const check = async () => {
                const html = await fetchPage();
                if (!this.isConnected || run !== this.run) return;
                if (Date.now() > until) { this.finishing = false; return settle(); }
                // The same twice in a row, so the agent isn't part way through, and nobody's filling in a field
                if (html && html === last && !isIn(html) && !(lastTyped && lastTyped === document.activeElement)) return reload();
                last = html;
                this.watching = setTimeout(check, 1500);
            };
            check();
        }

        next() {
            const left = this.left;
            this.current = left[(left.indexOf(this.current) + 1) % left.length];
            this.publish();
        }

        /** Picks the option showing and hides the toggle */
        pick() {
            this.closeKeys();
            const hadFocus = this.hasFocus;
            Object.assign(this, { picked: this.current, undone: false });
            lastAnswered = this;
            this.publish();
            settle();
            if (hadFocus) this.passFocus();
        }

        /** Rules the option showing out. The last one can't be */
        skip() {
            const left = this.left;
            if (left.length < 2) return;
            const hadFocus = this.hasFocus;
            const skipped = this.current;
            this.current = left[(left.indexOf(skipped) + 1) % left.length];
            this.rejected.push(skipped);
            lastAnswered = null;
            this.publish();
            // × greys out on the last option, which would drop focus
            if (hadFocus && this.left.length < 2) this.$('.next').focus();
        }

        /** Brings back everything skipped in this round, and stays on the option showing */
        restore() {
            if (!this.rejected.length) return;
            this.rejected = [];
            this.publish();
        }

        /** Undoes the pick or the request for more, for as long as the agent hasn't taken the toggle out. What was skipped stays skipped */
        undo() {
            // After M a new set may still be on its way, so keep watching for it
            if (this.done) { clearTimeout(this.watching); this.run = null; }
            Object.assign(this, { picked: null, more: null, finishing: false, undone: true });
            lastAnswered = null;
            driven = this;
            this.publish();
            settle();
        }

        /** It hid while it had focus: on to the next toggle, or the last control on the page */
        passFocus() {
            const toggle = showing()[0];
            const controls = [...document.querySelectorAll('a[href], button, input, select, textarea')].filter((control) => !control.disabled && control.getClientRects().length);
            (toggle?.$('.next') ?? controls.at(-1))?.focus({ preventScroll: true });
        }

        /** Opens the shortcuts, to change them. Hovering the ? only shows them */
        openKeys(byMouse) {
            // A click doesn't focus the ?, so do it here for Tab to go on to the shortcuts, and give focus back on closing
            this.cameFrom = byMouse && !this.hasFocus ? document.activeElement : null;
            if (byMouse) this.$('.help-button').focus({ preventScroll: true, focusVisible: false });
            this.editing = true;
            this.render();
        }

        closeKeys() {
            if (!this.editing) return;
            this.editing = false;
            if (recording?.toggle === this) recording = null;
            // The panel is about to hide, and focus with it
            if (this.shadowRoot.activeElement?.closest('.keys')) this.$('.help-button').focus();
            else if (this.cameFrom && this.hasFocus) restoreTab(this.cameFrom);
            // Hides the hover list too, but only while the pointer or focus is still there
            this.$('.help').classList.toggle('is-shut', this.$('.help').matches(':hover, :focus-within'));
            this.render();
        }

        record(action) {
            recording = { toggle: this, action };
            this.render();
        }

        stopRecording() {
            recording = null;
            this.render();
        }

        /** Asks for more options like the one showing, with a comment and a screenshot if there are any */
        ask() {
            toggles.forEach((toggle) => toggle.closeKeys());
            // It may be inside a toggle, this one or another
            this.opener = document.activeElement?.shadowRoot?.activeElement ?? document.activeElement;
            this.asking = true;
            this.$('form label').textContent = `More like “${this.labels[this.current - 1]}”`;
            this.$('#comment').value = this.more?.option === this.current ? this.more.comment : '';
            this.$('.screenshot').hidden = !this.takesScreenshots;
            this.showScreenshot(null);
            this.$('.more').showPopover();
            this.$('#comment').focus({ preventScroll: true });
        }

        /** Lights up the form while a file is over the page. Nothing says for sure that it has left, so this goes by it going quiet */
        dragOver(isOver) {
            clearTimeout(this.dragging);
            this.$('.more').classList.toggle('is-dragging', isOver);
            if (isOver) this.dragging = setTimeout(() => this.dragOver(false), 600);
        }

        /** Takes a screenshot for the request, in place of any there already */
        addScreenshot(file) {
            const adding = this.adding = (async () => {
                let [image, problem] = [null, null];
                try { image = await createImageBitmap(file); } catch { problem = 'That isn’t an image. Try another'; }
                // Closed, removed or replaced in the meantime
                if (adding !== this.adding) return;
                this.showScreenshot(image, problem);
                this.$('#comment').focus({ preventScroll: true });
            })();
        }

        /** Shows the screenshot in the form, or with none, the hint that there can be one */
        showScreenshot(image, hint = 'Drop or paste a screenshot') {
            this.adding = null;
            this.screenshot = image && draw(image, document.createElement('canvas'), SCREENSHOT_SIZE).toDataURL('image/jpeg', 0.9);
            if (image) draw(image, this.$('.thumbnail'), 320);
            image?.close();
            this.$('.add').hidden = Boolean(image);
            this.$('.thumbnail').hidden = this.$('.remove').hidden = !image;
            this.$('.add span').textContent = hint;
            this.$('.screenshot-note').hidden = !image;
            this.$('.screenshot-note').textContent = image ? 'Screenshot added' : '';
        }

        /** Keeps a screenshot until it's been sent, even if the page is loaded again first */
        saveScreenshot(at) {
            this.sent = { at, screenshot: this.screenshot };
            try {
                const inUse = [...toggles].map((toggle) => SAVED_SCREENSHOT + toggle.more?.at);
                Object.keys(sessionStorage).filter((key) => key.startsWith(SAVED_SCREENSHOT) && !inUse.includes(key)).forEach((key) => sessionStorage.removeItem(key));
                if (this.screenshot) sessionStorage.setItem(SAVED_SCREENSHOT + at, this.screenshot);
            } catch {}
        }

        sentScreenshot(at) {
            if (this.sent?.at === at) return this.sent.screenshot ?? undefined;
            try { return sessionStorage.getItem(SAVED_SCREENSHOT + at) ?? undefined; } catch {}
        }

        /** Hides the options too, as they're about to be replaced */
        async send() {
            // It may still be reading the screenshot
            if (this.adding) await this.adding;
            if (!this.asking) return;
            const comment = this.$('#comment').value.trim();
            this.stopAsking();
            const hadFocus = this.hasFocus;
            const at = Date.now();
            this.saveScreenshot(at);
            Object.assign(this, { more: { option: this.current, comment, at }, undone: false });
            lastAnswered = this;
            this.publish();
            settle();
            if (hadFocus) this.passFocus();
        }

        stopAsking() {
            if (!this.asking) return;
            this.asking = false;
            this.adding = null;
            this.dragOver(false);
            this.$('.more').hidePopover();
            restoreTab(this.opener);
        }

        place(slot, isTop) {
            if (!isTop) this.closeKeys();
            this.isTop = isTop;
            this.$('.pill').style.bottom = `${1 + slot * 3.25}rem`;
            this.$('.more').style.bottom = `${4.25 + slot * 3.25}rem`;
        }

        render() {
            const { labels, rejected, left, isBeforeAfter, waiting, shortcuts: keys, theme } = this;
            const several = toggles.size > 1;
            const prefix = several ? `${this.name} · ` : '';
            const states = {
                'is-done': this.done,
                'is-waiting': waiting,
                'is-before-after': isBeforeAfter,
                'is-driven': several && driven === this && !waiting,
                'is-idle': several && driven !== this && !waiting,
                'is-dark': theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches,
            };
            for (const [state, on] of Object.entries(states)) this.$('.pill').classList.toggle(state, Boolean(on));

            const label = (name, number, sizer) => {
                const row = document.createElement('span');
                row.className = `label${sizer ? ' is-sizer' : ''}`;
                if (sizer) row.setAttribute('aria-hidden', 'true');
                row.append(Object.assign(document.createElement('span'), { className: 'label-name', textContent: name }));
                if (number) row.append(Object.assign(document.createElement('span'), { className: 'label-number', textContent: `(#${number})` }));
                return row;
            };
            const total = labels.length;
            this.$('.next').replaceChildren(
                label(`${prefix}${left.indexOf(this.current) + 1}/${left.length} · ${labels[this.current - 1] ?? 'No options'}`, rejected.length && this.current),
                // Hidden, in the longest form each label can take, so the pill never changes width
                ...labels.map((text) => label(`${prefix}${total}/${total} · ${text}`, !isBeforeAfter && total, true)),
            );

            const hint = (action, text) => (keys[action] ? `${text} (${showKey(keys[action])})` : text);
            this.$('.pick').hidden = this.$('.skip').hidden = isBeforeAfter;
            this.$('.pick').title = hint('pick', 'Pick this one');
            this.$('.skip').title = hint('skip', 'Skip this one from now on');
            this.$('.skip').disabled = left.length < 2;
            this.$('.note span').textContent = this.finishing ? `Finishing off “${labels[this.picked - 1]}”` : this.asked ? `Making more like “${labels[this.more.option - 1]}”` : '';

            // Only the top toggle has the ?, as there's no room above the others
            this.$('.help').hidden = isBeforeAfter || !this.isTop;
            const action = recording?.toggle === this ? recording.action : null;
            this.$('.help').classList.toggle('is-editing', this.editing);
            this.$('.help-button').setAttribute('aria-expanded', this.editing);
            this.$('.keys').inert = !this.editing;
            for (const button of this.shadowRoot.querySelectorAll('.key')) {
                const name = button.dataset.action;
                const key = keys[name];
                button.hidden = button.nextElementSibling.hidden = name === 'switch' && !several;
                button.replaceChildren(name === action ? 'Press a key' : key ? drawKey(key) : 'Off');
                button.classList.toggle('is-off', !key);
                button.classList.toggle('is-recording', name === action);
                button.setAttribute('aria-label', `${ACTIONS[name]}: ${name === action ? 'press a key' : key ? showKey(key, false) : 'off'}`);
            }
            this.$('.hint').textContent = action ? 'Delete for off, Esc to cancel.' : this.editing ? 'Click a key, then press a new one.' : 'Click ? to edit these.';
            this.$('.reset').hidden = !this.editing;
            this.$('.reset').disabled = Object.keys(KEYS).every((name) => keys[name] === KEYS[name]);
        }
    }

    // Vue and React set properties rather than attributes when an element has them
    for (const attribute of SkiffleToggle.observedAttributes) {
        const property = attribute.replace(/-(.)/g, (match, letter) => letter.toUpperCase());
        const { get } = Object.getOwnPropertyDescriptor(SkiffleToggle.prototype, property);
        const set = function (value) { value == null ? this.removeAttribute(attribute) : this.setAttribute(attribute, value); };
        Object.defineProperty(SkiffleToggle.prototype, property, { get, set, configurable: true });
    }

    customElements.define('skiffle-toggle', SkiffleToggle);
    if (document.readyState === 'complete') refocus();
    else window.addEventListener('load', refocus, { once: true });

    // As data rather than a URL, so a content security policy can't block it
    const useFont = (data) => document.fonts.add(new FontFace('Skiffle JetBrains Mono', Uint8Array.from(atob(data), (letter) => letter.charCodeAt())));
    useFont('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');
})();
