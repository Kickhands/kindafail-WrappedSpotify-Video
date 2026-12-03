import { NextRequest, NextResponse } from "next/server";
import { PKCE_COOKIE, appOrigin, cookieOptions, exchangeCode, writeSession } from "@/lib/spotify-server";

export const dynamic = "force-dynamic";

function back(req: NextRequest, query: string) {
  const res = NextResponse.redirect(new URL(`/?${query}`, appOrigin(req)));
  res.cookies.set(PKCE_COOKIE, "", { ...cookieOptions(0), maxAge: 0 });
  return res;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const err = sp.get("error");
  if (err) {
    return back(req, `error=${err === "access_denied" ? "denied" : "auth"}&message=${encodeURIComponent(err)}`);
  }

  const code = sp.get("code");
  const state = sp.get("state");
  let stored: { verifier: string; state: string } | null = null;
  try {
    stored = JSON.parse(req.cookies.get(PKCE_COOKIE)?.value || "null");
  } catch {
    stored = null;
  }
  if (!code || !stored || stored.state !== state) {
    return back(req, `error=auth&message=${encodeURIComponent("Login session expired or state mismatch. Please try again.")}`);
  }

  try {
    const session = await exchangeCode(code, stored.verifier);
    const res = back(req, "connected=1");
    writeSession(res, session);
    return res;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Token exchange failed";
    return back(req, `error=auth&message=${encodeURIComponent(msg)}`);
  }
}
