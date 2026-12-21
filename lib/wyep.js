// WYEP playlists, from the NPR "Cadence" widget embedded on wyep.org (unofficial API, no key).
// Plain fetch only, so this runs in Node and in Cloudflare Workers.

const CHANNEL = "d969d497-6e65-4dba-9da9-637bb8006c44"; // WYEP 91.3
const API = `https://cadence.nprstations.org/api/cadence/widget/${CHANNEL}`;

async function getJson(url, body) {
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`WYEP request failed: ${res.status} ${res.statusText}`);
  return res.json();
}

/** All WYEP show names and ids: [{ programId, programName }] */
export const getShows = () => getJson(`${API}/programs`);

/**
 * Songs a show played on a date (YYYY-MM-DD, station time).
 * Returns { show, date, songs: [{ song, artist, album }] }; songs is empty if it didn't air that day.
 */
export async function getShowSongs(date, showName = "Slacker Rewind") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Date must look like 2025-10-24, got "${date}"`);
  const shows = await getShows();
  const program = shows.find((p) => p.programName.toLowerCase() === showName.toLowerCase());
  if (!program) throw new Error(`No WYEP show called "${showName}"`);

  // One request returns one whole day of this show.
  const page = await getJson(`${API}/songs`, { cursor: `${date}T00:00:00`, program: program.programId, size: 100 });
  const songs = page.songs
    .filter((s) => s.start.local.startsWith(date))
    .map(({ song }) => ({ song: song.title, artist: song.artist.filter(Boolean).join(", "), album: song.album }));

  return { show: program.programName, date, songs };
}

/** Most recent Friday (today if it's Friday), as YYYY-MM-DD in local time. */
export function lastFriday(now = new Date()) {
  const d = new Date(now);
  d.setDate(d.getDate() - ((d.getDay() + 2) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
