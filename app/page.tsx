import App from "@/components/App";
import { sans, serif, wide } from "./fonts";

export default function Page() {
  // Quick mode (Spotify login) only shows when the Spotify app is configured.
  // On Vercel, env vars are read at build time, so redeploy after adding them.
  const spotifyEnabled = Boolean(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_REDIRECT_URI);
  // Pass the self-hosted font family names to the canvas renderer.
  return (
    <App
      fonts={{ serif: serif.style.fontFamily, wide: wide.style.fontFamily, sans: sans.style.fontFamily }}
      spotifyEnabled={spotifyEnabled}
    />
  );
}
