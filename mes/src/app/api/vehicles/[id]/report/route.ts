import { NextResponse } from "next/server";
import { reportVehicle } from "@/lib/mes";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const vehicleId = Number(id);
    if (!Number.isInteger(vehicleId)) throw new Error("车辆编号不对");
    await reportVehicle(vehicleId, await request.json());
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "报工失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
