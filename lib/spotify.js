// Spotify search + playlist helpers. Plain fetch only, so this runs in Node and in Cloudflare Workers.
//
// Uses the endpoints from Spotify's February 2026 API changes (/me/playlists, /playlists/{id}/items).
// The login is kept in `store` ({ load(), save(obj) }): a file for the CLI, Cloudflare KV for the Worker.

const API = "https://api.spotify.com/v1";

export class NotLoggedInError extends Error {}

export function createSpotify({ clientId, clientSecret, store }) {
  if (!clientId || !clientSecret) throw new Error("Missing Spotify CLIENT_ID or CLIENT_SECRET");
  const basicAuth = "Basic " + btoa(`${clientId}:${clientSecret}`);
  let current; // { access_token, refresh_token, expires_at }
  let appOnly = false;

  async function tokenRequest(params) {
    const res = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { Authorization: basicAuth, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(`Spotify token request failed: ${body.error_description || body.error}`);
    return body;
  }

  async function saveToken(t, oldRefresh) {
    current = {
      access_token: t.access_token,
      refresh_token: t.refresh_token ?? oldRefresh, // Spotify only sometimes sends a new one
      expires_at: Date.now() + (t.expires_in - 60) * 1000,
    };
    if (!appOnly) await store.save(current);
    return current.access_token;
  }

  async function accessToken() {
    if (current && Date.now() < current.expires_at) return current.access_token;
    if (appOnly) return saveToken(await tokenRequest({ grant_type: "client_credentials" }));
    const saved = current ?? (await store.load());
    if (!saved?.refresh_token) throw new NotLoggedInError("Not logged in to Spotify");
    if (Date.now() < saved.expires_at) return (current = saved).access_token;
    try {
      return await saveToken(
        await tokenRequest({ grant_type: "refresh_token", refresh_token: saved.refresh_token }),
        saved.refresh_token
      );
    } catch (e) {
      throw new NotLoggedInError(`Spotify login expired or was revoked (${e.message})`);
    }
  }

  async function api(path, { method = "GET", body } = {}) {
    const res = await fetch(path.startsWith("http") ? path : API + path, {
      method,
      headers: { Authorization: `Bearer ${await accessToken()}`, ...(body && { "Content-Type": "application/json" }) },
      body: body && JSON.stringify(body),
    });
    if (res.status === 429) {
      const wait = Math.min(Number(res.headers.get("retry-after") ?? 1), 10);
      await new Promise((r) => setTimeout(r, wait * 1000));
      return api(path, { method, body });
    }
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    if (!res.ok) {
      const hint =
        res.status === 403
          ? " (the Spotify app owner needs Premium, and your account must be under User Management in the developer dashboard)"
          : "";
      throw new Error(`Spotify ${method} ${path.split("?")[0]} failed: ${res.status} ${data.error?.message ?? text}${hint}`);
    }
    return data;
  }

  // Strip things like "(live)", "[MPS]", "- Remastered" that hurt search matches.
  const clean = (s) => s.replace(/\s*[\(\[].*?[\)\]]/g, "").replace(/\s+-\s+.*$/, "").replace(/’/g, "'").trim();
  // "The Mighty Mighty Bosstones" -> "mightymightybosstones", so small spelling differences still match.
  const norm = (s) => clean(s).toLowerCase().replace(/^the\s+/, "").replace(/&/g, "and").replace(/[^a-z0-9]/g, "");

  /** Best Spotify match for { song, artist }, or null. Up to 5 searches. Only accepts the right artist. */
  async function findTrack({ song, artist }) {
    const shortSong = clean(song).split(/\s+/).slice(0, 4).join(" "); // long titles often differ on Spotify
    const attempts = [
      `track:"${song}" artist:"${artist}"`,
      `track:"${clean(song)}" artist:"${clean(artist)}"`,
      `${clean(song)} ${clean(artist)}`,
      `${shortSong} ${clean(artist)}`,
      `artist:"${clean(artist)}" ${shortSong}`,
    ];
    const wantArtist = norm(artist);
    const wantTitle = norm(song);
    const pick = (t) => ({ name: t.name, artists: t.artists.map((a) => a.name).join(", "), uri: t.uri });
    let fallback = null; // right artist, different title (e.g. "Drive" vs "Driver 8"); used only if nothing better turns up

    for (const q of [...new Set(attempts)]) {
      const data = await api(`/search?${new URLSearchParams({ q, type: "track", limit: 10 })}`);
      const byArtist = (data.tracks?.items ?? []).filter((t) => t.artists.some((a) => norm(a.name) === wantArtist));
      // norm() drops "(Live)", "- 2010 Remaster" etc., so these still count as the same title.
      // Prefer studio versions unless the requested song is itself marked live.
      const exacts = byArtist.filter((t) => norm(t.name) === wantTitle);
      const exact = /\blive\b/i.test(song) ? exacts[0] : exacts.find((t) => !/\blive\b/i.test(t.name)) ?? exacts[0];
      if (exact) return pick(exact);
      fallback ??= byArtist.find((t) => !/\blive\b/i.test(t.name)) ?? byArtist[0] ?? null;
    }
    return fallback && pick(fallback);
  }

  /** Finds your playlist with this exact name, or creates a private one. */
  async function findOrCreatePlaylist(name) {
    const me = await api("/me");
    for (let url = "/me/playlists?limit=50"; url; ) {
      const page = await api(url);
      const existing = page.items.find((p) => p?.name === name && p.owner?.id === me.id);
      if (existing) return { id: existing.id, url: existing.external_urls?.spotify, isNew: false };
      url = page.next;
    }
    const created = await api("/me/playlists", {
      method: "POST",
      body: { name, public: false, description: "Made with spotify-helper" },
    });
    return { id: created.id, url: created.external_urls?.spotify, isNew: true };
  }

  /** Replaces the playlist's songs with these track URIs. */
  async function setPlaylistItems(playlistId, uris) {
    await api(`/playlists/${playlistId}/items`, { method: "PUT", body: { uris: uris.slice(0, 100) } });
    for (let i = 100; i < uris.length; i += 100) {
      await api(`/playlists/${playlistId}/items`, { method: "POST", body: { uris: uris.slice(i, i + 100) } });
    }
  }

  /** Creates or updates the playlist `name` to hold exactly these URIs. */
  async function savePlaylist(name, uris) {
    const playlist = await findOrCreatePlaylist(name);
    await setPlaylistItems(playlist.id, uris);
    return playlist;
  }

  return {
    findTrack,
    savePlaylist,
    /** Search-only mode: app credentials, no user login. */
    useAppOnly() {
      appOnly = true;
      current = undefined;
    },
    /** Finish a browser login: trade the ?code= from the redirect for a saved token. */
    async exchangeCode(code, redirectUri) {
      return saveToken(await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri }));
    },
    authorizeUrl(redirectUri, state) {
      return (
        "https://accounts.spotify.com/authorize?" +
        new URLSearchParams({
          client_id: clientId,
          response_type: "code",
          redirect_uri: redirectUri,
          scope: "playlist-modify-private playlist-modify-public playlist-read-private",
          state,
        })
      );
    },
  };
}
