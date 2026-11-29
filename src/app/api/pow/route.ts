import { NextRequest, NextResponse } from "next/server";
import { issuePowChallenge } from "@/lib/pow";
import { rateLimited, clientIp, TOO_MANY } from "@/lib/rate-limit";

// Görünmez doğrulama bulmacası (src/lib/pow-core.ts) — herkese açık formlar gönderirken alır.
export async function GET(req: NextRequest) {
  if (rateLimited("pow", clientIp(req), 60, 3600000)) return NextResponse.json(TOO_MANY, { status: 429 });
  return NextResponse.json(issuePowChallenge(), { headers: { "Cache-Control": "no-store" } });
}
