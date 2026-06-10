# FormFiller

A Chrome extension that fills web forms with your saved info in one click, so you stop
retyping the same name/email/phone for the 1000th time. All data is stored locally in
your browser (`chrome.storage.local`) — nothing is sent anywhere.

## Install (unpacked)

1. Open `chrome://extensions` in Chrome (or Edge/Brave).
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select this folder.
4. Pin the FormFiller icon to the toolbar.

## Set up your info

Click the FormFiller icon → **⚙ Manage** (or right-click the icon → Options).
Fill in whatever you want auto-filled — name, email, phone, address, etc. Empty
fields are ignored. You can create multiple profiles (e.g. Personal / Work).

For site-specific fields (membership numbers, partner IDs…), add a **custom field**:
give it a name, a value, and the "match words" FormFiller should look for in the
form's label (e.g. `partner number`).

## Fill a form

Three ways, all using the active profile:

- Click the FormFiller icon → **Fill this page**
- Press **Alt+Shift+F**
- Right-click the page → **Fill form with FormFiller**

Matched fields flash green. FormFiller never overwrites something already typed,
never touches password fields, and never ticks checkboxes (consent boxes are yours
to click).

## Learn mode

Met a new form with fields FormFiller doesn't know yet? Fill it manually **once**,
then click the icon → **Learn fields from this page**. It lists the values you typed
that aren't in your profile; tick the ones worth keeping and they're saved as custom
fields for next time.

## How matching works

For each text input, FormFiller reads its `autocomplete`/`name`/`id` attributes,
placeholder, `<label>`, ARIA labels, and nearby heading text, then scores it against
your fields' match words (English and French synonyms built in). The best match above
a confidence threshold gets filled. Values are set through the native setter and
`input`/`change` events are dispatched, so React/Vue forms register the fill.

## Files

- `manifest.json` — Manifest V3 config
- `content.js` — injected on demand; field detection, matching, filling, capture
- `popup.*` — toolbar popup (fill / learn)
- `options.*` — profile and field management
- `background.js` — keyboard shortcut and context menu
- `common.js` — shared field definitions and storage helpers
- `test-form.html` — local page to try it on
