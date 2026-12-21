// Cloudflare Worker: a phone-friendly page that turns a WYEP show (or a pasted list) into a Spotify playlist.
//
// Routes
//   GET  /                 the page
//   GET  /apple-touch-icon.png   Home Screen icon (no password needed)
//   GET  /api/shows        WYEP show names
//   GET  /api/songs        ?date=YYYY-MM-DD&show=Name -> { show, date, songs }
//   POST /api/search       { songs: [...] } (max 5) -> { results: [{ song, artist, match }] }
//   POST /api/playlist     { name, uris } -> { url, isNew }
//
// Searching is split into small batches because the Workers free plan allows 50 outside requests per call.
//
// Protection (see README); every one that's configured must pass:
//   APP_PASSWORD (secret)                 -> /api/* needs an X-App-Password header with it
//   ACCESS_TEAM_DOMAIN + ACCESS_AUD       -> every request needs a valid Cloudflare Access sign-in
// With neither configured, the Worker refuses everything. ALLOW_UNPROTECTED=true skips all checks (local dev only).

import { createSpotify, NotLoggedInError } from "../lib/spotify.js";
import { getShows, getShowSongs } from "../lib/wyep.js";
import PAGE from "./page.js";
import ICON_BASE64 from "./icon.js";

const ICON_PNG = Uint8Array.from(atob(ICON_BASE64), (c) => c.charCodeAt(0));

const MAX_SEARCH_BATCH = 5; // up to 5 Spotify searches per song -> 25 requests per call
const TOKEN_KEY = "spotify-token";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });

export default {
  async fetch(request, env) {
    const denied = await checkAccess(request, env);
    if (denied) return denied;

    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;

    // Only accept JSON posts from this page (blocks other sites from submitting forms here).
    if (request.method === "POST") {
      const origin = request.headers.get("Origin");
      if ((origin && origin !== url.origin) || !request.headers.get("Content-Type")?.includes("application/json")) {
        return json({ error: "Bad request" }, 400);
      }
    }

    try {
      switch (route) {
        case "GET /":
          return new Response(PAGE, {
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Content-Security-Policy":
                "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:",
            },
          });

        // Home Screen icon (iPhone) and browser tab icon
        case "GET /apple-touch-icon.png":
        case "GET /apple-touch-icon-precomposed.png":
        case "GET /favicon.ico":
          return new Response(ICON_PNG, {
            headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" },
          });

        case "GET /api/shows":
          return json((await getShows()).map((p) => p.programName).sort((a, b) => a.localeCompare(b)));

        case "GET /api/songs":
          return json(await getShowSongs(url.searchParams.get("date") ?? "", url.searchParams.get("show") ?? undefined));

        case "POST /api/search": {
          const { songs } = await request.json();
          if (!Array.isArray(songs) || songs.length > MAX_SEARCH_BATCH) {
            return json({ error: `Send 1-${MAX_SEARCH_BATCH} songs at a time` }, 400);
          }
          const spotify = spotifyFor(env);
          const results = [];
          for (const s of songs) {
            if (typeof s?.song !== "string" || typeof s?.artist !== "string") return json({ error: "Bad song" }, 400);
            results.push({ song: s.song, artist: s.artist, match: await spotify.findTrack(s) });
          }
          return json({ results });
        }

        case "POST /api/playlist": {
          const { name, uris } = await request.json();
          if (typeof name !== "string" || !name.trim() || name.length > 100) return json({ error: "Bad playlist name" }, 400);
          if (!Array.isArray(uris) || !uris.length || uris.length > 500 || !uris.every((u) => /^spotify:track:[A-Za-z0-9]{22}$/.test(u))) {
            return json({ error: "Bad song list" }, 400);
          }
          const { url: link, isNew } = await spotifyFor(env).savePlaylist(name.trim(), uris);
          return json({ url: link, isNew });
        }

        default:
          return json({ error: "Not found" }, 404);
      }
    } catch (e) {
      if (e instanceof NotLoggedInError) {
        return json({ error: `${e.message}. On your computer run: node main.js --login, then npm run push-token` }, 401);
      }
      console.error(e);
      return json({ error: e.message }, 500);
    }
  },
};

function spotifyFor(env) {
  return createSpotify({
    clientId: env.CLIENT_ID,
    clientSecret: env.CLIENT_SECRET,
    store: {
      load: () => env.TOKENS.get(TOKEN_KEY, "json"),
      save: (t) => env.TOKENS.put(TOKEN_KEY, JSON.stringify(t)),
    },
  });
}

// ---------- Password + optional Cloudflare Access ----------
// Access puts a signed token (JWT) in the Cf-Access-Jwt-Assertion header. We check its signature,
// audience and expiry, so the Worker stays locked even if someone reaches it without going through Access.

const MIN_PASSWORD_LENGTH = 12;

async function checkAccess(request, env) {
  if (env.ALLOW_UNPROTECTED === "true") return null; // local dev only (.dev.vars)

  // Trim, so a newline or space picked up when the secret was pasted or piped in doesn't break it.
  const appPassword = (env.APP_PASSWORD ?? "").trim();
  const usePassword = Boolean(appPassword);
  const useAccess = Boolean(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD);
  if (!usePassword && !useAccess) {
    return new Response("Not set up yet: set a password with `npx wrangler secret put APP_PASSWORD` (see README).", {
      status: 503,
    });
  }
  if (usePassword && appPassword.length < MIN_PASSWORD_LENGTH) {
    return new Response(`APP_PASSWORD is too short; use at least ${MIN_PASSWORD_LENGTH} characters.`, { status: 503 });
  }

  if (useAccess) {
    const token = request.headers.get("Cf-Access-Jwt-Assertion");
    if (!token || !(await verifyAccessJwt(token, env))) return new Response("Forbidden", { status: 403 });
  }

  // The page itself holds no secrets; it asks for the password and sends it with each /api call.
  if (usePassword && new URL(request.url).pathname.startsWith("/api/")) {
    const given = (request.headers.get("X-App-Password") ?? "").trim();
    if (!(await sameText(given, appPassword))) {
      if (given) await new Promise((r) => setTimeout(r, 1000)); // slow down guessing
      return json({ error: given ? "Wrong password" : "Password needed", needPassword: true }, 401);
    }
  }
  return null;
}

// Compares two strings in constant time (by hashing first), so response timing doesn't leak the password.
async function sameText(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

let accessKeys;
let accessKeysAt = 0;

async function getAccessKeys(team, force = false) {
  if (force || !accessKeys || Date.now() - accessKeysAt > 3600_000) {
    const res = await fetch(`https://${team}/cdn-cgi/access/certs`);
    accessKeys = (await res.json()).keys ?? [];
    accessKeysAt = Date.now();
  }
  return accessKeys;
}

const b64urlBytes = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) =>
    c.charCodeAt(0)
  );
const b64urlJson = (s) => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

async function verifyAccessJwt(token, env) {
  try {
    const team = env.ACCESS_TEAM_DOMAIN.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    const [h, p, sig] = token.split(".");
    const header = b64urlJson(h);
    const payload = b64urlJson(p);

    if (header.alg !== "RS256") return false;
    if (![].concat(payload.aud).includes(env.ACCESS_AUD)) return false;
    if (payload.iss !== `https://${team}`) return false;
    if (!payload.exp || payload.exp * 1000 < Date.now()) return false;

    let jwk = (await getAccessKeys(team)).find((k) => k.kid === header.kid);
    if (!jwk) jwk = (await getAccessKeys(team, true)).find((k) => k.kid === header.kid); // keys rotated
    if (!jwk) return false;

    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlBytes(sig), new TextEncoder().encode(`${h}.${p}`));
  } catch {
    return false;
  }
}
