# NBA HUB Chess Academy

A chess site that runs entirely in the browser: Stockfish games, live games against friends and random players, board themes, lessons, puzzles, Firebase sign-in and live chat. It needs no server, so it can be hosted on GitHub Pages.

## Turn on sign-in, online games and chat

Stockfish, lessons, puzzles and two players on one screen work straight away. Sign-in, online games and chat need a free Firebase project.

1. Go to https://console.firebase.google.com and create a project.
2. **Security > Authentication > Get started > Sign-in method:** turn on **Email/Password** and **Google**.
3. **Databases & Storage > Realtime Database > Create database:** choose a location near your players and start in **locked mode**.
4. **Realtime Database > Rules:** replace everything with the contents of `database.rules.json`, then click **Publish**. Do this again whenever that file changes.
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

## Playing a friend

- Choose **A friend online**, pick a colour and a clock, then send the link or the 6-character code. **Invite someone in chat** posts it with a **Join game** button.
- Both players need an account. Anyone else who opens the link can watch.
- A game survives a reload or a lost connection. Each player's first move does not use up any time.
- The rules only let a player move on their own turn. Each browser then checks the moves, the clocks and the result from the same record, so a tampered move loses the game.
- Games against friends do not change the rating.

## Playing a random player

Choose **A random player**, pick a time and press **Find a player**. You are paired with the next signed-in player who picked the same time, and you get a random colour. Both players need an account with a verified email address. These games do not change the rating.

- If someone is already waiting, you sit down at their game and it starts straight away. If nobody is, you wait and the game starts when someone joins. Keep the tab open while you wait.
- **Stop searching**, or switching to another screen, cancels the search. Closing the tab removes you from the waiting list.
- When two people search at the same moment, the one who started later joins the one who started earlier, so they always find each other.
- It uses the same game record as playing a friend, plus a small `lobby` list of games that are waiting. **Publish `database.rules.json` again** after updating, or searching will show an error.
- A game stays open only while its player is on the page. Games nobody joined can be deleted from the admin dashboard.

## Board themes

Under the board, **Board theme** has eight ready-made colour sets and two colour pickers for your own light and dark squares. The choice applies to every board on the site (games, lessons and puzzles) and is saved in that browser, so it does not follow someone to another device.

- The themes are listed at the top of `themes.js`. To add one, add a line with an `id`, a `name` and the two colours.
- The board's colours, frame and coordinate letters come from CSS variables, so a theme only sets those values. `style.css` keeps the original look as the default.

## Highlight reel

**Highlights** in the menu opens an animated recap of someone's own games: wins, rating, MVP piece, favourite square, first move, best checkmate and playing style. It is always available, updates after every game, and can cover all time, 30 days or 7 days. The last scene saves a picture to share.

- It uses finished Stockfish games and online games against friends, saved in that browser. Another device or browser has its own reel.
- Games finished before this was added count toward wins and rating, but have no moves, so they cannot appear in the piece, square or replay scenes.
- Someone with no games sees a sample reel.
- The scenes are in `reel.js` and the numbers come from `reel-stats.js`.

## Admin dashboard

`admin.html` shows who is online, every player, the chat and the newest games. From there an admin can:

- ban a player from chat with a reason, remove their messages, or lift a ban
- remove one message, clear the chat, or pause it so that only admins can post
- watch or delete a game

To make someone an admin:

1. They create an account on the site and verify their email.
2. They open `admin.html` on your site (add `admin.html` to the end of the address). It shows their ID with a **Copy ID** button.
3. In the Firebase console, open **Databases & Storage > Realtime Database > Data**. Add `admins`, then add that ID under it with the value `true`.

The page unlocks straight away, and admins get an **Admin** link in the site menu. Delete the ID to remove an admin. The database rules check this, so knowing the page address is not enough to get in. Admins can only be added in the Firebase console, never from the site.

The dashboard shows usernames, not emails. To see emails, reset a password or delete an account, use **Security > Authentication > Users** in the Firebase console.

## Looking after the chat

- **Who can join:** people with a verified email address and a username. Google accounts count as verified.
- **Limits:** 280 characters a message, and about two seconds between messages.
- **Swearing:** blocks the message and permanently bans the account. The word list is in `word-filter.js` and `database.rules.json`; change both, then publish the rules again.
- **Moderate:** use the admin dashboard, described above.

A word filter cannot catch everything. If children use the chat, have an adult watching it.

## Files

| File | What it does |
| --- | --- |
| `index.html`, `style.css` | The page and its design |
| `script.js` | Chess games, lessons, puzzles and ratings |
| `ui.js` | Menu and parallax scrolling |
| `firebase-config.js` | Your Firebase settings |
| `firebase-auth.js` | Sign-up, sign-in and usernames |
| `multiplayer.js` | Games against friends and random players |
| `themes.js` | Board themes and the theme picker |
| `chat.js`, `word-filter.js` | Live chat |
| `reel.js`, `reel.css`, `reel-stats.js` | Highlight reel |
| `admin.html`, `admin.js`, `admin.css` | Admin dashboard |
| `firebase-start.js`, `game-state.js` | Code shared by the site and the dashboard |
| `database.rules.json` | Security rules to paste into Firebase |

The `hero-`, `versus-`, `deep-` and `band` images are the parallax layers. `ball-spin` and the `piece-` images are used by the highlight reel. How each one moves is set by the `data-` values next to it in `index.html`, and `ui.js` explains them.

The old Node server and its leftovers are no longer used: `server.js`, `.env.example`, `store.json`, `package.json`, `package-lock.json`, `.package-lock.json`, `index.js`, `index.cjs`, `index.d.ts`, `string-utils.js`, `tokenize-arg-string.js`, `yargs-parser.js`, `yargs-parser-types.js`.

## Credits

Stockfish 16 and Stockfish.js are GPLv3 (`Copying.txt`). Piece drawings are by Cburnett and Rfc1394, CC BY-SA 3.0. Fonts are Big Shoulders and Figtree, SIL Open Font License. Photo credits are on the page.
