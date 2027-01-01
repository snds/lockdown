# Lockdown

**Every way you sign in. Locked down, even from us.**

Lockdown is a cross-platform password manager, passkey provider and authenticator: passwords, passkeys, one-time codes, and TV or console activation codes, on iOS, Android, Mac, Windows, Linux, every browser, and a home server if you want one. It aims to meet 1Password, Bitwarden, Proton Pass, Vaultwarden and Apple Passwords on every feature and beat them on trust.

Three promises, from [the big picture](docs/plan/00-big-picture.md):

1. **Every way you sign in, in one place.** The breadth you feel in week one.
2. **It can't betray you.** Designed so a hostile server cannot read, swap or roll back a vault, and you can check. Hybrid post-quantum key wrapping from day one; a signed, verifiable history of every vault.
3. **Open, fair, yours.** Open-source apps, a self-hosted server that runs the same code as the cloud, free export forever.

Lockdown is one of three apps in an ecosystem (with Vale, formerly Mailbird, and Synapse) that each work alone and work better together. They share one identity through the [`ecosystem-identity`](https://github.com/snds/ecosystem-identity) crate.

## Status

**Sixty build slices, no release yet (2026-12-31).** Of the 122 features committed to v1, 84 are done, 14 are partial, 14 are not started, and 10 are not code (audits, a licence call, a bug bounty). Every feature, with what is left and the evidence for its status, is in the **[v1 feature checklist](docs/plan/12-feature-status.md)**. The core, the desktop app, the CLI, the self-host server, a web vault it serves, and a browser extension (Chromium and Firefox, through the desktop app) exist; the mobile apps do not yet.

| Slice | What it delivered |
|---|---|
| **0 · Plan** ✅ | Research across 9 managers (201 features), the plan set, the ecosystem identity design ([big picture](docs/plan/00-big-picture.md), [roadmap](docs/plan/06-roadmap.md)) |
| **1 · Crypto core** ✅ | Keys, sealed items with a signed history, the URL matcher, one-time codes, CXF import and export ([workspace](docs/plan/07-workspace.md), D35) |
| **2 · Local vault** ✅ | A SQLite file that holds ciphertext only, opened from the shared identity and the device keystore (D39–D48) |
| **3 · Account and sync** ✅ | OPAQUE sign-in, the self-host server, verifiable sync that blocks rollback and forks (D49–D61) |
| **4 · Extension boundary** ✅ | The matcher in the browser over wasm, signed site data, a clickjacking red team; not the extension itself ([boundary](docs/plan/09-extension-boundary.md), D62–D67) |
| **5 · Recovery and devices** ✅ | Recovery kit with the Secret Key, the identity record set, device revocation (D68–D74) |
| **6 · Attachments and key transparency** ✅ | Chunked encrypted files, a public append-only key log every sync checks (D75–D82) |
| **7 · Desktop shell** ✅ | Tauri app on unicron: unlock, list, detail, Login editor, sync ([shell](docs/plan/10-desktop-shell.md), D83–D91) |
| **8 · Desktop depth** ✅ | Settings, first run, Touch ID and Windows Hello approvals, Codes, Devices, Recovery, import and gated export ([brief](docs/plan/11-desktop-design-brief.md), D92–D104) |
| **9 · Security components** ✅ | Secret fields, code display, protected items, large type, approval sheet, risk badge; idle lock, trash restore, conflict resolve (D105–D109) |
| **10 · Every item kind** ✅ | Templates and one editor for every kind, the password generator, the ⌘K palette, lossless CXF export (D110–D115) |
| **11 · Strength and codes** ✅ | Password strength meter, HOTP next code, copy by reference, unicron 0.9 (D116–D119) |
| **12 · Security center** ✅ | Breached passwords by k-anonymity, weak and reused report, missing two-step sign-in, lookalike warnings, change-password links, playbooks, new-device alerts ([doc](docs/plan/13-security-center.md), D125–D134) |
| **13 · Organization** ✅ | Folders, tags, favourites, several vaults with moves (and into or out of protected items), archive, self-purging trash, duplicates, expiry reminders, several websites per login, attachments, Markdown notes, version history ([doc](docs/plan/15-organization.md), D145–D154) |
| **14 · Browser extension** ✅ | MV3 extension for Chromium and Firefox through the desktop app: native-messaging host, pairing with a code, inline menu in a closed shadow root, three checks per fill, save and update prompts, fill shortcut, code fill, Basic Auth, card and address fill, lookalike stop ([doc](docs/plan/16-browser-extension.md), D155–D169) |
| **15 · Import, export, backups** ✅ | Importers for 1Password, Bitwarden, Proton Pass, KeePass, Dashlane, Keeper, LastPass and Enpass, full export, password-locked export, protected items out unless opted in (D121), a published backup format, scheduled backups ([doc](docs/plan/14-import-export.md), D135–D144) |
| **16 · Passkeys** ✅ | Lockdown as the passkey authenticator through the browser extension: ES256 passkeys made and used on the login record, user verification through the approval gate, two taps to sign in, Signal API with Undo, passkeys in the inline menu, the only-sign-in warning ([doc](docs/plan/19-passkeys.md), D200–D214) |
| **17 · Sharing, households, emergency access** ✅ | Shared vaults with four rights and re-keying on removal, people's keys checked through key transparency with fingerprints, item sharing, share and request links, fill-only sharing, a household vault, emergency access with a waiting period ([doc](docs/plan/18-sharing.md), D185–D199) |
| **18 · Web vault** ✅ | The same core in the browser (wasm32-wasip1 in a worker), served by the self-host server at `/vault/` with a strict CSP and hash checks: sign in, unlock, every item kind, organization, codes, lock timers; share and request links open in a plain browser ([doc](docs/plan/17-web-vault.md), D170–D184) |
| **19 · Self-host server** ✅ | Hybrid post-quantum TLS (X25519MLKEM768) between Lockdown's apps and server, TLS on the server with reload, a hardened container smoke-tested in CI, a live-sync channel, a session list that ends tokens at once, encrypted server backups, an operator guide ([doc](docs/plan/20-self-host-server.md), [guide](docs/self-host.md), D215–D229) |
| **20 · Vault depth** ✅ | Templates as data (30 built in, your own templates), identity variants and a never-filled contacts list, code and linked fields, word passphrases and site password rules, a self-hiding Wi-Fi guest card, large type and hotel mode, a CVC re-prompt, streamed attachments with a server quota ([doc](docs/plan/21-vault-depth.md), D230–D244) |
| **21 · Bridges, imports, monitoring** ✅ | Authenticator imports (Google Authenticator batches, Aegis, 2FAS, Ente, Proton, Bitwarden) and Steam Guard files, 2FA set-up cards, a map of sign-in-with accounts, six alias services, per-site fill fixes, guided incident flows, a clock check for codes, exports to age recipients, a last-backup line and an emergency sheet ([doc](docs/plan/23-bridges.md), D260–D274) |
| **22 · Security depth** ✅ | Per-item exposure tiers, approving a new device from an existing one through a blind server relay, the Secret Key handed over sealed, security keys as a second factor, post-quantum wraps and ML-DSA-65 on identity manifests, per-device stretching, the kit test, a yearly drill, password reminders, phrase-verified key checks ([doc](docs/plan/22-security-depth.md), D245–D259) |
| **23 · Self-host, second pass** ✅ | Postgres and S3-compatible storage beside SQLite, an operator admin page, scheduled backups with restore drills, the operator's recovery kit, SMTP with email approval of new devices and alert emails, desktop notifications, pings for single-item shares, breach monitoring without a paid key ([doc](docs/plan/25-self-host-2.md), D290–D304) |
| **24 · Desktop and extension finishing** ✅ | One quick-access search index in the core with a system-wide shortcut, search in focus, TV and device sign-in by camera scan with a signed allow-list, the proximity gate wired into every QR flow, the passkey upgrade after any sign-in, the popup on unicron, secret pages out of swap, clipboard-history marks and capture blocking, a People screen in the web vault, the post-quantum rollout rule ([doc](docs/plan/26-desktop-finish.md), D305–D319) |
| **25 · Release engineering** ✅ | Windows and macOS in CI with the Windows named-pipe browser channel, deb, rpm, Flatpak, universal macOS, MSI, NSIS and MSIX packages, a tag-only release workflow with SBOMs, checksums and Sigstore provenance (draft releases for Sean to publish), cargo-vet, reproducible extension, server and image builds, store-ready extension packages ([doc](docs/plan/24-release.md), D275–D289) |
| **26 · Post-quantum signatures** ✅ | ML-DSA-65 beside Ed25519 on vault heads (which pin every item version), the key-transparency log's signed tree heads and checkpoints, under the all-devices rollout rule; stripping refused once seen, the server checks pushed heads ([doc](docs/plan/28-pq-signatures.md), D335–D346) |
| **27 · Web and server finishing** ✅ | The web vault holds the live channel itself, the last restore drill shown in the clients, passkeys on the admin page, drills that sign a real client in, key-transparency log mirrors with the comparison and a warning in words, pairing and fill driven in Firefox from the inline menu ([doc](docs/plan/27-web-server-finish.md), D320–D332) |
| **28 · Release polish** ✅ | Reproducible deb, rpm and Flatpak (same OSTree commit on two runner images) and an unsigned macOS app, code-signature peer checks on macOS and Windows proven with throwaway CI certificates, the browser reaching the app inside the Flatpak through a host-side wrapper ([doc](docs/plan/29-release-polish.md), D350–D364) |
| **29 · Quantum-safe status line** ✅ | One line on Security, in the desktop app, the web vault and `lockdown security`: quantum-safe signatures on, waiting for named devices (each a link to Devices), or can't check right now with the reason. "On" only after the server confirms the records since unlock. [Doc 30](docs/plan/30-pq-status-line.md), D365–D374. |
| **30 · Design fixes 1** ✅ | The defects from the [2026-10-29 design review](docs/design/2026-10-29-review.md): approve and deny keep their words at every width, the item's Security box draws once, the in-page lookalike stop is never clipped, copy that follows its decisions, the camera error on its own tab, one primary on Status, the first-run link. [Doc 31](docs/plan/31-design-fixes-1.md), D380–D389. |
| **31 · Accessibility structure** ✅ | Every list's children are list items, the extension's in-page frames draw with unicron's roles from a generated plain-CSS sheet, one heading per screen at every width, named groups and landmarks, and an axe check in the extension suite. Over the full capture, axe's critical hits fell from 420 to 6 and serious from 41 to 0; what is left sits inside unicron. [Doc 32](docs/plan/32-a11y-structure.md), D390–D398. |
| **32 · Sessions that renew themselves** ✅ | A signed-in device renews its own session by signing a one-time challenge with its device key, and the server rotates it. The account password is asked only on a new device, after a session was ended, after the device was revoked, or after 30 days without use, with words that say which. Desktop, CLI and web vault. [Doc 33](docs/plan/33-session-renewal.md), D400–D408. |
| **33 · Four small calls** ✅ | A quiet passkey upgrade is told afterwards (a toast and a line on the item); one strength rule at 50 and 75 bits, so the default passphrase reads strong; while the server's public log disagrees with a mirror, the core refuses new look-ups, shares, links and emergency steps and says why; revoking a device ends its sessions at once. [Doc 34](docs/plan/34-small-calls.md), D410–D417. |
| **34 · Revoked devices stay out; nobody new during a split** ✅ | A device the identity revokes is refused at sign-in, at a second factor's poll and at renewal, and comes back only as a new device; while the server's public log disagrees with a mirror, a shared vault's new members and unknown devices wait unapplied and apply once the split clears. [Doc 35](docs/plan/35-revoke-split.md), D420–D427. |
| **35 · Shared vaults in step on every device** ✅ | Fixes a bug where an owner's device couldn't open, or even unlock, once a member had written to its shared vault: vaults open trusting the writers pinned through the log, and a vault with an unvouched signer waits instead of failing. Items shared on their own meet nobody new during a split; a held head still stops its vault, and the words say so. [Doc 36](docs/plan/36-shared-sync.md), D430–D435. |
| **36 · The command line opens shared vaults; popup polish** ✅ | The CLI opens a persona's vaults through the app's own code (`vault_open`), so a shared vault a member wrote to no longer breaks its unlock, and it picks the person's own vault in the app's order. The extension popup has one row anatomy, 13 px text, an **Open Lockdown** button where it can't act, and a visible cue while an in-page action arms (review R16, R17). [Doc 37](docs/plan/37-cli-popup.md), D440–D447. |
| **37 · Mac fixes** ✅ | Sean's first run of the Mac app: icons now draw in Apple's WebKit (it won't shape ligatures inside SVG text, so icons draw by codepoint through a patch of unicron's Icon), printing goes through the host's print dialog, and the recovery kit saves as a PDF. CI checks the desktop UI in WebKit on macOS and Linux, Chromium and Firefox. [Doc 38](docs/plan/38-mac-fixes.md), D451–D459. |
| **38 · Developer reset and the demo** ✅ | For testing and QA, never in a release (CI proves a tag build carries neither): **Developer → Reset Lockdown…** erases everything Lockdown keeps on the device and starts first run again; **Explore the demo** opens a confined session with no account, filled from a swappable pack of 158 items of every kind and the edge cases QA needs. One crate and one folder, with a removal checklist. [Doc 40](docs/plan/40-devtools.md), D480–D489. |
| **39 · First run for people** ✅ | Sean's notes after his first Mac run: a local account with a name and a master password that seals the device's keys, run on a Lockdown server inside the app with no socket; no server words on the create path; servers found (policy, this computer, the local network, an email's domain) and confirmed by key before any connection; Move to your own server; a forgotten password reset with the kit; the migration for older installs; a roomy first run and a roomier default density. [Doc 39](docs/plan/39-first-run.md), D460–D479. |
| **40 · Where a Mac keeps Lockdown's files** ✅ | Sean's first demo on the Mac failed: an ad-hoc signed app can't write to `~/Library/Group Containers`. One place now decides every path (app, CLI, native host, reset); a Mac uses `~/Library/Application Support/snds/` until a Developer ID build with an app group, older data moves over once if readable, and a folder that can't be made is named in plain words. A macOS CI job proves where files go. [Doc 41](docs/plan/41-mac-paths.md), D490–D499. |
| **41 · One prompt per page** ✅ | The extension's Save sometimes stayed disabled: a race drew two save prompts (and two fill menus) stacked in one place, and the covered one rightly stayed off. One of each is now claimed before the first await; the frame's cover guard is unchanged. Also: the Wi-Fi card hides on the first blur after printing. [Doc 42](docs/plan/42-frame-cover.md), D500–D503. |
| **42 · The command line always seals** ✅ | `lockdown init` can no longer make a vault without a master password: it asks at a terminal (name, then the password twice) or takes `--name` and the password from stdin or `LOCKDOWN_MASTER_PASSWORD`, refuses and writes nothing otherwise, and hands over the recovery kit. `account register` moves a sealed vault onto your server. Old passwordless installs still open and `password set` seals them. [Doc 43](docs/plan/43-cli-sealed.md), D510–D515. |
| **43 · Adding a computer seals it** ✅ | `lockdown account login` and `lockdown recover` on a new computer now join and seal in one step in the core: the keys stay in memory until the sign-in proves the password, then are sealed under it (and, after a recovery, under the kit), so no plain key file is ever written. No terminal and no password, or a wrong one, writes nothing. [Doc 44](docs/plan/44-cli-join-sealed.md), D520–D526. |
| **44 · Every computer the desktop adds is sealed** ✅ | The desktop's sign-in, kit recovery, security-key and email waits, and "approve from another device" joins now seal the new computer's keys under the master password in one step, through the core's sealed join; no plain key file is written. A join that stopped partway comes back to sign-in. An open never makes keys from nothing. [Doc 45](docs/plan/45-desktop-join-sealed.md), D530–D536. |
| **45 · A Mac command line in the release** ✅ | Every release now carries `lockdown-<v>-macos-universal.tar.gz`: one `lockdown` program for Apple silicon and Intel, signed like the app (notarised with the Developer ID secrets, ad hoc without), with a README that says how to install it and what to click the first time. CI runs it on a real Mac on every pull request: both slices, the signature, a sealed `init`, `list`, and a wrong password refused. [Doc 46](docs/plan/46-mac-cli-download.md), D540–D548. |
| **46 · Shared vaults are post-quantum** ✅ | Each person in a shared vault signs their heads, membership changes and vault key grants with ML-DSA-65 beside Ed25519 once their own devices are ready; nobody waits for anyone else. A member's key comes from their pinned contact, and once one of their heads carries the signature every later one must. The server refuses a bad signature on any sharing record. Items shared on their own are signed but not required to be. [Doc 47](docs/plan/47-shared-vault-pq.md), D550–D559. |
| **47 · Protected items in locked backups** ✅ | Sean's D138 call: scheduled backups and locked Lockdown exports now carry every protected item, sealed under the backup's own password, so a restore brings back everything. A switch in Settings → Backups leaves them out; plain exports still leave them out unless an item is opted in (D121). The backup format gains an optional `crown_jewels` member (1.1, readable by 1.0 readers). [Doc 48](docs/plan/48-crown-jewel-backups.md), D560–D569. |
| **48 · Shared vaults never stop on one bad change** ✅ | In a shared vault, another member's change that fails its check is held back instead of stopping the vault: everything that checks out still opens, edits wait on the device, and one calm line ("Some recent changes from … couldn't be verified, so Lockdown left them out. You don't need to do anything.") clears by itself once the records verify. Items shared on their own and emergency grants are held to a sender's quantum-safe signature once seen (closes D554). A persona whose only vault is shared now unlocks, on a new device after its first sync. [Doc 49](docs/plan/49-shared-vault-quiet.md), D570–D579. |
| **49 · An item shared on its own no longer stands in for its vault** ✅ | Someone who once received a single item from a vault can now take an emergency release of that vault, join it as a member and open it at unlock; the item is listed once, under the vault, and comes back as received if access to the vault ends. [Doc 50](docs/plan/50-received-vs-open.md), D580–D589. |
| **50 · Removing someone no longer breaks other people's shared items** ✅ | Removing a member or withdrawing one share now writes a re-key version for each re-keyed item and pushes it before the new keys go out, so every remaining member and recipient keeps opening their items. One item that can't be opened yet is left out instead of failing the whole list, and copies broken by an earlier build are repaired once per device. [Doc 51](docs/plan/51-rekey-push.md), D590–D598. |
| **51 · Lockdown takes the identity crate's new version** ✅ | Lockdown pins the crate with its Windows handshake and its key types locked out of swap, and shares one page table with it, so neither can unlock a page the other still needs. Lockdown's quantum-safe signing key (about 64 KiB in memory) is locked too, and Settings counts every locked page. [Doc 52](docs/plan/52-identity-adopt.md), D600–D609. |
| **52 · The rest of the keys out of swap; no server crash dumps** ✅ | The device's own secrets, the Ed25519 signing keys, and the server's sign-in setup and key file are now locked out of swap on the one page table, and the self-host server turns crash dumps off at start (`--core-dumps on` for debugging). [Doc 53](docs/plan/53-harden-rest.md), D610–D619. |
| **53 · A single shared item follows everyone's edits** ✅ | When a member other than the owner edits an item that's also shared on its own, or a manager re-keys the vault, the owner's device signs a follow version in the same sync, so the person who holds just that item gets the edit at their next sync, still trusting only the owner. [Doc 54](docs/plan/54-share-follows-edits.md), D620–D629. |
| **54 · A member's key change resolves without them** ✅ | A planned key change signed by the old key (a hand-over on the new profile) moves everyone's pin silently and clears what was held back. A key change nothing vouches for leaves the pin where it was, and only the vault's owner sees "bob@example.com reset their account. Let them back in?" at the top of Sharing; the owner's yes re-admits them and everyone else follows. A key that only the server or the log shows is never taken. [Doc 55](docs/plan/55-member-key-change.md), D630–D639. |
| **55 · No shipped path makes an unprotected computer** ✅ | The core's old sign-in and recovery joins now refuse on a computer that hasn't joined and point to the sealed join; the old unsealed join survives only as a test fixture behind `test-support`, which a test and a CI step prove no desktop, server or command-line build turns on. [Doc 56](docs/plan/56-no-plain-joins.md), D640–D645. |
| **56 · The browser's way of joining stays in the browser** ✅ | The web vault's device-link join, which leaves the key file unprotected outside a browser tab, now compiles only for the web vault and for tests; a symbol check and a CI step prove no desktop build contains it, and a new end-to-end test drives the browser join. [Doc 57](docs/plan/57-fence-web-join.md), D650–D655. |
| **57 · No leftover key copies in temporary memory** ✅ | Keys the crypto libraries build by value (Ed25519, ML-DSA-65, the server's sign-in setup), every signature, and the key each device signature rebuilds now run on a private stack that is locked out of swap, guarded against overflow and wiped after each call; the web vault scrubs its stack instead. [Doc 58](docs/plan/58-stack-wipe.md), D660–D669; closes D606 and D617's stack copies. |
| **58 · Windows locks the large key block too** ✅ | On Windows, Lockdown raises its own working-set limits before each memory lock, up to 32 MiB of extra room and with no admin rights, and gives the room back on release, so the post-quantum key's block is locked out of swap and Settings no longer shows a refusal. [Doc 59](docs/plan/59-win-working-set.md), D670–D677; closes D664's open question. |
| **59 · The app updates itself from every merge** ✅ | CI publishes a signed build after each merge, to `main-build` here and to the shared page on snds/releases that the app reads; the desktop app checks at launch and every six hours (or on **Check for updates** in Settings → About, or the Mac menu), downloads quietly, offers **Restart to update** and otherwise installs on quit. Every update must carry a signature from the release key and a newer version, from GitHub only. Proven end to end on macOS and Windows; Linux packages link to the new build. The Mac session token stays in the keychain with no prompt across updates once builds share the self-signed identity. [Doc 60](docs/plan/60-auto-update.md), D680–D689. |
| **60 · The server says when a newer build is out** ✅ | Every merge publishes the server image to `ghcr.io/snds/lockdown-server` (`main` and the build's version, same digest as the reproducible build). The server checks the main channel at start and every six hours (a switch on the admin page) or on **Check for updates**, with the desktop app's rules, and the admin page shows the newer version and `docker compose pull && docker compose up -d`. It never restarts itself. With the optional host helper beside it, the admin page also has one-click **Update** and **Reload**, and Update asks for exactly the published build. Not yet tried on a real server. [Doc 61](docs/plan/61-server-updates.md), D690–D692. |
| **Rebuilt on Unicron 1.1** ✅ | Every screen redrawn on the shared design system, with Lockdown's own theme and 24 decided changes (November 2026). [Docs 62 to 93](docs/plan/93-decided-changes.md). |
| **Security upkeep** ✅ | Fixes from the November 2026 audit, and dependency updates through December ([merged pull requests](https://github.com/snds/lockdown/pulls?q=is%3Apr+is%3Amerged)). |
| **Next** | The redesign approved in November 2026: the current Unicron, a bronze accent, and the screens rebuilt in small pull requests. Then the gaps in the [checklist](docs/plan/12-feature-status.md). Mobile apps and system-wide autofill are deferred (D122) |

| Real (with tests) | Skeleton (types, traits, one real rule each) |
|---|---|
| `lockdown-crypto` · `lockdown-matcher` · `lockdown-codes` · `lockdown-vault` · `lockdown-cxf` · `lockdown-store` · `lockdown-sync` · `lockdown-wasm` · `lockdown-cli` · `lockdown-server` | `lockdown-policy` · `lockdown-approval` · `lockdown-bridge-host` · `lockdown-ffi` |

## How the workspace maps to the plan

[`docs/plan/03-architecture.md`](docs/plan/03-architecture.md) §2 names the crates; this repository has one directory per row.

```
crates/
  crypto        AEAD, Argon2id floors, HKDF, Ed25519, X-Wing, BLAKE3, CSPRNG,
                OPAQUE login as a pure state machine, the Merkle tree and proofs (04-security §3–§6)
  vault         items, fields, versions, attachments, protected class, manifest
                chain, load/save through a store, the identity adoption path,
                the log leaf, tree head, citation and checkpoint shapes         (02-model, 01-identity §6–§8)
  store         SQLite + in-memory stores (ciphertext only, blobs by hash),
                rollback memory, the synced identity records, the pinned log
                key and last tree head per server                               (03-architecture §2, §11)
  sync          the wire protocol, the HTTPS transport, pull/merge/push/head,
                blobs riding with items, conflict copies, rollback and fork
                checks, the key-transparency session and self-audit            (03-architecture §6, 04-security §6)
  matcher       URL rules, Public Suffix List, equivalent domains, lookalikes   (02-model §10)
  codes         TOTP, HOTP, 8-digit, Steam 5-character, otpauth:// / steam://   (02-model §4)
  cxf           FIDO CXF v1.0 read/write, CSV                                   (02-model §11)
  policy        policy evaluation order, protected-item hard rules               (02-model §3)
  approval      proximity gate, number matching, rate limit                     (brief §2.7, §2.9)
  bridge-host   bridge manifests, tiers, consent gate, kill switch              (brief §2.9, D6, D8)
  ffi           secret handles, redacted views, one-shot reveals                (03-architecture §3, §8)
  wasm          the matcher boundary and one-time codes over wasm-bindgen       (03-architecture §4, 09-extension-boundary)
bins/
  cli           `lockdown init | add login | edit | list | show | status | attach | attachments | fetch | account register | account login | sync | audit | checkpoint | kit create|verify | recover | device list|revoke | code | match`
  server        axum: OPAQUE login, sessions, the identity record set, vault heads and items,
                content-addressed blobs, the key-transparency log, SQLite       (03-architecture §5, 05-self-host)
extension/      the wasm build script, the JSON schema, the Playwright red team  (09-extension-boundary)
```

The identity crate is **consumed, not copied** (D12, D34): `[workspace.dependencies]` in `Cargo.toml` points at `snds/ecosystem-identity`, pinned by commit. `lockdown-crypto` re-exports its KDF floors, KEM and canonical CBOR rather than redefining them, so the two cannot drift.

## Build and test

Stable Rust (`rust-toolchain.toml`; MSRV 1.94) and network access to crates.io and GitHub for the identity crate.

```sh
cargo build                         # the default members: every pure-Rust crate
cargo test --workspace              # 165 tests across the workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo fmt --all --check
cargo deny check                    # cargo install cargo-deny --locked
cargo run -p lockdown-cli -- code "otpauth://totp/Example:me?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
cargo run -p lockdown-cli -- --root /tmp/snds/identity init            # creates the identity and a vault
echo 'hunter2' | cargo run -p lockdown-cli -- --root /tmp/snds/identity add login --site https://example.com --username me --password-stdin
cargo run -p lockdown-cli -- --root /tmp/snds/identity list
cargo run -p lockdown-server -- --data /tmp/lockdown-server   # listens on 127.0.0.1:8787 (--listen, LOCKDOWN_LISTEN)
echo 'a long account password' | cargo run -p lockdown-cli -- --root /tmp/snds/identity account register --server http://127.0.0.1:8787 --login me@example.com --password-stdin   # prints the recovery kit: a Secret Key and a recovery code; keep the page
cargo run -p lockdown-cli -- --root /tmp/snds/identity sync                  # checks the server's public log before and after
cargo run -p lockdown-cli -- --root /tmp/snds/identity device list
cargo run -p lockdown-cli -- --root /tmp/snds/identity attach <item-id> ./passport.pdf   # a file, sealed in chunks under its own key
cargo run -p lockdown-cli -- --root /tmp/snds/identity attachments <item-id>
cargo run -p lockdown-cli -- --root /tmp/snds/identity fetch <item-id> passport.pdf --out ./passport-copy.pdf
cargo run -p lockdown-cli -- --root /tmp/snds/identity audit                 # every log entry about this account, verified
cargo run -p lockdown-cli -- --root /tmp/snds/identity checkpoint            # a signed page to keep or verify on another device
```

A second machine with nothing on it comes back with the recovery kit: `recover --server … --login … --password-stdin --kit-stdin`, giving the password, the Secret Key and the recovery code one per line; it enrols and pulls the vault. A machine that already holds the identity uses `account login` (with `--secret-key-stdin` on an account made before the kit existed). The Secret Key from the kit is needed beside the password to open the account on any new device. A lost device is cut off with `device revoke <id>`. `checkpoint --verify FILE` on a second device says whether the two saw the same server. The server is plain HTTP only on localhost; put TLS in front of it anywhere else (05-self-host §3).

CI (`.github/workflows/ci.yml`) runs the same four checks on Ubuntu and macOS, plus `cargo-deny`, plus the wasm build and the browser red team.

## Desktop shell

`apps/desktop` is the Tauri 2 window around the same core: React 19 and `@unicron/ui` on the web side, `lockdown-app` (`crates/app`) on the Rust side, one Tauri command per operation. It shares the CLI's data directory and device key, so the window and `lockdown` on one machine are one device. The vault opens through the device keystore (D11); the account password appears only to join or recover. Secrets reach the webview as bytes and only by field; **Copy** goes from the core to the clipboard without passing through the webview and clears itself after 30 seconds; the idle, hidden-window and sleep timers that lock the vault run in `lockdown-app`, not in the UI. The dangerous parts of the UI (reveal, copy, a code, a protected item, large type, approvals, the risk tier) are unicron's six security components, bound to the core through one adapter module each; layout and colour are unicron defaults under the design brief ([`docs/plan/11-desktop-design-brief.md`](docs/plan/11-desktop-design-brief.md)). Every kind a person makes by hand (logins, codes, cards, notes, Wi-Fi, identities, documents, bank accounts, crypto wallets, SSH keys, API keys, servers, databases, licences, memberships, custom items) has one editor drawn from the core's per-kind templates, with a password generator in the core; ⌘K or Ctrl+K opens the quick-access palette.

```sh
cd apps/desktop && pnpm install
pnpm tauri dev                      # Linux needs WebKitGTK: libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libayatana-appindicator3-dev libdbus-1-dev
pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm ds:ratchet
cargo clippy -p lockdown-desktop --features shell --all-targets -- -D warnings
```

The Tauri half sits behind the crate's `shell` feature, so the root `cargo … --workspace` gates stay pure Rust; `tauri dev`/`tauri build` turn it on through `tauri.conf.json`. Details, the command surface and the decisions proposed: [`docs/plan/10-desktop-shell.md`](docs/plan/10-desktop-shell.md).

## Plan and research

Start with [docs/plan/00-big-picture.md](docs/plan/00-big-picture.md). The plan set (00–07 plus [`decisions.md`](docs/plan/decisions.md)) is the source of truth; the research in [`docs/research/2026-10-15/`](docs/research/2026-10-15/) is its evidence, beginning with [the brief](docs/research/2026-10-15/brief.md). Where the fact-check (`verification.json`) disagrees with a research report, the fact-check wins.

## Licence

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
