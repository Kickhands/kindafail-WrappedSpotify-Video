import { NextRequest, NextResponse } from "next/server";
import {
  ConfigError,
  PKCE_COOKIE,
  authorizeUrl,
  challengeFor,
  cookieOptions,
  getConfig,
  randomString,
  requestOrigin,
} from "@/lib/spotify-server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const origin = requestOrigin(req);
  let redirectUri: string;
  try {
    redirectUri = getConfig().redirectUri;
  } catch (e) {
    const msg = e instanceof ConfigError ? e.message : "Server misconfigured";
    return NextResponse.redirect(new URL(`/?error=config&message=${encodeURIComponent(msg)}`, origin));
  }

  // Cookies are per-host: make sure the login starts on the same origin the callback will land on
  // (e.g. user opened http://localhost:3000 but the redirect URI is http://127.0.0.1:3000).
  const target = new URL(redirectUri);
  if (target.origin !== origin) {
    return NextResponse.redirect(new URL("/api/auth/login", target.origin));
  }

  const verifier = randomString(64);
  const state = randomString(16);
  const challenge = await challengeFor(verifier);

  const res = NextResponse.redirect(authorizeUrl(state, challenge));
  res.cookies.set(PKCE_COOKIE, JSON.stringify({ verifier, state }), cookieOptions(600));
  return res;
}
