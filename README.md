# Slacker Rewind playlist maker

Turn a WYEP radio show's playlist (default: [Slacker Rewind](https://www.wyep.org/show/slacker-rewind)), or any list of songs, into a Spotify playlist. Use it from the command line, or from your phone through a small Cloudflare Worker.

Needs Node 20.12+.

## Spotify setup (one time)

1. Create an app at the [Spotify developer dashboard](https://developer.spotify.com/dashboard). The account that owns it needs Spotify Premium.
2. In the app's settings:
   - add the redirect URI `http://127.0.0.1:8888/callback`
   - turn on **Web API**
   - add your Spotify account under **User Management**
3. Create a `.env` file in this folder:
   ```
   CLIENT_ID=your_client_id
   CLIENT_SECRET=your_client_secret
   ```

## Command line

Run `node wyep.js --help` or `node main.js --help` to see all options.

Get a show's songs from WYEP:

```bash
node wyep.js 2025-10-24            # saves slacker-rewind-2025-10-24.json
node wyep.js                       # most recent Friday
node wyep.js 2025-10-24 --print    # just list the songs, don't save
node wyep.js --show "Big Town Blues" 2025-11-15
node wyep.js --list-shows
```

Make the Spotify playlist:

```bash
node main.js slacker-rewind-2025-10-24.json
node main.js songs.json --name "My Playlist"
node main.js slacker-rewind-2025-10-24.json --dry-run   # search only, no login
node main.js --login                                     # log in to Spotify again
```

The first run opens your browser to log in to Spotify. After that, the login is saved in `.spotify-token.json`. The playlist is named after the date in the file name, for example "Slacker Rewind 2025-10-24". Running again with the same name updates that playlist instead of making a duplicate. Songs Spotify doesn't have are listed at the end.

### Song file format

```json
[{ "song": "Once in a While", "artist": "Dishwalla", "album": "And You Think You Know What Life's About" }]
```

You can write these by hand for any list of songs. `album` is optional.

## Phone version (Cloudflare Worker)

A page you can open on your phone: pick a date and show (or paste a list of songs), tap **Make playlist**, and get a link that opens in the Spotify app. It runs on Cloudflare's free plan, and Cloudflare Access puts an email login in front of it so only you can use it.

The Worker never does the Spotify browser login itself. It uses the login you already made on your computer, which you copy to Cloudflare with `npm run push-token`.

### Deploy (one time)

You need a Cloudflare account and a Spotify login on this computer (run `node main.js --login` once if `.spotify-token.json` doesn't exist).

1. Install and log in to Cloudflare:
   ```bash
   npm install
   npx wrangler login
   ```
2. Deploy. This creates the Worker, its storage, and its address, something like `https://spotify-helper.<your-subdomain>.workers.dev`. Until step 5 is done, the page answers "Not set up yet" to everyone.
   ```bash
   npm run deploy
   ```
3. Add your Spotify app keys (paste each one when asked):
   ```bash
   npx wrangler secret put CLIENT_ID
   npx wrangler secret put CLIENT_SECRET
   ```
4. Copy your Spotify login to the Worker:
   ```bash
   npm run push-token
   ```
5. Turn on Cloudflare Access:
   1. In the Cloudflare dashboard, go to **Workers & Pages → spotify-helper → Settings → Domains & Routes**, and turn on **Cloudflare Access** for the `workers.dev` address. When it asks, set it so only your email address can get in.
   2. Open **Zero Trust → Access → Applications → spotify-helper** and copy the **Application Audience (AUD) Tag**.
   3. Find your team domain under **Zero Trust → Settings**. It looks like `yourteam.cloudflareaccess.com`.
   4. Put both in `wrangler.jsonc` under `vars` (`ACCESS_AUD` and `ACCESS_TEAM_DOMAIN`), then deploy again:
      ```bash
      npm run deploy
      ```
6. Open the address on your phone. Sign in with the code Cloudflare emails you, then use **Share → Add to Home Screen** to get an app icon.

### Updating

After changing code, run `npm run deploy`. If the phone page says you're not logged in to Spotify, run `node main.js --login` and then `npm run push-token`.

### Local testing

Create `.dev.vars` (it's git-ignored) with your Spotify keys and `ALLOW_UNPROTECTED=true`, which turns off the Access check locally:

```
CLIENT_ID=...
CLIENT_SECRET=...
ALLOW_UNPROTECTED=true
```

Then:

```bash
npm run push-token:local
npm run dev
```

and open http://127.0.0.1:8787. Never set `ALLOW_UNPROTECTED` on the deployed Worker.

## Project layout

| Path | What it is |
|---|---|
| `lib/wyep.js` | Gets WYEP show playlists |
| `lib/spotify.js` | Spotify search, login refresh, playlist create/update |
| `wyep.js`, `main.js` | Command-line tools |
| `worker/index.js` | Cloudflare Worker: API routes and the Access check |
| `worker/page.js` | The phone page |

## Troubleshooting

- **Invalid redirect URI**: the URI in the Spotify dashboard must match exactly, using `127.0.0.1` and not `localhost`.
- **403 from Spotify**: the app owner needs Premium, or your account isn't under User Management.
- **"Forbidden" on the phone page**: you're not signed in through Cloudflare Access, or `ACCESS_AUD`/`ACCESS_TEAM_DOMAIN` don't match the Access application.
- **Login problems**: run `node main.js --login`, then `npm run push-token`.

WYEP playlists come from an unofficial NPR widget API, which could change without notice.
