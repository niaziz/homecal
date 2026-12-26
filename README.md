# HomeCal

An offline calendar for your iPhone and your computer's browser. The two sync directly over your own Wi-Fi. There is no account and no cloud.

## Computer

Needs [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

Open <http://localhost:47321>. The browser keeps its own copy, so the page still opens and saves with no internet, and even with the helper stopped. The phone can sync only while the helper (`npm start`) is running.

To start the helper at login on a Mac (undo with `npm run autostart:off`; run it again after an update):

```bash
npm run autostart
```

## iPhone (iOS 16 or newer)

Apple requires every app to be signed with an Apple ID. A free one works, but the app stops opening after 7 days until you install it again; your calendar stays on the phone. A paid developer account lasts a year.

**With a Mac and Xcode:**

1. Plug in the iPhone and run `npm run ios`. Xcode opens.
2. Select **App**, then **Signing & Capabilities**, and choose your Apple ID as the team. If Xcode says the bundle identifier is taken, change it.
3. Choose your iPhone at the top and press Run. The phone may ask you to turn on Developer Mode and to trust your Apple ID in Settings.

**Without Xcode:** push this project to GitHub. The "iPhone app" workflow produces `HomeCal-unsigned.ipa`, which a tool such as Sideloadly or AltStore can sign and install.

## Pair

On the computer, open **Sync**. Point the iPhone Camera at the QR code, tap the link, and allow Local Network access. If your computer's firewall asks, allow incoming connections for Node.

## How sync works

- The phone syncs when opened, after each change, and every 10 seconds while open. iOS doesn't let it sync in the background.
- If both devices change the same event while apart, the later change wins. Changes to different events are all kept.
- Messages are encrypted with a key made from the pairing code. The helper answers only devices on the same network, and serves the web page only to its own computer.
- `npm start -- --new-code` makes a new pairing code and locks out paired phones.
- The computer's copy is `~/.homecal/calendar.json`. It isn't encrypted on disk. Back up that file to back up your calendar.

## Code

- `src/core`: repeating events, editing, merging, encryption. No UI, covered by `npm test`.
- `src/ui`, `src/store.ts`: the app, shared by phone and browser.
- `server`: the helper. `ios`: the Xcode project.
- `npm run dev` with the helper running gives live reload. Add `?phone` to the address to see the phone version.
