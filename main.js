// Make a Spotify playlist from a JSON list of songs. Run `node main.js --help` for options.

import http from "node:http";
import fs from "node:fs/promises";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import { createSpotify, NotLoggedInError } from "./lib/spotify.js";

const args = process.argv.slice(2);

if (args.includes("--help") || args.includes("-h")) {
  console.log(`Make a Spotify playlist from a JSON list of songs.

Usage: node main.js [songs-file] [options]

  songs-file        JSON file of { song, artist, album } (default: songs.json)
  --name "Name"     playlist name (default: "Slacker Rewind <date from file name>")
  --dry-run         only search Spotify and show matches; no login, no playlist
  --login           log in to Spotify again (opens your browser)
  -h, --help        show this help

Examples:
  node main.js slacker-rewind-2025-10-24.json
  node main.js songs.json --name "My Playlist"
  node main.js slacker-rewind-2025-10-24.json --dry-run

The first run opens your browser to log in. Running again with the same name
updates that playlist instead of making a new one.
To get songs from WYEP, see: node wyep.js --help`);
  process.exit(0);
}

process.loadEnvFile(new URL("./.env", import.meta.url));

const PORT = 8888;
const REDIRECT_URI = `http://127.0.0.1:${PORT}/callback`;
const TOKEN_FILE = new URL("./.spotify-token.json", import.meta.url);

const dryRun = args.includes("--dry-run");
const nameIdx = args.indexOf("--name");
const songsFile =
  args.find((a, i) => !a.startsWith("--") && (nameIdx < 0 || i !== nameIdx + 1)) ?? "songs.json";
// A date in the file name (e.g. slacker-rewind-2025-10-31.json) goes into the default playlist name.
const fileDate = songsFile.match(/\d{4}-\d{2}-\d{2}/)?.[0];
const playlistName =
  nameIdx >= 0 ? args[nameIdx + 1] : fileDate ? `Slacker Rewind ${fileDate}` : "Slacker Rewind";

const fileStore = {
  async load() {
    try {
      return JSON.parse(await fs.readFile(TOKEN_FILE, "utf-8"));
    } catch {
      return null;
    }
  },
  save: (t) => fs.writeFile(TOKEN_FILE, JSON.stringify(t, null, 2), { mode: 0o600 }),
};

const spotify = createSpotify({ clientId: process.env.CLIENT_ID, clientSecret: process.env.CLIENT_SECRET, store: fileStore });

// Opens the browser, waits for Spotify to redirect back to 127.0.0.1:8888/callback.
function browserLogin() {
  const state = crypto.randomBytes(8).toString("hex");
  const authUrl = spotify.authorizeUrl(REDIRECT_URI, state);

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, REDIRECT_URI);
      if (url.pathname !== "/callback") return res.writeHead(404).end();

      const finish = (msg, err) => {
        res.writeHead(err ? 400 : 200, { "Content-Type": "text/plain" }).end(msg);
        server.close();
        if (err) reject(err);
      };

      if (url.searchParams.get("state") !== state) return finish("State mismatch.", new Error("State mismatch"));
      if (url.searchParams.get("error")) {
        return finish("Login cancelled.", new Error(`Spotify said: ${url.searchParams.get("error")}`));
      }
      try {
        await spotify.exchangeCode(url.searchParams.get("code"), REDIRECT_URI);
        finish("Logged in! You can close this tab and go back to the terminal.");
        resolve();
      } catch (e) {
        finish("Login failed, check the terminal.", e);
      }
    });

    server.on("error", reject);
    server.listen(PORT, "127.0.0.1", () => {
      console.log("\nOpening Spotify login in your browser. If it doesn't open, visit:\n" + authUrl + "\n");
      execFile("open", [authUrl], () => {});
    });
  });
}

async function main() {
  if (args.includes("--login")) {
    await browserLogin();
    return console.log("Logged in. Saved to .spotify-token.json");
  }

  const songs = JSON.parse(await fs.readFile(songsFile, "utf-8"));
  console.log(`Read ${songs.length} songs from ${songsFile}`);

  if (dryRun) {
    spotify.useAppOnly(); // search doesn't need a user login
  } else if (!(await fileStore.load())) {
    await browserLogin();
  }

  const uris = [];
  const missing = [];
  for (const s of songs) {
    const t = await findWithLoginRetry(s);
    if (t) {
      console.log(`  ✓ ${s.song} — ${s.artist}  →  ${t.name} — ${t.artists}`);
      uris.push(t.uri);
    } else {
      console.log(`  ✗ ${s.song} — ${s.artist}  (not found)`);
      missing.push(s);
    }
  }
  console.log(`\nFound ${uris.length}/${songs.length}.`);

  if (dryRun) return console.log("Dry run: no playlist changed.");
  if (!uris.length) return console.log("Nothing to add.");

  const playlist = await spotify.savePlaylist(playlistName, uris);
  console.log(`${playlist.isNew ? "Created" : "Updated"} "${playlistName}": ${playlist.url ?? playlist.id}`);
  if (missing.length) console.log(`Not found on Spotify: ${missing.map((s) => `${s.song} (${s.artist})`).join("; ")}`);
}

// If the saved login stopped working, log in again once and carry on.
async function findWithLoginRetry(s) {
  try {
    return await spotify.findTrack(s);
  } catch (e) {
    if (!(e instanceof NotLoggedInError) || dryRun) throw e;
    console.log(e.message);
    await browserLogin();
    return spotify.findTrack(s);
  }
}

main().catch((e) => {
  console.error("\nError:", e.message);
  process.exit(1);
});
