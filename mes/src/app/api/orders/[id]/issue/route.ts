import { NextResponse } from "next/server";
import { issueOrder } from "@/lib/mes";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const orderId = Number(id);
    if (!Number.isInteger(orderId)) throw new Error("工单编号不对");
    return NextResponse.json(await issueOrder(orderId));
  } catch (error) {
    const message = error instanceof Error ? error.message : "开工失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
