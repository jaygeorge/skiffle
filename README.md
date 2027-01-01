# Skiffle

Skiffle is a skill for Claude Code and other coding agents. Ask for a design change, and instead of describing the ways it could look, your agent builds them all on your page. You flip through them with a small toggle in the corner, pick one, and the agent makes it permanent and clears up the rest.

You can keep refining the design without going back to the chat. When an option is close, press M and say what you'd change, such as "softer, and a bit smaller". You can drop or paste in a screenshot too, to show what you mean. The toggle steps aside while your agent builds a new set from it on the same page. Go round as many times as you like, then tick the one you want.

![A music player changing as the toggle flips through four options. Pressing M asks for a warmer one with a bigger play button, and a new set arrives to pick from](docs/skiffle.gif)

## Install

In Claude Code:

```
/plugin install skiffle --marketplace jaygeorge/skiffle
```

This needs Claude Code 2.1.275 or later.

In other agents:

```
npx skills add jaygeorge/skiffle
```

Then ask for something, such as "give me options for the card's shadow".

## Updating

In Claude Code, run this in your terminal, then restart Claude Code:

```
claude plugin update skiffle@skiffle
```

To get updates automatically, open `/plugin`, go to Marketplaces, choose skiffle and turn on auto-update.

In other agents:

```
npx skills update skiffle
```

If your project has an older copy of the toggle, your agent replaces it the next time you ask for options.

## The toggle

| Key | Button | What it does                                                       |
| --- | ------ | ------------------------------------------------------------------ |
| D   | Label  | Shows the next option                                              |
| G   | ✓      | Picks the one showing and hides the toggle                         |
| Q   | ×      | Skips the one showing                                              |
| M   |        | Asks for more like the one showing, with a comment or a screenshot |
| S   |        | Moves the keys to another toggle, when there are several           |

Your agent sees your pick and carries on by itself, and the page reloads when it's done. If you ticked the wrong one, just say so.

This needs Node, and an agent that can wait in the background, as Claude Code can. With any other, tell it once you've picked. The toggle only talks to your own computer.

The keys do nothing while you're typing, and they leave the keyboard focus where it was on your page.

## Your own shortcuts

Click the ? above the toggle, click a key, then press the one you'd rather use. Delete turns a shortcut off.

That's remembered in your browser for the site you're on. To use the same keys in every project, tell your agent, for example "use the right arrow for the next option in Skiffle", and it saves them in `~/.config/skiffle/keys.json`:

```json
{ "next": "right", "pick": "shift+p", "skip": "none" }
```

The names are `next`, `pick`, `skip`, `restore`, `more` and `switch`, and `none` turns one off.

`restore` undoes a pick, or a request for more, while your agent is still building it, and brings back everything you've skipped, in case you did either by accident. It's off until you give it a key, such as Shift+G.

## Without an agent

The toggle is one file with no dependencies, [`skiffle.js`](skills/skiffle/starter/skiffle.js), so you can use it by hand:

```html
<script src="/skiffle.js" defer></script>
<skiffle-toggle name="card" options="Current|Squarer|Rounder" keys="next=right"></skiffle-toggle>

<style>
    :root[data-option-card="2"] .card { border-radius: 0; }
    :root[data-option-card="3"] .card { border-radius: 2rem; }
</style>
```

There are versions for Vue, Blade and Antlers beside it. To try it, open `test/page.html`.

## Tests

```
npm install
npx playwright install chromium
npm test
```

## Licence

MIT. The toggle's font is [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), built into `skiffle.js` under the [SIL Open Font License](licenses/JetBrainsMono-OFL.txt).
