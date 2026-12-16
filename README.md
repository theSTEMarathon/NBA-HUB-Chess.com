# NBA HUB Chess Academy

## Run locally

Live Server is not enough for live chat or authentication; both require the Node.js backend. From this folder, run:

```powershell
npm install
npm start
```

Then open `http://127.0.0.1:3000` and keep the server running. If PowerShell says `node` is not recognized, add the installed Node folder to the current terminal first:

```powershell
$env:Path = 'C:\Program Files\nodejs;' + $env:Path
```

## Configure Firebase sign-in

1. Create a Firebase project and register a web app. In Firebase Authentication, enable Email/Password and Google sign-in, and add `127.0.0.1` to the authorized domains (or `localhost` if you use that hostname).
2. Copy `.env.example` to `.env` and fill in the web-app values from Firebase Project settings. These web configuration values identify the Firebase project; they are not Admin credentials.
3. Configure Firebase Admin Application Default Credentials for the same project. For local development, use `gcloud auth application-default login`, or set `GOOGLE_APPLICATION_CREDENTIALS` in your local environment to the path of a private service-account JSON file. Never commit that credential file.
4. Restart the Node server and open the app at `http://127.0.0.1:3000`.

The browser uses Firebase in-memory persistence. Sign-up sends an email verification link; verify the address before logging in. The Node server verifies Firebase ID tokens with Firebase Admin, protects sign-in and sign-out with CSRF tokens, and issues an HttpOnly session cookie. Sessions are held in memory, so users must sign in again after a server restart. If Firebase or Admin credentials are not configured, the sign-in buttons stay disabled.

## Data, rating, and moderation

Chat messages and permanent Firebase-UID chat bans are stored under `data/`. The chat is intended for a small trusted group until deployed behind HTTPS with persistent storage and an appropriate moderation and account-recovery process. To make it reachable on a network, configure the hosting environment to bind `HOST=0.0.0.0` and provide HTTPS through a trusted host or reverse proxy; set `TRUST_PROXY=1` only when HTTPS terminates at a trusted proxy.

The rating is a local training estimate against approximate bot ratings, not an official Elo rating. Rated games hide in-app hints, analysis, review, position evaluations, and bot-strength changes. Unrated practice remains available for Stockfish study. Move quality alone cannot reliably prove external-engine use, so the app does not automatically ban players based on strong moves.
