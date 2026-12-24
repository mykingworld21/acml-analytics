# ACML-Analytics live content

The ACML-Analytics Android app downloads two files from this repository each time it opens or is refreshed:

- `data.json`: the app's content, encrypted. It opens only with the passphrase
- `layout.html`: every screen of the app

Pushing a change to `main` updates the app without a reinstall. GitHub's cache can take about five minutes to show it.

The passphrase is typed once on each device, which then keeps a key made from it. The readable master copy, the passphrase and the key live outside this repository.

Before every push, run `node tools/check.js <private folder>`. It checks the readable master through the real layout and, only if everything passes, writes the locked `data.json`. Without a folder it just confirms that `data.json` is locked. `tools/lock.js` sets or changes the passphrase.

The app tests each download before showing it and keeps the last good copy, so a bad push cannot blank a phone.

Risk scores are judgements drawn from the public sources listed in the data. They are not audited ratings. This repository must never hold signing keys, the passphrase, or a readable copy of the data.

## Web and Mac versions

- `index.html`, `shell.js`, `sw.js`, `manifest.webmanifest`, `icons/`: the web app, served by GitHub Pages from `main`. It downloads and checks the same two files, and keeps the last good copy, still locked, in the browser.
- `mac/`: the Mac app, a small window around the same web files. `mac/build.sh <output folder>` builds it on a Mac; the "Mac app" workflow builds and tests it, along with Safari.

`node tools/test-web.js` tests the web app live, offline, locked and with bad downloads, using invented data. Data and layout changes reach both versions without a reinstall. Only a change to `mac/` or `shell.js` needs a new Mac app.
