import { NextResponse } from "next/server";
import { createOrder } from "@/lib/mes";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const result = await createOrder(body);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "开单失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
