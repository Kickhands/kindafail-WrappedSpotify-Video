import { NextResponse } from "next/server";
import { clearSession } from "@/lib/spotify-server";

export const dynamic = "force-dynamic";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  clearSession(res);
  return res;
}
