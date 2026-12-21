// The phone page served at "/". Plain HTML + JS, no build step.
export default /* html */ `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#f6f5f1" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#16171a" media="(prefers-color-scheme: dark)">
<title>Playlist Maker</title>
<link rel="icon" type="image/png" href="/apple-touch-icon.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<!-- Home Screen: name under the icon, and open full-screen without Safari's address bar -->
<meta name="apple-mobile-web-app-title" content="Playlists">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<style>
  :root {
    --bg: #f6f5f1; --surface: #ffffff; --text: #1d1d1b; --muted: #6b6a66; --line: #e3e1da;
    --accent: #1a8a4a; --accent-text: #ffffff; --miss: #b4442f; --chip: #efede7;
    color-scheme: light;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #16171a; --surface: #1f2024; --text: #ecebe7; --muted: #9a9993; --line: #2f3035;
      --accent: #34b26b; --accent-text: #0d1a12; --miss: #e07a63; --chip: #2a2b30;
      color-scheme: dark;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: var(--bg); color: var(--text);
    font: 16px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    padding: max(20px, env(safe-area-inset-top)) 16px max(32px, env(safe-area-inset-bottom));
  }
  main { max-width: 520px; margin: 0 auto; }
  h1 { font-size: 22px; margin: 4px 0 16px; letter-spacing: -0.01em; }
  .tabs { display: flex; gap: 6px; background: var(--chip); padding: 4px; border-radius: 12px; margin-bottom: 16px; }
  .tabs button {
    flex: 1; border: 0; background: transparent; color: var(--muted); font: inherit; font-weight: 600;
    padding: 9px 0; border-radius: 9px; cursor: pointer;
  }
  .tabs button[aria-selected="true"] { background: var(--surface); color: var(--text); box-shadow: 0 1px 2px rgb(0 0 0 / .08); }
  .card { background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 16px; margin-bottom: 14px; }
  label { display: block; font-size: 13px; font-weight: 600; color: var(--muted); margin: 0 0 6px; }
  .field + .field { margin-top: 14px; }
  input, select, textarea {
    width: 100%; font: inherit; color: var(--text); background: var(--bg);
    border: 1px solid var(--line); border-radius: 10px; padding: 11px 12px;
  }
  input, select { display: block; min-width: 0; height: 48px; }
  /* iPhone Safari draws date pickers and dropdowns its own way (wider, taller, centered); turn that off. */
  input[type="date"], select { -webkit-appearance: none; appearance: none; text-align: left; }
  input[type="date"]::-webkit-date-and-time-value { text-align: left; margin: 0; }
  select {
    padding-right: 36px;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1.5l5 5 5-5' fill='none' stroke='%23888' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
    background-repeat: no-repeat; background-position: right 14px center;
  }
  textarea { min-height: 160px; resize: vertical; }
  input:focus, select:focus, textarea:focus { outline: 2px solid var(--accent); outline-offset: -1px; }
  .row { display: flex; gap: 10px; }
  .row > * { flex: 1; min-width: 0; }
  .row > .field { margin-top: 0; }
  .hint { font-size: 13px; color: var(--muted); margin: 6px 0 0; }
  .btn {
    display: block; width: 100%; border: 0; border-radius: 12px; padding: 14px; margin-top: 14px;
    font: inherit; font-weight: 700; cursor: pointer; background: var(--chip); color: var(--text);
  }
  .btn.primary { background: var(--accent); color: var(--accent-text); }
  .btn:disabled { opacity: .55; cursor: default; }
  .status { font-size: 14px; color: var(--muted); min-height: 1.4em; margin: 12px 2px 0; }
  .status.error { color: var(--miss); }
  ol { list-style: none; margin: 0; padding: 0; }
  li { display: flex; gap: 10px; padding: 9px 0; border-top: 1px solid var(--line); }
  li:first-child { border-top: 0; }
  .mark { width: 18px; flex: none; text-align: center; color: var(--muted); }
  .ok .mark { color: var(--accent); }
  .miss .mark { color: var(--miss); }
  .miss .title { text-decoration: line-through; text-decoration-color: var(--miss); }
  .title { font-weight: 600; }
  .sub { font-size: 13px; color: var(--muted); }
  .done { text-align: center; }
  .done a.btn { text-decoration: none; }
  .pw-row { display: flex; gap: 8px; align-items: center; }
  .pw-row input { flex: 1; min-width: 0; }
  .footer { text-align: center; margin-top: 24px; }
  .link { border: 0; background: none; color: var(--muted); font: inherit; text-decoration: underline; cursor: pointer; padding: 4px; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<main>
  <h1>Playlist Maker</h1>

  <form class="card" id="pw-card" hidden>
    <div class="field">
      <label for="pw">Password</label>
      <div class="pw-row">
        <input type="password" id="pw" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" required>
        <button type="button" class="link" id="pw-show">Show</button>
      </div>
      <p class="hint">Saved on this device after the first time.</p>
    </div>
    <button class="btn primary" type="submit">Unlock</button>
  </form>

  <div class="tabs" role="tablist">
    <button role="tab" aria-selected="true" data-tab="wyep">WYEP show</button>
    <button role="tab" aria-selected="false" data-tab="paste">Paste a list</button>
  </div>

  <section class="card" id="tab-wyep">
    <div class="field"><label for="date">Date</label><input type="date" id="date"></div>
    <div class="field"><label for="show">Show</label><select id="show"><option>Slacker Rewind</option></select></div>
    <button class="btn" id="load">Load songs</button>
  </section>

  <section class="card" id="tab-paste" hidden>
    <div class="field">
      <label for="paste">One song per line</label>
      <textarea id="paste" placeholder="Once in a While - Dishwalla&#10;Citysong - Luscious Jackson"></textarea>
      <p class="hint">Write each line as Song - Artist.</p>
    </div>
    <button class="btn" id="use-paste">Use this list</button>
  </section>

  <section class="card" id="playlist" hidden>
    <div class="field"><label for="name">Playlist name</label><input id="name" maxlength="100"></div>
    <button class="btn primary" id="make">Make playlist</button>
  </section>

  <p class="status" id="status" role="status"></p>

  <section class="card done" id="done" hidden>
    <div class="title" id="done-text"></div>
    <a class="btn primary" id="open" target="_blank" rel="noopener">Open in Spotify</a>
  </section>

  <section class="card" id="list-card" hidden><ol id="list"></ol></section>

  <p class="hint footer"><button type="button" class="link" id="forget">Forget password on this device</button></p>
</main>

<script>
const $ = (id) => document.getElementById(id);
const BATCH = 5;
let songs = [];
let busy = false;

function lastFriday() {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 2) % 7));
  return d.toLocaleDateString("en-CA"); // YYYY-MM-DD
}

function setStatus(text, isError = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", isError);
}

function setBusy(on) {
  busy = on;
  for (const id of ["load", "use-paste", "make"]) $(id).disabled = on;
}

// Password, remembered on this device (if the browser allows storage).
const PW_KEY = "playlist-maker-password";
let password = "";
try { password = localStorage.getItem(PW_KEY) || ""; } catch {}

function askPassword(message) {
  $("pw-card").hidden = false;
  $("pw").value = "";
  if (message) setStatus(message, true);
  $("pw").focus();
}

$("pw-show").addEventListener("click", () => {
  const hidden = $("pw").type === "password";
  $("pw").type = hidden ? "text" : "password";
  $("pw-show").textContent = hidden ? "Hide" : "Show";
});

$("pw-card").addEventListener("submit", (e) => {
  e.preventDefault();
  password = $("pw").value.trim();
  try { localStorage.setItem(PW_KEY, password); } catch {}
  $("pw-card").hidden = true;
  setStatus("");
  loadShows();
});

$("forget").addEventListener("click", () => {
  password = "";
  try { localStorage.removeItem(PW_KEY); } catch {}
  askPassword("");
});

async function api(path, body) {
  const headers = { "X-App-Password": password };
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch(path, body ? { method: "POST", headers, body: JSON.stringify(body) } : { headers });
  const data = await res.json().catch(() => ({ error: "Unexpected response (" + res.status + ")" }));
  if (res.status === 401 && data.needPassword) {
    password = "";
    try { localStorage.removeItem(PW_KEY); } catch {}
    askPassword(data.error + ".");
    throw new Error(data.error + ".");
  }
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function renderList() {
  const ol = $("list");
  ol.replaceChildren(...songs.map((s) => {
    const li = document.createElement("li");
    li.className = s.match === undefined ? "" : s.match ? "ok" : "miss";
    const mark = document.createElement("span");
    mark.className = "mark";
    mark.textContent = s.match === undefined ? "·" : s.match ? "✓" : "✗";
    const text = document.createElement("div");
    const title = document.createElement("div");
    title.className = "title";
    title.textContent = s.song;
    const sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = s.match === null ? s.artist + " · not on Spotify" : s.artist;
    text.append(title, sub);
    li.append(mark, text);
    return li;
  }));
  $("list-card").hidden = !songs.length;
}

function showSongs(list, name) {
  songs = list.map((s) => ({ song: s.song, artist: s.artist }));
  $("name").value = name;
  $("playlist").hidden = !songs.length;
  $("done").hidden = true;
  renderList();
}

// Tabs
document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll(".tabs button").forEach((x) => x.setAttribute("aria-selected", x === b));
  $("tab-wyep").hidden = b.dataset.tab !== "wyep";
  $("tab-paste").hidden = b.dataset.tab !== "paste";
}));

// WYEP
$("load").addEventListener("click", async () => {
  if (busy) return;
  setBusy(true);
  setStatus("Getting the playlist from WYEP…");
  try {
    const show = $("show").value;
    const date = $("date").value;
    const data = await api("/api/songs?" + new URLSearchParams({ date, show }));
    if (!data.songs.length) {
      showSongs([], "");
      setStatus("No " + data.show + " playlist on " + date + ".", true);
    } else {
      showSongs(data.songs, data.show + " " + date);
      setStatus(data.songs.length + " songs.");
    }
  } catch (e) {
    setStatus(e.message, true);
  } finally {
    setBusy(false);
  }
});

// Paste
$("use-paste").addEventListener("click", () => {
  const list = $("paste").value.split("\\n").map((line) => line.trim()).filter(Boolean).map((line) => {
    const m = line.match(/^(.*?)\\s+[-–—]\\s+(.*)$/) || line.match(/^(.*?)\\s+by\\s+(.*)$/i);
    return m ? { song: m[1].trim(), artist: m[2].trim() } : null;
  });
  const bad = list.filter((x) => !x).length;
  const good = list.filter(Boolean);
  showSongs(good, "Playlist " + new Date().toLocaleDateString("en-CA"));
  setStatus(good.length + " songs." + (bad ? " Skipped " + bad + " line(s) without “ - ”." : ""), !good.length);
});

// Make playlist
$("make").addEventListener("click", async () => {
  if (busy || !songs.length) return;
  const name = $("name").value.trim();
  if (!name) return setStatus("Give the playlist a name.", true);
  setBusy(true);
  $("done").hidden = true;
  songs.forEach((s) => delete s.match);
  renderList();
  try {
    for (let i = 0; i < songs.length; i += BATCH) {
      setStatus("Searching Spotify… " + i + "/" + songs.length);
      const { results } = await api("/api/search", { songs: songs.slice(i, i + BATCH) });
      results.forEach((r, j) => (songs[i + j].match = r.match));
      renderList();
    }
    const uris = songs.filter((s) => s.match).map((s) => s.match.uri);
    if (!uris.length) throw new Error("None of these songs were found on Spotify.");
    setStatus("Saving playlist…");
    const pl = await api("/api/playlist", { name, uris });
    const missing = songs.length - uris.length;
    $("done-text").textContent = (pl.isNew ? "Created" : "Updated") + " “" + name + "” with " + uris.length + " songs";
    $("open").href = pl.url;
    $("done").hidden = false;
    setStatus(missing ? missing + " song(s) weren't on Spotify." : "");
  } catch (e) {
    setStatus(e.message, true);
  } finally {
    setBusy(false);
  }
});

// Start
function loadShows() {
  api("/api/shows").then((names) => {
    $("show").replaceChildren(...names.map((n) => new Option(n, n, false, n === "Slacker Rewind")));
  }).catch((e) => setStatus(e.message, true));
}

$("date").value = lastFriday();
loadShows(); // asks for the password if it's needed
</script>
</body>
</html>`;
