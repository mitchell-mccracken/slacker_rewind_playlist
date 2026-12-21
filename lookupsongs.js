import axios from "axios";
import SpotifyWebApi from "spotify-web-api-node";
import dotenv from "dotenv";
import fs from "fs/promises";

dotenv.config();

const clientId = process.env.CLIENT_ID;
const clientSecret = process.env.CLIENT_SECRET;
const redirectUri = "http://127.0.0.1:8888/callback";

const spotifyApi = new SpotifyWebApi({
  clientId,
  clientSecret,
  redirectUri,
});

// Step 1: Get an access token
const getAccessToken = async () => {
  try {
    const response = await axios.post(
      "https://accounts.spotify.com/api/token",
      new URLSearchParams({
        grant_type: "client_credentials",
        client_id: clientId,
        client_secret: clientSecret,
      }),
      {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
      }
    );

    const accessToken = response.data.access_token;
    spotifyApi.setAccessToken(accessToken);
    console.log("Access Token:", accessToken);
    return accessToken;
  } catch (error) {
    console.error("Error fetching access token:", error.response?.data || error.message);
    throw error;
  }
};

// Step 2: Search for songs and get their Spotify IDs
const searchSongs = async () => {
  try {
    const data = await fs.readFile("./songs.json", "utf-8");
    const songs = JSON.parse(data);

    for (const { song, artist } of songs) {
      const result = await spotifyApi.searchTracks(`track:${song} artist:${artist}`, { limit: 1 });
      if (result.body.tracks.items.length > 0) {
        const track = result.body.tracks.items[0];
        console.log(`Found: ${track.name} by ${track.artists.map(a => a.name).join(", ")} - ID: ${track.id}`);
      } else {
        console.log(`No results for: ${song} by ${artist}`);
      }
    }
  } catch (error) {
    console.error("Error searching for songs:", error.message);
  }
};

// Execute the process
const main = async () => {
  await getAccessToken();
  await searchSongs();
};

main();