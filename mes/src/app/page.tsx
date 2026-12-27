import { getState } from "@/lib/mes";
import { MesApp } from "./mes-app";

export const dynamic = "force-dynamic";

export default async function Page() {
  const state = await getState();
  return <MesApp initial={state} />;
}
