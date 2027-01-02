# 94: Unicron 2 and the bronze accent

_First step of the redesign Sean approved on 2026-11-23 and started on 2026-12-31. Builds on doc 92 (Unicron 1.1). It changes how Lockdown looks, and no flow. Decisions D1046 to D1050._

## For future agent

- **TL;DR:** Lockdown draws with Unicron 2 (`@unicron/ui` 2.35.0, `@unicron/tokens` 2.7.0). Its theme is its accent alone, Radix Bronze, 10 slots. Every gray, line, status color and count color is Unicron's. The screens still have their old layouts; they follow the approved boards in later pull requests.
- **Do not:**
  - Change the theme in one place only. `extension/src/popup/lockdown-theme.css` and `apps/desktop/src/styles/lockdown-theme.css` must be identical, and a test checks it.
  - Point `--surface-selected` at the accent again. Selection is Unicron's neutral 8% fill with the 2 px accent bar.
  - Write " // " between the parts of a line, pad a count with zeros, or set a label in capitals. Write " · ", a plain number and sentence case.
  - Use a type role Unicron retired (`display`, `display-compact`, `code-display`, `brand-wordmark`, `number-*` except `number-count`, `icon-glyph`).

## 1. The theme

| Slot | Graphite (dark) | Stone (light) |
|---|---|---|
| `primary-fill` | `#8A6A5E` | `#7D5E54` |
| `primary-on-fill` | `#FFFFFF` | `#FFFFFF` |
| `primary-text` | `#D4B3A5` | `#7D5E54` |
| `primary-soft` | `#A18072` at 18% | `#7D5E54` at 10% |
| `primary-display` | `#D4B3A5` | `#7D5E54` |

These are the published Figma values (`lockdown / graphite`, `lockdown / stone`), the same ones Unicron's own playground holds.

`pnpm contrast` passes with six named exceptions, down from Lockdown's 50. Two are on graphite: the focus ring over the accent wash (2.90 to 1, under 3) and body ink on that wash while hovered (Lc 89.7, under 90). Four are one case on stone: white on the main button while it is held down (Lc 74.3, under 75).

## 2. The packages

The tarballs are the ones attached to Unicron's GitHub releases, vendored at the repo root:

```
vendor/unicron/unicron-ui-2.35.0.tgz      sha256 faf7dc49ef377f3ea3cde4bd4eb06ce5b1d449d4e949060a6f60d58150f5357c
vendor/unicron/unicron-tokens-2.7.0.tgz   sha256 3bec2a4c427ab9f4ca4820c845881002b4802e387fe89954dda7d89bbb063bd1
```

`apps/desktop`, `apps/web`, `design/capture` and `extension` name them in `package.json` and in the override in `pnpm-workspace.yaml`. The lockfiles changed only in these two packages.

## 3. What changed in Lockdown's own code

| Change | Where |
|---|---|
| Selected rows take the neutral fill; the stand-in for a selected row's faint meta line is gone | `apps/desktop/src/styles/app-extension.css` |
| " // " became " · ", counts are plain, countdowns read `8s` and `4:12`, breadcrumbs keep their case | `lib/format.ts` and the screens |
| Page and item titles use `title` (20 px), or `large-title` on a phone; the closed screens use `lead`; compare codes use `number-count` in mono | the screens that named a retired role |
| The two icons Lockdown registers are Material Symbols, like the rest | `app/app-icons.ts` |
| The in-page frames: round buttons, sentence case, Unicron's field edge | `extension/static/ui.css`, `scripts/tokens-css.mjs` |

## 4. Gaps for Unicron

- Its `NOTICE` still credits IBM Carbon for the icons. They are Material Symbols since 2.0.
- `apca-w3` still brings `colorparsley` (AGPL) into every install. It runs only in `unicron-contrast` and ships in no build.
- `NavItem` has no place for a word at a row's end, so a shared vault shows the people glyph where the board writes "Shared".
- There is no compose glyph (`edit_square`), so New item wears the pencil.
- `SettingsFrame` adds no gutter beside the edge-to-edge sidebar. `app-extension.css` adds it.
- `CodeDisplay` draws time as a bar. The approved pill with the emptying ring is `components/time-pill.tsx`.
- `FieldRow` draws plain values in mono. `app-extension.css` makes them sans; mono is for secrets and codes.
- No part fades one line of text at the side. `components/fade-text.tsx` does it.
- `CrownJewelSurface` is a hard-edged, inverted block, unlike the cards around it.
- A nav mark with a count has no severity; only the dot has one. Health's badge needs the four of Count Badge, so `app-extension.css` sets them by `data-health-level` (D1059).
- `AppFrameColumn` has no bar of its own over the page, so `PageBar` draws one in the column's top room (D1060).
- The crown-jewel part writes its own name ("Crown jewel", "What crown jewel means") and takes no label; Lockdown says "Protected" and swaps the words at build time (D1066).

## 5. Decisions

| ID | Decision | Status |
|---|---|---|
| D1046 | **The accent is bronze.** Green no longer marks Lockdown; it means Verified. | Built (Sean, 2026-11-23). The green for Verified arrives with the Status board |
| D1047 | **Lockdown runs on Unicron 2**, from the release tarballs, vendored. | Built |
| D1048 | **Selection is neutral**, with the accent bar. | Built (Sean, 2026-11-24) |
| D1049 | **No "//", no padded counts, no capitals** in labels. Replaces the count and countdown formats of doc 93. | Built (Sean, 2026-11-23) |
| D1050 | **Retired type roles are not used.** | Built |

## 6. The boards

| Board | Built as | ID |
|---|---|---|
| Unlock | One centred card: Lockdown's mark, "Welcome back" and the name, one sentence on why it is locked, the password, a full-width Unlock, "Forgot your password?" and the computer. The web vault uses the same card with its login and "Sign out of this tab". A phone draws it without the card. The board's Touch ID button waits until Touch ID can open the vault. | D1051 |
| First run | One card for every screen before the vault, with a bar per part in place of "Step 01". Step 1 is "Make your vault", with "Where it's kept" beside it. The vault is always made on this computer; choosing a server adds one step at the end, which is the same key check and move as Settings → Server. Joining, the migration, a forgotten password and the web vault's sign-in pages use the same card. | D1052 |
| Vault: sidebar and list | The sidebar runs edge to edge: Search, All items, Favorites, Health, Sharing, the kinds, the vaults and tags. Only Health counts; Sharing shows a mark when someone waits. The foot says how the vault is kept, who is signed in, and holds Settings. There is no Lock button: Lockdown locks by the person's rules or with ⌘⇧L (Ctrl+Shift+L). The list is 320 wide with its name and its sort on top, one flat list from A to Z, and a tile, a title and one line per row. An amber dot marks a row that needs the person, with the reason in words. Search is the sidebar's row and `/`. | D1054 |
| Vault: the open item | A tile, the title and one line under it: kind, vault and when it was edited. Star, Share, Edit, History and ⋯ stand in the bar over it, so the ⋯ never repeats them; a phone keeps them in its ⋯. Rows sit in cards, with websites in a card of their own. A one-time code is one row: the code, a pill with a ring that empties and the seconds in two digits, and Copy. "Show large type" is in the row's ⋯ for every value, a Wi-Fi password too. Two folds close the item, each remembered on this device: "This item's settings" (what it may do) and "Details" (where it is kept, its version). One line of text that is too long fades at the side in the list. | D1056 |
| New login | "New login" with one line under it. Title, Username, Password, Website and Notes show at once; the one-time code and everything else are in More options. "Save to" stands beside Cancel and Save (on a phone it is a field). The core makes the password as the form opens and keeps it: Show follows the Reveal setting, Copy never brings it to the desktop window, Generate makes another, Change opens the options, and Type one instead is there for your own. Save keeps the one that was made. A site's own rules, other options, or a lock make a new one; closing the form wipes it. The default stays 20 characters of letters, digits and symbols (the board's sample shows letters, numbers and dashes). Copy and Type one instead are added to the board. | D1058 |
| Health | One column. The line under the name says how many things need you and when it was checked. "Needs you" has one row a thing, worst first: what it is, why in one sentence, its one fix, and ⋯ to put it off. "When you have time" has one row a kind: shared passwords, no second step, what expires. "Protections" says how each stands, with a green tick only where it does. "More" holds duplicates, the accounts you sign in with, and the guides for when something happened. Pressing a row opens it beside the list, as before. Gone: the big number, the four counts, Fix now / Fix soon / Worth doing, and the two full lists. The sidebar's badge counts the rows in "Needs you" in the worst one's colour; with none, it counts the rows that can wait, outlined or blue. Levels follow the Foundations board: a breach is urgent; a weak password, a new device, a look-alike site are concerning; a shared password is a tidy-up. Two rows of the board have nothing to read yet, so they are left out: "could use a passkey", and when the recovery kit was last tested. | D1059 |
| Codes | One bar: the name, Filter codes, Check again, Sign in TV and Add a code. Under it a card a code: what it is for, the account, the code, its pill and Copy. In the last five seconds Copy takes the next code and says so. A counter has Next code and no pill. A protected item's code is dots with Show, and the core asks before it hands the code over; the dots come back when the code turns over. ⋯ holds Open item and Show large type. Cards are at least 300 wide, so a code never breaks over two lines as it does on the board. A phone has rows. | D1060 |
| Sharing | One column: the name and one line, Your code and Invite someone, then People, Vaults, Links and Emergency, with no counts. Each tab is rows in a card, and what you open takes the page, with the tab's name as the way back. A person's row says what they can open. Inviting someone opens them; comparing fingerprints is there when you want it, never in the way. What needs you is a card, not a yellow block, on every screen: one thing at a time, "1 of 2 need you", Previous, Next and View all. Its dot is amber, as in every app, where the board draws blue. A phone keeps its strip. Accepting changed keys and the shared code to compare are the next step (G10): they need the core. | D1061 |
| Settings and the update banner | Settings takes the whole sidebar: Back to Lockdown, then thirteen sections in the board's order, and the page's bar reads "Settings \| Backups", a label. A section is one centered column of cards, each row its name over its value. General is the name, quick access, the clock for codes and email aliases; Lock and unlock is what "This Mac" held; the passkey switch is under Browsers; its devices, kit and sessions were copies of Devices and Recovery, so they went. Updates has its own section. A ready update is a banner at the top of every other section with Restart to update, or Get it from GitHub where this copy can't replace itself. Kept though the board doesn't draw them: Find a setting, How often, Keep, and the backups in the folder. Not built: "Test a restore" and the date the backup password was set, which the core doesn't have. An update's mark is a blue dot, not the board's bronze "Ready": blue means update in every app. Typing "lock" in quick access offers Lock first. | D1062 |
| Status and Devices | Both are one column of cards under one sentence. Status says it for the whole page ("Everything checks out. Last checked today at 09:40.") with Sync now and Check now beside it; each proof has a green tick and Verified, which is what green is for; the other servers' agreement is part of the public log's row; the persona moved into Details. Devices puts Add a device by the sentence and every device in one card. A device the account saw for the first time is tinted blue, marked New and asks "Is this you?": It's mine dismisses the account's alert that Health lists, and Devices in the sidebar keeps a blue dot until someone answers. The core's finding now names the device (`device_id`). The web vault can't dismiss an alert, so it shows New and Revoke only. Signed in and Details are folds. An iPad has a phone's mark: Unicron has no tablet icon (a gap). | D1063 |
| Extension | The popup opens with the lock mark, the page's host and ⋯ (Fix this page, Lock Lockdown), then Search, For this site, Recently used, and Open Lockdown and New login at the foot. Every row is the item's tile, its title over one quiet line, and one action; the first login's Fill is the one bronze button. A login with a code has its own row. The board shows that code at once; ours waits for Show, because showing a code is a use the app records and a protected item asks about. Recently used is the core's own order, five at most, without what For this site lists. New login opens an empty one in the app. In a page, the fill menu drops its top bar: tiles, logins first, then Use a passkey, and Lockdown and Fix this page at its foot. Its frame keeps its two fixed heights, so a page can't tell how many logins you have; that is why it can look emptier than the board. The Enter mark shows on the row that has the focus: Enter in the page's own field never fills. A browser that opens no popup for a page says where the button is. The look-alike stop and "won't fill" stay until the G12 step, with Search logins, Fill once and Allow this site, which need the core. | D1064 |
| The phone: list, item, connecting a browser | No lockup. A tab's large title shares its row with its controls: New item (Items and Codes) and the person's letter, which opens Settings. Items is named for the vault alone and opens Switch vault; the chips say what shows, with no counts. The board has no More and no sort; both stay, at the end of the chip row, because other kinds and Check again have no other way in. Rows are 68 with a 36 tile, and a row that needs you says why under its title beside the amber dot. The tab bar has four named tabs, Items, Codes, Health and Sharing, with dots in place of counts, and Search at the end; the rail at medium width has the same four, so Switch vault lost its Sharing row. An item has Edit and ⋯ at the top and one wide primary at the foot beside the eye: Copy password, Copy card number, Copy code or Restore. The field it copies keeps only its ⋯. Connecting a browser asks "Connect Chrome on Linux?", says what it wants, shows the code, and offers Connect and Don't connect, at every width. Still unicron's own, so unlike the board: the sheet's buttons side by side, its time line, Trust and This wasn't me. Unicron gaps: a tab bar with names, a wide button for the bottom row, a wide secret-field copy. The extension and Settings still say "pair"; that goes with the wording step. | D1065 |

**First run and Touch ID (D1053, Sean, 2026-12-31).** First run doesn't ask about Touch ID or Windows Hello until one of them opens the vault. Setup has three parts, and nothing on screen is turned off. The step comes back by itself, as a fourth part, in a build where the core says it works.

**Theme names (D1055, Sean's rule for every app).** Settings calls the themes System, Light and Dark, in place of Stone and Graphite. What is stored on a device keeps its old names, so nobody's choice is lost.

**Plain dates (D1057).** A date is `Oct 2`, with its year only in another year: `Oct 2, 2025`. With a time it is `Oct 2, 14:00`. Recent times in rows stay `Today 09:02`, `Yesterday 18:40` and `Mon 09:02`. A date on a document always has its year. This replaces `2026.10.02` and `NOV 02` from the older briefs.

**"Protected" (D1066, Sean's word).** What was a crown jewel is now Protected wherever a person reads it: the apps, the command line, the server's and the core's refusals, the demo vault and the README. An item is "Protected", several are "protected items", the menu says Protect and Stop protecting. What a file or a program reads is unchanged: the stored class and field names, the ids `crown-jewel` and `crown-jewels`, and the backup format, so older copies and older backups still open. unicron's part writes "Crown jewel" itself, so `apps/desktop/unicron-words.ts` swaps it as the apps are built. Code comments and older plan documents keep the old word.

**A login saved for another site (G12, D1067, Sean's call).** This replaces the look-alike hard stop (D166) and the refusal to fill an `https` login into an `http` page. On a site with no login of its own, the menu is one field, Search logins; it lists nothing until you type, so an unknown page never puts a login one press away. Pick a login and the menu says "Saved for mail.northwind.example, not this site." with **Fill once** and **Allow this site**. Fill once saves nothing. Allow this site adds that exact host to the login as a new version, and is offered only on a secure page. The core decides and reads nothing before the choice. What still refuses, whatever was chosen: a hidden or covered field, a covered menu, an item kept to the app, and a site you set never to fill; a protected login still asks, and its site is never named. Cards and addresses keep their two refusals (an insecure page, a page that imitates a known site), because there is no saved site to compare. In the popup the stop is gone; copying a login on a page that looks like its site says what it is saved for, then takes a second press. Older apps refuse as before, and an older extension shows the sentence without the buttons.

**Someone's keys changed (G10, D1068, Sean's call).** This replaces "You don't need to do anything." (D573) wherever there is something to do. A member who isn't the vault's owner is asked on Sharing: "carol@example.com's keys changed. Accept their changes?" with what waits ("3 changes in Family wait.") and **Accept changes**. One press moves this device's pin to the new keys and syncs. **Compare codes first** is a link beside it: twelve groups of five digits, both fingerprints in one order, so both screens read the same. Saying they match accepts and marks the person compared; accepting alone doesn't. The owner's question ("Let them back in?") is unchanged. The line on the vault now says where to answer: "Recent changes from carol@example.com wait for you. Accept them in Sharing." Records no answer could help (a bad signature, a rollback, someone unknown) keep the old line. The command line has `lockdown sharing accept`.

**What this trades (D1068).** Until now a key only the server showed was never taken without the owner's word (D632). Now a member can take one on their own word, as in Signal. If a server faked the change and the member accepts, that device trusts the fake keys: it would take heads they signed, and would seal to them anything the member shares with that person next. What limits it: accepting hands nobody a key, so a fake still can't read the vault or write an item that opens; nobody else's pin moves; sharing afterwards has its own approval; the person drops back to "Not compared"; an emergency contact still needs a compared code (D195); nothing can be accepted while the server's log disagrees with a mirror; and if the real person's keys come back, the member is asked again and can take them, so a wrong yes never shuts anyone out. Keys left by a hand-over or the owner's word are still never taken again (D631). There is no gate on the press, because nothing leaves the device.

**"Connect", not "pair" (D1069).** The approved phone board asks "Connect Chrome?" (D1065). Every other word a person reads about it now matches: the popup, the fill menu, Settings, Developer tools and the refusals. Code, stored names and the wire keep `pair`.

**Import and export (D1070, the approved board).** Import is the old app's file, dropped or chosen in the computer's own dialog, and the next thing shown is what's in it. Its password is asked only when it has one, and which app it came from only when the core can't tell. The vault can change after the file is read: the core counts again and keeps the file's contents, so a password is never asked twice. Export is three kinds of file in place of six. A locked one comes with a password of five words that Lockdown made, on screen so it can be written down; typing your own replaces it. There is no second password box, because the first can be read. A file with no password says so in amber, and its button, Save without a password, is the yes the core asks for. Protected items left out can be let in from there, one by one, each asking first. Export to a public key (age) leaves the screen; the core and its command keep it.

**What the shell now holds (D1070).** The import's file is read by the shell, not the window, so its bytes never reach the window. The window has a number and a name. After the items are in, Lockdown offers to delete a file that anyone could read. The shell deletes only the file it read, only after that file's import was kept, and only if its contents are unchanged; it goes for good, not to the Trash, since a copy there is as readable. A file that opened with a password isn't offered.

**Recovery (D1071, the approved board).** One card for the kit and whether it was checked, one for someone you trust and the emergency sheet, one for how often to ask for the master password, and "Worth fixing" only when there is something. The drill and the kit are one thing now: "Check your recovery kit". A pass is always recorded, so the row can say Verified with its date, and it stops saying so when a year has passed. The list of what the drill checks is gone; a check that fails is a row under Worth fixing with what to do.

**The kit's code (D1071).** The page carries a QR code that holds both lines (`lockdown:kit:v1:<Secret Key>:<recovery code>`, `crates/app/src/kit_text.rs`), on screen, on paper, and in the PDF. It holds nothing the page doesn't already show. Only Lockdown's own core reads it, from the camera, never from a picture file. A kit made before this has no code and is typed.

**What a check proves (D1071).** The recovery code is tried on the vault itself. The Secret Key used to be checked only if the person also typed their master password; without it a wrong one passed as "well formed". It is now compared with the one this device keeps, and the master password is asked only where the device keeps none. A slip names the line and the group of four it is in. O, I, and L are read as 0 and 1, so U is the only letter a kit refuses.

**Not as drawn (D1071).** The Scan button stays in place while you type, and only gives up its bronze. The emergency sheet keeps the core's sections (account, devices, backups, contacts, what to do), which are more than the board's sample. It doesn't list banks or insurers, since Lockdown doesn't know which items those are.

**Emergency access (D1072, the approved boards).** The tab is two cards: who can ask for your vaults, ending in Add someone, and whose you can ask for. Someone of yours opens as a page; someone else's vaults open as a dialog that asks, waits, then opens. A request for your vaults is one amber block with Stop it, on every tab of Sharing and on their page; on other screens it says Review. It stays until they open the vaults, because the server lets you stop it until then. Anyone on Sharing can be picked as a contact: if you never compared codes, comparing comes right after Ask them, and here alone it isn't optional (D195). Protected items in the vaults you pick are counted, and each can be let in from there, asking first. That switch belongs to the item, so it counts for every emergency contact.

**Taking a request back (D1072).** New signed step, `withdraw`, by the contact: a waiting request goes back to accepted, and they stay the contact. Before, the only way back was to step down. An older server refuses the step, and the dialog says so. Lockdown also tells the contact, on every screen, when the time ran out and the vaults can be opened.

**Not as drawn (D1072).** The time to stop it is text on a contact's page, not a menu: it is part of what you signed and they accepted, so changing it needs a new grant. Remove them and add them again. People are named by their login, since Lockdown knows no other name for them. Times are on the 24-hour clock, as everywhere in the app. On a phone the request is the strip at the foot of the screen, as every other one is.
