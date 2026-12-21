// Get a WYEP show's playlist for a date and save it as a songs file. Run `node wyep.js --help` for options.

import fs from "node:fs/promises";
import { getShows, getShowSongs, lastFriday } from "./lib/wyep.js";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

if (args.includes("--help") || args.includes("-h")) {
  console.log(`Get a WYEP show's playlist for a date and save it as a songs file.

Usage: node wyep.js [YYYY-MM-DD] [options]

  YYYY-MM-DD        date the show aired (default: most recent Friday)
  --show "Name"     which WYEP show (default: "Slacker Rewind")
  --print           just list the songs; don't save a file
  --out file.json   save to this file (default: <show>-<date>.json)
  --list-shows      list every WYEP show name
  -h, --help        show this help

Examples:
  node wyep.js 2025-10-24
  node wyep.js 2025-10-24 --print
  node wyep.js 2025-11-15 --show "Big Town Blues"

Then make the playlist with: node main.js <saved-file>   (see node main.js --help)`);
  process.exit(0);
}

async function main() {
  if (args.includes("--list-shows")) {
    (await getShows()).forEach((p) => console.log(p.programName));
    return;
  }

  const date = args.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) ?? lastFriday();
  const { show, songs } = await getShowSongs(date, flag("--show") ?? "Slacker Rewind").catch((e) => {
    throw new Error(e.message.startsWith("No WYEP show") ? `${e.message}. Try --list-shows.` : e.message);
  });

  if (!songs.length) {
    console.log(`No ${show} playlist on ${date}. (Slacker Rewind airs Fridays.)`);
    process.exit(1);
  }

  songs.forEach((s, i) => console.log(`${String(i + 1).padStart(2)}. ${s.song} — ${s.artist}`));

  if (args.includes("--print")) {
    console.log(`\n${songs.length} songs on ${show}, ${date} (not saved)`);
    return;
  }

  const slug = show.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const outFile = flag("--out") ?? `${slug}-${date}.json`;
  await fs.writeFile(outFile, JSON.stringify(songs, null, 2) + "\n");

  console.log(`\nSaved ${songs.length} songs to ${outFile}`);
  console.log(`Make the playlist with:  node main.js ${outFile} --name "${show} ${date}"`);
}

main().catch((e) => {
  console.error("Error:", e.message);
  process.exit(1);
});
