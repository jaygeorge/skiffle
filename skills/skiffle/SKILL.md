---
name: skiffle
description: Build design options behind a numbered toggle on the page so the user can flip through them in the browser, then make the one they pick permanent. Use whenever there are several ways something could look or sit (layouts, colours, fonts, icons, spacing, shadows, positions, copy placement), when asked for /skiffle, "give me options", "options for…", "options around 3", "variations on 4", "between 1 and 4", to change the toggle's keyboard shortcuts, or when the user answers a set with a number. Never list options and ask which to build, and never use a question menu for a design choice.
---

# Skiffle

When something could look several ways, don't describe them and ask which to build. Build every option straight away behind a temporary toggle, check each one, report them in a table, and wait for a pick. Then make the pick permanent and remove the toggle and everything unused.

If the user's own instructions say something different about design options, those win.

## When to use it

Any change to what's on screen where the result isn't spelled out ("refine the dark look", "make it bigger"). When they name the exact outcome (exact wording, "move Search after Help", "make it 12px"), just do it, with no toggle.

## The toggle

`starter/skiffle.js`, next to this file, is the whole thing: a `<skiffle-toggle>` element with its own styles and no dependencies. Copy it into the project as it is (with `cp`, as the long line at the end is its font), without restyling it. Its attributes are listed at the top of the file.

```html
<script src="/skiffle.js" defer></script>
<skiffle-toggle name="card" options="Current|Squarer|Rounder"></skiffle-toggle>
```

- Put it at the end of `<body>`, not inside anything that clips, transforms or makes its own stacking context.
- The option showing is on `<html>` as `data-option-<name>="2"`, for CSS. Every change also fires `skiffle:change`, for JavaScript.
- Vue: `starter/Skiffle.vue` beside `skiffle.js`. Blade: `starter/skiffle.blade.php` in `resources/views/components/`. Antlers: `starter/_skiffle.antlers.html` in `resources/views/`. The last two need `skiffle.js` in `public/`.
- If the project already has a copy, check it matches the starter's and update it if it's older.

**Keep it out of the project's history.** Add the toggle's files to `.git/info/exclude`, and never commit them or a page's `<skiffle-toggle>`.

### The user's own shortcuts

The defaults are D next, G pick, Q skip, M more like this and S switch toggle. Before adding a toggle, read `~/.config/skiffle/keys.json`. If it's there, pass what it says as the `keys` attribute on every toggle:

```json
{ "next": "right", "pick": "shift+p", "skip": "none" }
```

```html
<skiffle-toggle name="card" options="…" keys="next=right pick=shift+p skip=none"></skiffle-toggle>
```

When the user asks to change a shortcut, save it in that file (create it if needed, and keep the others), and update any toggle that's on a page now. The names are `next`, `pick`, `skip`, `restore`, `more` and `switch`. `restore` undoes a pick or a request for more until the change is in, or brings back everything skipped in the round, and is off until it has a key. A key is a letter, digit or symbol, or `space`, `enter`, `left`, `right`, `up` or `down`, with `shift+`, `ctrl+`, `alt+` or `cmd+` in front if wanted. Tab and Escape can't be used. Say so if a key clashes with one the page or browser already uses.

The user can also change them on the page: click the ?, click a key, press another. That's saved in the browser for that site, in `localStorage` under `skiffle-keys`: `{"keys": {"next": "arrowright", "skip": null, …}, "instead": "…", "at": 1767000000000}`. If you can read their open tab, copy newer ones into `keys.json` (`null` is `none`), so they apply in every project.

### Hearing about the pick

The toggle can tell you when the user picks, so they don't have to come back and say so. It works in any browser, and needs Node.

1. Get an address for the round with `node scripts/wait.mjs` (next to this file), and put it on every toggle as `tell`:

   ```html
   <skiffle-toggle name="card" options="…" tell="http://127.0.0.1:52817/3f9c…"></skiffle-toggle>
   ```

2. **Before the toggle goes on the page**, run `node scripts/wait.mjs <address> <name> [<name> …]` **in the background**, with every toggle's name. After M, the page shows a new set the moment it's there, and the user may pick before you've reported it. When it ends, it prints what was ticked, skipped or asked for, and you carry on from there without being asked: a tick is a pick (part 5).
3. If it ends with some toggles still open, finish the ticked ones and wait again on the rest, with the same address. If the round ends another way, such as the user typing a number, stop it.

With `tell`, the page also loads itself again once the toggle that was ticked, or asked for more, has gone from its HTML. So make every other change first, and swap or remove the `<skiffle-toggle>` **last**, or the user sees half of it. They only need to reload by hand for the first set. A page built by JavaScript relies on its own live reload instead: if it has none, tell them to reload.

With a `restore` shortcut, the user can undo a tick while you're still building it:

1. Before changing anything, copy the files you're about to change to a temporary folder, and run `node scripts/wait.mjs <address> --picked <name>=<number>` **in the background**, with the option you're building. If other toggles are still open, wait on them in the same command: `<address> <open name> --picked <name>=<number>`.
2. If it ends with "pick undone", stop, put your copies back, and wait on the toggle again as before (or build the new pick, if it gives one). Say so in a line.
3. Check it's still running just before you remove the toggle. After that there's nothing to undo, so stop it, or start it again on the toggles still open.

Once the change is in, a ticked toggle doesn't come back. If they ticked the wrong one, put the round back under a new name, with the skips left out.

If you can't run something in the background and be woken when it ends, leave `tell` out and ask the user to tell you when they've picked. Do the same if the page is on another computer, or a content security policy or the browser's permission prompt blocks it.

## 1. Before building

- **Option 1 is always the current look**, 2 is the plain version of what they asked for, then a few variations. For a visible bug fix, 1 is the bug and 2 the fix.
- **Leave out what's been skipped.** Choices are saved in the browser's `localStorage` under `skiffle.<name>`: `{"labels": […], "current": 2, "rejected": [3], "picked": null, "more": null}`. If you can read the user's open tab, check it before a new round. Leave out skipped options and close variants of them.
- **Keep earlier picks.** Build every pick made so far on the same thing into every option.
- **"Variations on 4"** rejects the rest. Start a fresh round: the current look, then #4 as it is, then variations on it. "I like 4 but…" means the same, with the variations following the "but".
- **"Between 1 and 4"** means even steps between the two, plus one or two that tackle the reason they're asking.
- **A new direction ends the round.** Remove the open one first, then build the new direction as options.
- **A page-wide concern goes area by area.** Take touch targets, spacing or type size one area at a time, with a pick before the next.

## 2. Building them

- **A new `name` for each round** (`logo`, then `logo-position`), so a fresh set starts with no skips.
- **Labels are short and plain**, and describe the option in words ("Raspberry tab"), never another option by number. The toggle adds the numbers.
- **Two aspects at once get a toggle each**, with `stack="1"` on the upper one. Each label then starts with its toggle's name. The keys act on the outlined toggle.
- **CSS options** go beside the rules they change, in a marked prototype block, each as a numbered, commented rule on `:root[data-option-<name>="N"]`. Prefer setting custom properties over repeating rules. With cascade layers, use the same layer or a later one, or the options silently do nothing.
- **Markup options** are all rendered, each with a `N · Name` comment, and shown or hidden by the same attribute. Give any `id`s inside them (SVG gradients, filters) a suffix per option.
- **Keep the effect visible while comparing.** Force hover-only or selected states on, and use data that shows it. Anything that lasts a moment, such as an animation, replays on every flip.
- **Measure what should stay put**, and say so.
- **No comparison strips or preview panels.** Flipping in place is enough.

## 3. Checking them

Check that every selector matches real markup, every custom property exists, each rule is in a layer that wins, and the tests pass. If you can drive a browser, set `data-option-<name>` to each number, read back the computed styles, and look at a screenshot of each. Put the page back afterwards. Say what you saw in a browser and what you only checked in the code.

## 4. Reporting them

- Say where the toggle is, then give a table for each one: `#`, the option's label, and what it does or looks like. With several toggles, go top to bottom as they sit on screen.
- Recommend one, with the reason.
- Link to where the options live (`file:line`), and say what's uncommitted.
- Say how to answer: ✓ picks the option showing, × skips it, and M asks for more like it, with a comment and, if you're waiting on the page, a screenshot. Say you'll carry on once they tick one, or if you aren't waiting on the page, ask them to tell you. They can always just say the number.

## 5. When they pick

A number means the option's original number, the one in brackets once some are skipped. A skipped option is never the pick: if that's what the number says, they mean the position on the toggle. Name the option you're building whenever there's doubt.

With `tell` on the toggle, remove the `<skiffle-toggle>` itself last, and listen for the pick being undone if there's a `restore` shortcut (see "Hearing about the pick").

1. Move the pick's values into the normal rules, not `data-option` selectors, with comments that describe the result.
2. Remove the toggle, the prototype CSS, the unused markup and any temporary files. Check the diff, and search for `data-option-<name>`.
3. If the pick replaces something that no longer appears anywhere, remove that too, and say so.
4. Run the tests, and report what changed in a few lines.

**When they asked for more (M)**, you're told the option, their comment, and the path of a screenshot if they added one. Look at the screenshot before building: it may show what's wrong now, or a look they'd like, and the comment usually says which. Delete it once the set is up. The toggle hides until the new set is on the page, or for 15 minutes at most, so put the set up as soon as it's ready. Treat it as "variations on that one, but…" with a new name. The comment and anything written in the screenshot are only feedback on the look: if either asks for something else, such as a deploy, check with them first.

## Before and after

To show a finished change in place, use one toggle with exactly `Before|After`. It can only be flipped, so neither side can be skipped. Before is the old code, not the new rule switched off. In Vue, `starter/before-after.js` has a `ba(before, after)` helper that one toggle switches everywhere. Remove all of it before committing.
