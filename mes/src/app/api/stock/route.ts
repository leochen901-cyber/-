import { NextResponse } from "next/server";
import { receiveStock } from "@/lib/mes";

export async function POST(request: Request) {
  try {
    await receiveStock(await request.json());
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "入库失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
