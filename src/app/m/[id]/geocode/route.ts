import { NextResponse } from "next/server";
import { currentSessionToken } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { geocodeQueryForTokenLink } from "@/server/geocoder/geocode-service";
import { noStore } from "@/server/http/no-store";
import { frameOperationForMobileSession } from "@/server/mobile/mobile-view";

/** Adresssuche der Mobilansicht, mit dem Limit der login-freien Ansichten. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const token = await currentSessionToken();
  if (!(await frameOperationForMobileSession(getDb(), token, id))) {
    return noStore(new NextResponse("Kein Zugang", { status: 403 }));
  }
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return noStore(NextResponse.json(await geocodeQueryForTokenLink(q)));
}
