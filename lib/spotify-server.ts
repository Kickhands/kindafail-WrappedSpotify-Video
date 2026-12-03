import "server-only";
import { NextRequest, NextResponse } from "next/server";

/** Server-only helpers for the Spotify Authorization Code + PKCE flow. */

export const SESSION_COOKIE = "wr_session";
export const PKCE_COOKIE = "wr_pkce";
export const SCOPES = "user-top-read user-read-recently-played";

const ACCOUNTS = "https://accounts.spotify.com";
const API = "https://api.spotify.com/v1";

export type Session = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number; // epoch ms
};

export class ConfigError extends Error {}

export function getConfig() {
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET || "";
  const redirectUri = process.env.SPOTIFY_REDIRECT_URI;
  if (!clientId || !redirectUri) {
    throw new ConfigError("Missing SPOTIFY_CLIENT_ID or SPOTIFY_REDIRECT_URI env vars.");
  }
  return { clientId, clientSecret, redirectUri };
}

/** The origin the browser actually used (req.url can be normalized to "localhost" in dev). */
export function requestOrigin(req: NextRequest): string {
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
  const proto = (req.headers.get("x-forwarded-proto") || req.nextUrl.protocol.replace(":", "")).split(",")[0];
  return `${proto}://${host}`;
}

/** Where to send the user after login: the redirect URI's origin, so cookies stay on one host. */
export function appOrigin(req: NextRequest): string {
  try {
    return new URL(getConfig().redirectUri).origin;
  } catch {
    return requestOrigin(req);
  }
}

export function isSecureCookie(): boolean {
  try {
    return new URL(process.env.SPOTIFY_REDIRECT_URI || "").protocol === "https:";
  } catch {
    return false;
  }
}

export function cookieOptions(maxAgeSec: number) {
  return {
    httpOnly: true,
    secure: isSecureCookie(),
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSec,
  };
}

/* ---------- PKCE ---------- */

function base64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomString(bytes = 48): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return base64url(arr);
}

export async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

export function authorizeUrl(state: string, challenge: string): string {
  const { clientId, redirectUri } = getConfig();
  const p = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    scope: SCOPES,
    redirect_uri: redirectUri,
    state,
    code_challenge_method: "S256",
    code_challenge: challenge,
    show_dialog: "false",
  });
  return `${ACCOUNTS}/authorize?${p.toString()}`;
}

/* ---------- Token requests ---------- */

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  error?: string;
  error_description?: string;
};

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const { clientId, clientSecret } = getConfig();
  const send = async (withSecret: boolean) => {
    const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded" };
    const body = new URLSearchParams({ ...params, client_id: clientId });
    if (withSecret) {
      headers.Authorization = "Basic " + Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    }
    const res = await fetch(`${ACCOUNTS}/api/token`, { method: "POST", headers, body, cache: "no-store" });
    const json = (await res.json().catch(() => ({}))) as TokenResponse;
    return { ok: res.ok, json };
  };
  // Confidential client + PKCE when a secret is configured; fall back to a pure PKCE public-client request.
  let r = await send(Boolean(clientSecret));
  if (!r.ok && clientSecret && r.json.error === "invalid_client") r = await send(false);
  if (!r.ok) {
    throw new Error(r.json.error_description || r.json.error || "Token request failed");
  }
  return r.json;
}

export async function exchangeCode(code: string, verifier: string): Promise<Session> {
  const { redirectUri } = getConfig();
  const t = await tokenRequest({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  });
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    expiresAt: Date.now() + (t.expires_in - 60) * 1000,
  };
}

export async function refreshSession(s: Session): Promise<Session> {
  if (!s.refreshToken) throw new Error("No refresh token");
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: s.refreshToken });
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token || s.refreshToken,
    expiresAt: Date.now() + (t.expires_in - 60) * 1000,
  };
}

/* ---------- Session cookie ---------- */

export function readSession(req: NextRequest): Session | null {
  const raw = req.cookies.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  try {
    const s = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Session;
    return s.accessToken ? s : null;
  } catch {
    return null;
  }
}

export function writeSession(res: NextResponse, s: Session) {
  const value = Buffer.from(JSON.stringify(s), "utf8").toString("base64url");
  res.cookies.set(SESSION_COOKIE, value, cookieOptions(60 * 60 * 24 * 30));
}

export function clearSession(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, "", { ...cookieOptions(0), maxAge: 0 });
}

/* ---------- Web API ---------- */

export class SpotifyApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function spotifyGet<T>(path: string, token: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const j = await res.json();
      msg = j?.error?.message || msg;
    } catch {
      /* body may be plain text */
    }
    throw new SpotifyApiError(res.status, msg);
  }
  return (await res.json()) as T;
}
