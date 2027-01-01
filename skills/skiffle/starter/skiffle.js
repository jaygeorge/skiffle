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
                font: 13px/1 system-ui, sans-serif; font-size-adjust: none; font-variant-numeric: tabular-nums; letter-spacing: normal; text-align: start; text-transform: none;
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
            .label-number { flex-shrink: 0; margin-inline-start: 0.4em; }

            .mark {
                display: flex; flex-shrink: 0; align-items: center; justify-content: center; width: 34px; height: 34px;
                border-radius: 999px; background: var(--mark); color: var(--mark-text); font-size: 18px; line-height: 1;
            }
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
            /* Quiet, as most requests won't have one */
            form .add { height: 24px; margin: -4px 0 -6px; padding: 0; border-radius: 4px; background: none; color: color-mix(in srgb, currentColor 68%, transparent); font-size: 11px; }
            form .add:is(:hover, :focus-visible) { background: none; color: inherit; text-decoration: underline; text-underline-offset: 3px; }
            .more.is-dragging { outline: 2px solid; outline-offset: -1px; }
            .thumbnail { flex-shrink: 0; box-sizing: border-box; width: 52px; height: 34px; border: 1px solid #8884; border-radius: 6px; object-fit: cover; }
            .screenshot-note { flex: 1; min-width: 0; }
            form .remove { flex-shrink: 0; justify-content: center; width: 34px; padding: 0; font-size: 18px; line-height: 1; }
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
                        <button type="button" class="add"><span class="trim"></span></button>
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
        showScreenshot(image, hint = 'You can drop or paste a screenshot too') {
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
})();
