#!/usr/bin/env node
/*
 * Waits for the user to pick an option on the page, so they don't have to come back and say so.
 *
 *     node wait.mjs                          prints a new address, for the toggle's tell attribute
 *     node wait.mjs <address> <name> [...]   waits for the toggles with those names, then prints what happened and ends
 *     node wait.mjs <address> [<name> ...] --picked <name>=<number> [...]
 *                                            while building a pick, also ends if it's undone or changed
 *
 * It ends a second after every toggle is ticked, or 5 after M asks for more. When only some are ticked, it gives the others 20.
 * The toggle keeps trying until something is listening, so a tick from before this started still arrives.
 * A screenshot sent with M is saved in a temporary folder, and its path printed.
 * It only listens on this computer, and the address has a random part, so other sites can't send it anything.
 */
import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ALL_TICKED = 1000, SOME_TICKED = 20000, ASKED = 5000, LIMIT = 7 * 24 * 3600 * 1000, BIGGEST = 20000000;
const SCREENSHOT = /^data:image\/jpeg;base64,[\w+/]+=*$/;
const [address, ...rest] = process.argv.slice(2);
const split = rest.includes('--picked') ? rest.indexOf('--picked') : rest.length;
const names = rest.slice(0, split);
// The options being built, by toggle
const building = new Map(rest.slice(split + 1).map((pick) => [pick.slice(0, pick.lastIndexOf('=')), Number(pick.slice(pick.lastIndexOf('=') + 1))]));

if (!address) {
    const server = createServer().listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        server.close(() => console.log(`http://127.0.0.1:${port}/${randomBytes(12).toString('hex')}`));
    });
} else {
    const [, port, path] = address.match(/^http:\/\/127\.0\.0\.1:(\d+)(\/[0-9a-f]{24})$/) ?? [];
    if (!port || !(names.length || building.size) || [...building].some(([name, option]) => !name || !(option >= 1))) {
        console.error('Give the address this printed, then the name of each toggle: node wait.mjs http://127.0.0.1:… card');
        process.exit(1);
    }
    wait(Number(port), path);
}

function wait(port, path) {
    const toggles = new Map();
    let timer;

    const server = createServer((request, response) => {
        response.setHeader('Access-Control-Allow-Origin', '*');
        if (request.method !== 'POST' || request.url !== path) return response.writeHead(404).end();
        let body = '';
        request.setEncoding('utf8');
        request.on('data', (chunk) => {
            body += chunk;
            if (body.length > BIGGEST) request.destroy();
        });
        request.on('end', () => {
            const toggle = read(body);
            response.writeHead(toggle ? 204 : 400).end();
            // Requests can arrive out of order
            if (!toggle || !(names.includes(toggle.name) || building.has(toggle.name)) || toggle.at < toggles.get(toggle.name)?.at) return;
            // The same request again, from a tab that no longer has its screenshot
            const before = toggles.get(toggle.name)?.more;
            if (toggle.more && toggle.more.at === before?.at) toggle.more.screenshot ??= before.screenshot;
            toggles.set(toggle.name, toggle);
            clearTimeout(timer);
            const ticked = names.filter((name) => toggles.get(name)?.picked).length;
            const asked = names.some((name) => toggles.get(name)?.more);
            const changed = [...building.keys()].some(isChanged);
            const delay = changed || (ticked && ticked === names.length) ? ALL_TICKED : ticked ? SOME_TICKED : asked ? ASKED : null;
            if (delay) timer = setTimeout(finish, delay);
        });
    });

    /** Loading the page again repeats the pick, which changes nothing */
    function isChanged(name) {
        return toggles.has(name) && toggles.get(name).picked !== building.get(name);
    }

    function finish() {
        for (const name of building.keys()) {
            const { picked, more } = toggles.get(name) ?? {};
            console.log(`${name}: ${!isChanged(name) ? 'still picked' : picked || more ? `pick undone, then ${describe(toggles.get(name))}` : 'pick undone, so the options are back on the page'}`);
        }
        for (const name of names) console.log(`${name}: ${describe(toggles.get(name))}`);
        process.exit(0);
    }

    server.on('error', (error) => {
        console.error(error.code === 'EADDRINUSE' ? 'Something is already waiting on that address.' : error.message);
        process.exit(1);
    });
    server.listen(port, '127.0.0.1');

    setTimeout(() => {
        console.log('Nothing picked in a week, so no longer waiting.');
        process.exit(0);
    }, LIMIT);
    // Whatever started it has gone, so nobody is left to tell
    const parent = process.ppid;
    setInterval(() => { if (process.ppid !== parent) process.exit(1); }, 5000);
}

/** What the toggle sent, or null if it isn't right */
function read(body) {
    try {
        const { name, labels, picked, rejected, more, at } = JSON.parse(body);
        const isOption = (option) => Number.isInteger(option) && option >= 1 && option <= labels.length;
        const right = typeof name === 'string' && Array.isArray(labels) && Number.isFinite(at) && (picked === null || isOption(picked))
            && rejected.every(isOption) && (more === null || (isOption(more.option) && typeof more.comment === 'string'
                && (more.screenshot === undefined || (typeof more.screenshot === 'string' && SCREENSHOT.test(more.screenshot)))));
        return right ? { name, labels, picked, rejected, more, at } : null;
    } catch { return null; }
}

function describe(toggle) {
    if (!toggle) return 'nothing picked yet';
    const { labels, picked, rejected, more } = toggle;
    const option = (number) => `#${number} · ${labels[number - 1]}`;
    const comment = more?.comment ? `with the comment ${JSON.stringify(more.comment)}` : 'with no comment';
    const screenshot = !picked && more?.screenshot ? ` and a screenshot, ${save(more.screenshot)}` : '';
    return [
        picked ? `ticked ${option(picked)}` : more ? `asked for more like ${option(more.option)}, ${comment}${screenshot}` : 'nothing picked yet',
        rejected.length && `skipped ${rejected.map(option).join(', ')}`,
    ].filter(Boolean).join('; ');
}

function save(screenshot) {
    try {
        const file = join(mkdtempSync(join(tmpdir(), 'skiffle-')), 'screenshot.jpg');
        writeFileSync(file, Buffer.from(screenshot.slice(screenshot.indexOf(',') + 1), 'base64'));
        return file;
    } catch (error) { return `which couldn't be saved (${error.message})`; }
}
