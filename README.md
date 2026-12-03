# Wrapped Reel — Your Music Wrapped (Spotify File)

Turn your Spotify listening into a **25-second vertical video** (1080×1920, 30 fps), styled like a glitchy concert poster: near-black with cobalt glow, a vertical "shower glass" strip distortion, thermal-red accents.

Lightweight by design: **no database and no server-side rendering of video.** Every frame is drawn on a `<canvas>` in the browser and encoded to MP4 with WebCodecs + [`mp4-muxer`](https://github.com/Vanilagy/mp4-muxer). If WebCodecs is missing, it falls back to MediaRecorder (WebM, realtime).

## Data sources

| Mode | How | Notes |
|---|---|---|
| **Quick** | Log in with Spotify (Auth Code + PKCE, scopes `user-top-read user-read-recently-played`) | Top 10 artists/tracks (`long_term`) + last 50 plays. **Estimate only**: Spotify's API has no minutes or play counts, so minutes are extrapolated from your recent listening. |
| **Accurate** | Drop your *Extended streaming history* JSON files | Parsed **in the browser only**, never uploaded. Filters to 2026, skips plays under 30 s, and computes total minutes, top 5 tracks/artists by play count, top month, most active hour, and unique artists. |
| **Sample** | One button | Fictional artists with procedurally generated artwork. No login needed. |

All three are normalized into one `WrappedData` type (`lib/types.ts`), so the video code doesn't know which source was used.

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in values (see below)
npm run dev -- -H 127.0.0.1
```

Open **http://127.0.0.1:3000**. Spotify no longer accepts `localhost` redirect URIs, so use the loopback IP. If you open `localhost` by mistake, the login route redirects you to the right host.

Sample data and Accurate mode work without any env vars.

## Spotify Developer Dashboard setup

1. Go to <https://developer.spotify.com/dashboard> → **Create app**.
2. **Redirect URIs**: add each one exactly:
   - `http://127.0.0.1:3000/api/auth/callback` (local)
   - `https://<your-project>.vercel.app/api/auth/callback` (production)
3. **APIs used**: tick *Web API*.
4. Copy the **Client ID** and **Client secret** into your env vars.
5. **Development Mode limits.** New apps run in Development Mode:
   - Only **allowlisted users** can log in, **max 5**. Add them under *User Management* (name + Spotify account email).
   - The **app owner needs Spotify Premium** for the app to work in Development Mode.
   - Anyone else gets a 403. The app shows a clear "not on the allowlist" error and points them to Accurate mode or the sample.

### Env vars

| Name | Required | Description |
|---|---|---|
| `SPOTIFY_CLIENT_ID` | yes | From the dashboard |
| `SPOTIFY_CLIENT_SECRET` | recommended | Sent as HTTP Basic auth on server-side token requests together with the PKCE verifier. If Spotify rejects it, the server retries as a pure PKCE public client. |
| `SPOTIFY_REDIRECT_URI` | yes | Must match a dashboard redirect URI exactly |

Tokens are stored in an **httpOnly** cookie (`Secure` when the redirect URI is https, `SameSite=Lax`). They are refreshed automatically on the server and never reach client-side JavaScript.

## Deploy to Vercel (free Hobby plan)

1. Push this folder to a GitHub repo.
2. In Vercel, **Add New → Project** and import the repo. Framework preset: Next.js, with defaults.
3. Under **Settings → Environment Variables**, add `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_REDIRECT_URI=https://<your-project>.vercel.app/api/auth/callback`.
4. Deploy. Add the same redirect URI in the Spotify dashboard if you haven't yet.
5. Allowlist your testers in the Spotify dashboard (max 5).

Serverless usage is tiny: four short API routes (login, callback, data fetch, image proxy). Video rendering costs the server nothing.

## Getting your Extended streaming history

Spotify → Account → **Privacy settings** → *Download your data* → tick **Extended streaming history**. It arrives by email (can take days). Unzip it and drop the `Streaming_History_Audio_*.json` files onto the page. The older `StreamingHistory_music_*.json` (account data) format also works.

## Video timeline (25 s)

| Time | Scene |
|---|---|
| 0–3 s | "Your Music / Wrapped / SPOTIFY FILE" poster title (italic script, huge glowing serif, wide caps + date), neon flicker-in |
| 3–7 s | Minutes counting up fast, "MINUTES LISTENED" |
| 7–12 s | #1 artist image through the glitch-strip effect, name in wide-tracked caps |
| 12–18 s | Top 5 songs drop in one by one with covers |
| 18–22 s | Fun stat, e.g. "NIGHT OWL — 1 AM" with a 24-hour dial |
| 22–25 s | Summary poster card with date stamp "31.12.26" |

Scenes cross-dissolve, and a frame-wide strip glitch peaks on each change, so there are no hard cuts. The preview player (play/pause/scrub) and the exporter both call the same `renderFrame(ctx, assets, data, t)` in `lib/render/scenes.ts`.

## Export

- H.264 (High profile) at ~4 Mbps plus AAC at 128 kbps (Opus if AAC encoding isn't available). A 25 s file is about 12–13 MB, under the 15 MB target.
- Frames are rendered as fast as the encoder accepts them, often faster than realtime. The ceiling is your device's H.264 encoder.
- Fonts (self-hosted via `next/font`) and images are preloaded and colour-graded once before rendering.
- Spotify images go through `/api/image` (Spotify CDN hosts only) so the canvas is never tainted by CORS.

## Audio

- **Spotify audio is never embedded.**
- Bundled loop: `public/audio/reel-loop.wav` is an original piece synthesized by `scripts/make-loop.mjs` for this project and **dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)**. Regenerate it with `node scripts/make-loop.mjs`.
- Users can upload their own audio file (MP3/WAV/M4A/OGG). It is looped or trimmed to 25 s with fades. Only use audio you have rights to.

## Project layout

```
app/
  api/auth/{login,callback,logout}/route.ts   PKCE flow, httpOnly session cookie
  api/spotify/wrapped/route.ts                top artists/tracks + recently played
  api/image/route.ts                          Spotify-CDN-only image proxy
  page.tsx, layout.tsx, fonts.ts, globals.css
components/  App.tsx (UI), PreviewPlayer.tsx, ExportPanel.tsx
lib/
  types.ts           WrappedData
  history.ts         Extended streaming history parser (browser)
  normalize.ts       Quick mode → WrappedData
  sample.ts          sample data
  audio.ts           decode + 25 s mix (shared by preview and export)
  export.ts          WebCodecs/mp4-muxer, MediaRecorder fallback
  render/            assets (grading, procedural art), draw (text FX, strips), scenes (timeline)
scripts/make-loop.mjs   generates the CC0 loop
```

## Legal

Data from Spotify. **Wrapped Reel is not affiliated with, endorsed or sponsored by Spotify.** No real band names, logos or artwork ship with the app. Sample artists are fictional.
