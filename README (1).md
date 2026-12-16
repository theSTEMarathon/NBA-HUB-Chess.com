# NBA HUB Chess Academy

A chess training site that runs entirely in the browser: Stockfish games, lessons, puzzles, Firebase sign-in and live chat. It needs no server, so it can be hosted on GitHub Pages.

## Turn on sign-in and chat

The chess side works straight away. Sign-in and chat need a free Firebase project.

1. Go to https://console.firebase.google.com and create a project.
2. **Authentication > Get started > Sign-in method:** turn on **Email/Password** and **Google**.
3. **Realtime Database > Create database:** choose a location near your players and start in **locked mode**.
4. **Realtime Database > Rules:** replace everything with the contents of `database.rules.json`, then click **Publish**.
5. **Project settings > General > Your apps:** add a web app (the `</>` icon). Copy its values into `firebase-config.js`. If `databaseURL` is missing, copy the address shown at the top of the Realtime Database page.
6. **Authentication > Settings > Authorized domains:** add `YOUR-USERNAME.github.io`. Add `localhost` too if you want to test on your computer.

The values in `firebase-config.js` are meant to be public. The published rules are what protect the data. Never upload a Firebase service-account key.

## Put it on GitHub Pages

1. Upload the files to a GitHub repository, with `index.html` at the top level.
2. In the repository, open **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`.

Do not upload `store.json`.

## Test on your computer

Run this in the project folder, then open http://localhost:8000. Opening `index.html` by double-clicking will not work.

```
python3 -m http.server 8000
```

## Looking after the chat

- **Who can join:** people with a verified email address and a username. Google accounts count as verified.
- **Limits:** 280 characters a message, and about two seconds between messages.
- **Swearing:** blocks the message and permanently bans the account. The word list is in `word-filter.js` and `database.rules.json`; change both, then publish the rules again.
- **Lift a ban:** in the Realtime Database, delete that person's entry under `bans`.
- **Make yourself a moderator:** copy your User UID from **Authentication > Users**. In the Realtime Database, add `admins`, then your UID under it with the value `true`. Reload the site and each message gets a **Remove** button.

A word filter cannot catch everything. If children use the chat, have an adult watching it.

## Files

| File | What it does |
| --- | --- |
| `index.html`, `style.css` | The page and its design |
| `script.js` | Chess games, lessons, puzzles and ratings |
| `ui.js` | Menu and parallax scrolling |
| `firebase-config.js` | Your Firebase settings |
| `firebase-auth.js` | Sign-up, sign-in and usernames |
| `chat.js`, `word-filter.js` | Live chat |
| `database.rules.json` | Security rules to paste into Firebase |

The old Node server and its leftovers are no longer used: `server.js`, `.env.example`, `store.json`, `package.json`, `package-lock.json`, `.package-lock.json`, `index.js`, `index.cjs`, `index.d.ts`, `string-utils.js`, `tokenize-arg-string.js`, `yargs-parser.js`, `yargs-parser-types.js`.

## Credits

Stockfish 16 and Stockfish.js are GPLv3 (`Copying.txt`). Piece drawings are by Cburnett and Rfc1394, CC BY-SA 3.0. Fonts are Big Shoulders and Figtree, SIL Open Font License. Photo credits are on the page.
