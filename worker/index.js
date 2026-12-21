// Cloudflare Worker: a phone-friendly page that turns a WYEP show (or a pasted list) into a Spotify playlist.
//
// Routes
//   GET  /                 the page
//   GET  /api/shows        WYEP show names
//   GET  /api/songs        ?date=YYYY-MM-DD&show=Name -> { show, date, songs }
//   POST /api/search       { songs: [...] } (max 5) -> { results: [{ song, artist, match }] }
//   POST /api/playlist     { name, uris } -> { url, isNew }
//
// Searching is split into small batches because the Workers free plan allows 50 outside requests per call.
// Every request must come through Cloudflare Access (see README), unless ALLOW_UNPROTECTED=true for local dev.

import { createSpotify, NotLoggedInError } from "../lib/spotify.js";
import { getShows, getShowSongs } from "../lib/wyep.js";
import PAGE from "./page.js";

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

// ---------- Cloudflare Access ----------
// Access puts a signed token (JWT) in the Cf-Access-Jwt-Assertion header. We check its signature,
// audience and expiry, so the Worker stays locked even if someone reaches it without going through Access.

async function checkAccess(request, env) {
  if (env.ALLOW_UNPROTECTED === "true") return null; // local dev only (.dev.vars)
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
    return new Response("Not set up yet: turn on Cloudflare Access and set ACCESS_TEAM_DOMAIN and ACCESS_AUD (see README).", {
      status: 503,
    });
  }
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (token && (await verifyAccessJwt(token, env))) return null;
  return new Response("Forbidden", { status: 403 });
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
