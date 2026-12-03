import { NextRequest } from "next/server";

/**
 * Tiny same-origin proxy for Spotify CDN images so drawing them on <canvas> never taints it.
 * Only Spotify image hosts are allowed; responses are CDN-cached.
 */
export const runtime = "nodejs";

const MAX_BYTES = 5 * 1024 * 1024;

function allowed(u: URL) {
  const h = u.hostname;
  return u.protocol === "https:" && (h === "i.scdn.co" || h.endsWith(".scdn.co") || h.endsWith(".spotifycdn.com"));
}

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("u");
  let url: URL;
  try {
    url = new URL(raw || "");
  } catch {
    return new Response("Bad url", { status: 400 });
  }
  if (!allowed(url)) return new Response("Host not allowed", { status: 403 });

  const upstream = await fetch(url.toString(), { redirect: "error" }).catch(() => null);
  if (!upstream || !upstream.ok) return new Response("Upstream error", { status: 502 });

  const type = upstream.headers.get("content-type") || "image/jpeg";
  if (!type.startsWith("image/")) return new Response("Not an image", { status: 415 });
  const len = Number(upstream.headers.get("content-length") || 0);
  if (len > MAX_BYTES) return new Response("Too large", { status: 413 });

  const buf = await upstream.arrayBuffer();
  if (buf.byteLength > MAX_BYTES) return new Response("Too large", { status: 413 });

  return new Response(buf, {
    headers: {
      "Content-Type": type,
      "Cache-Control": "public, max-age=86400, s-maxage=604800, immutable",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
