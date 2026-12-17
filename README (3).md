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
- **Admin panel:** only the developer emails in `admin-config.js` (and in `database.rules.json`) see an **Admin** button once they are signed in with a verified email. It lists players, bans and unbans them, bans by username with a reason, and shows who is online. Developers also get **Remove** and **Ban** buttons on chat messages.
- **Change who the developers are:** edit `DEV_EMAILS` in `admin-config.js` and the two email addresses in `database.rules.json` (they appear in every rule that mentions `email`), then publish the rules again. The page only decides what to show; the published rules are what actually stop anyone else.
- **Lift a ban:** use the Admin panel, or delete that person's entry under `bans` in the Realtime Database.
- **A ban stops chat only.** The player can still sign in and play. Blocking sign-in altogether needs Firebase Admin SDK or a Cloud Function.

## Day streak and Wrapped

Both are built from data saved in each player's own browser: finished games (already stored for the rating), plus a small daily log of solved puzzles and finished lessons (`nbaChessActivity`). Nothing is sent to Firebase.

- **Day streak:** a day counts when the player finishes a game, solves a puzzle or finishes a lesson. The streak survives until a whole day passes with nothing done. It shows in the header and in the Progress section.
- **Wrapped:** the button in the Progress section opens a story-style recap for the current year (the label updates itself each year; older years appear in a picker). Games from before this update count, but puzzles and lessons only count from the day it went live.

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
| `progress.js` | Day streak and the yearly Wrapped recap |
| `admin.js`, `admin-config.js`, `moderation.js` | Developer-only admin panel, who counts as a developer, ban and unban |
| `database.rules.json` | Security rules to paste into Firebase |

The old Node server and its leftovers are no longer used: `server.js`, `.env.example`, `store.json`, `package.json`, `package-lock.json`, `.package-lock.json`, `index.js`, `index.cjs`, `index.d.ts`, `string-utils.js`, `tokenize-arg-string.js`, `yargs-parser.js`, `yargs-parser-types.js`.

## Credits

Stockfish 16 and Stockfish.js are GPLv3 (`Copying.txt`). Piece drawings are by Cburnett and Rfc1394, CC BY-SA 3.0. Fonts are Big Shoulders and Figtree, SIL Open Font License. Photo credits are on the page.
