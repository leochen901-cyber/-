import { NextResponse } from "next/server";
import { handleApi } from "@/lib/api";

export const dynamic = "force-dynamic";

async function run(request: Request, slug: string[]) {
  try {
    return await handleApi(request, slug);
  } catch (error) {
    const message = error instanceof Error ? error.message : "操作失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function GET(request: Request, context: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await context.params;
  return run(request, slug);
}

export async function POST(request: Request, context: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await context.params;
  return run(request, slug);
}
