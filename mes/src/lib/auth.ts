import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { sql } from "./db";

export type SessionUser = {
  id: number;
  account: string;
  name: string;
  role: string;
  department: string;
  phone: string;
  status: string;
};

export type SessionSupplier = {
  id: number;
  code: string;
  name: string;
};

const COOKIE = "mes_session";

export function roleLabel(role: string): string {
  const labels: Record<string, string> = {
    admin: "超级管理员",
    worker: "生产员工",
    warehouse: "仓管员",
    procurement: "采购员",
    prod_manager: "生产负责人",
    prod_clerk: "生产内勤",
    iqc: "来料检验员",
    qc: "生产质检",
    road_qc: "路试质检",
    after_sales: "售后",
  };
  return labels[role] ?? role;
}

export async function createSession(kind: "user" | "supplier", id: number): Promise<string> {
  const token = randomBytes(24).toString("hex");
  if (kind === "user") {
    await sql("insert into sessions (token, user_id, kind) values ($1, $2, 'user')", [token, id]);
  } else {
    await sql("insert into sessions (token, supplier_id, kind) values ($1, $2, 'supplier')", [token, id]);
  }
  const jar = await cookies();
  const proto = (await headers()).get("x-forwarded-proto") ?? "";
  jar.set(COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", secure: proto === "https" });
  return token;
}

export async function clearSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await sql("delete from sessions where token = $1", [token]);
  jar.delete(COOKIE);
}

export async function currentUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const rows = await sql<SessionUser>(
    `select u.id, u.account, u.name, u.role, u.department, u.phone, u.status
     from sessions s join users u on u.id = s.user_id
     where s.token = $1 and s.kind = 'user'`,
    [token],
  );
  const user = rows[0];
  if (!user || user.status !== "启用") return null;
  return user;
}

export async function currentSupplier(): Promise<SessionSupplier | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const rows = await sql<SessionSupplier>(
    `select sp.id, sp.code, sp.name
     from sessions s join suppliers sp on sp.id = s.supplier_id
     where s.token = $1 and s.kind = 'supplier'`,
    [token],
  );
  return rows[0] ?? null;
}

export function canAdmin(user: SessionUser): boolean {
  return user.role === "admin";
}

export function canManage(user: SessionUser): boolean {
  return ["admin", "prod_manager", "prod_clerk", "procurement", "warehouse"].includes(user.role);
}
