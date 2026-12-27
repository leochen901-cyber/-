import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { canAdmin, clearSession, createSession, currentSupplier, currentUser, roleLabel, type SessionUser } from "./auth";
import { CRITICAL_PARTS, DEFAULT_STEPS } from "./constants";
import { sql } from "./db";
import { hashPassword, verifyPassword } from "./password";

type Row = Record<string, unknown>;

function ok(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

function text(value: unknown, max = 120): string {
  return String(value ?? "").trim().slice(0, max);
}

function num(value: unknown): number {
  return Number(value ?? 0);
}

async function body(request: Request): Promise<Row> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return {};
  return (await request.json()) as Row;
}

async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) throw new Error("请先登录");
  return user;
}

function requireRole(user: SessionUser, roles: string[], message: string) {
  if (!roles.includes(user.role)) throw new Error(message);
}

const STOCK_ROLES: Record<string, string[]> = {
  arrival: ["admin", "warehouse", "procurement"],
  inspect_pass: ["admin", "iqc", "qc"],
  inspect_fail: ["admin", "iqc", "qc"],
  inbound: ["admin", "warehouse"],
  requisition: ["admin", "warehouse", "worker", "prod_clerk", "prod_manager"],
  ship: ["admin", "warehouse"],
};

async function audit(actor: string, action: string, detail = "") {
  await sql("insert into audit_log (actor, action, detail) values ($1, $2, $3)", [actor, action, detail]);
}

async function nextCode(prefix: string, table: string, column: string): Promise<string> {
  const rows = await sql<{ n: string }>(`select count(*)::text as n from ${table}`);
  return `${prefix}${String(Number(rows[0]?.n ?? 0) + 1).padStart(6, "0")}`;
}

export async function handleApi(request: Request, slug: string[]) {
  const path = slug.join("/");
  const method = request.method;

  if (path === "auth/login" && method === "POST") {
    const input = await body(request);
    const account = text(input.account, 40);
    const password = String(input.password ?? "");
    const users = await sql<{ id: number; password_hash: string; status: string }>(
      "select id, password_hash, status from users where account = $1 or phone = $1",
      [account],
    );
    const user = users[0];
    if (!user || user.status !== "启用" || !verifyPassword(password, user.password_hash)) {
      return ok({ error: "账号或密码不对" }, 401);
    }
    await createSession("user", user.id);
    return ok({ ok: true });
  }

  if (path === "auth/logout" && method === "POST") {
    await clearSession();
    return ok({ ok: true });
  }

  if (path === "auth/me" && method === "GET") {
    const user = await currentUser();
    if (!user) return ok({ error: "未登录" }, 401);
    return ok({ user: { ...user, roleLabel: roleLabel(user.role) } });
  }

  if (path === "supplier/login" && method === "POST") {
    const input = await body(request);
    const code = text(input.code, 40);
    const password = String(input.password ?? "");
    const rows = await sql<{ id: number; password_hash: string }>(
      "select id, password_hash from suppliers where code = $1",
      [code],
    );
    const supplier = rows[0];
    if (!supplier || !supplier.password_hash || !verifyPassword(password, supplier.password_hash)) {
      return ok({ error: "供应商代码或密码不对" }, 401);
    }
    await createSession("supplier", supplier.id);
    return ok({ ok: true });
  }

  if (path.startsWith("supplier/")) {
    const supplier = await currentSupplier();
    if (!supplier) return ok({ error: "请先登录供应商门户" }, 401);
    if (path === "supplier/orders" && method === "GET") {
      const orders = await sql(
        `select id, po_no, material_name, spec, qty, unit, status, delivery_date::text as delivery_date
         from purchase_orders where supplier_code = $1 order by id desc`,
        [supplier.code],
      );
      return ok({ supplier, orders });
    }
    if (path === "supplier/accept" && method === "POST") {
      const input = await body(request);
      const id = Number(input.id);
      const updated = await sql(
        "update purchase_orders set status = '已接单' where id = $1 and supplier_code = $2 and status = '已下发' returning id",
        [id, supplier.code],
      );
      if (!updated.length) throw new Error("这张采购单不能接");
      return ok({ ok: true });
    }
    if (path === "supplier/ship" && method === "POST") {
      const input = await body(request);
      const id = Number(input.id);
      const orders = await sql<{ id: number; material_name: string; spec: string; qty: string; unit: string; trace_mode: string; po_no: string }>(
        "select id, material_name, spec, qty::text, unit, trace_mode, po_no from purchase_orders where id = $1 and supplier_code = $2 and status = '已接单'",
        [id, supplier.code],
      );
      const order = orders[0];
      if (!order) throw new Error("请先接单再送货");
      const batchCode = await nextCode("B", "batches", "batch_code");
      const inserted = await sql<{ id: number }>(
        `insert into batches (batch_code, supplier_code, material_name, spec, factory_batch, qty, remain_qty, unit, trace_mode, status, purchase_order_id, created_by)
         values ($1,$2,$3,$4,$5,$6,$6,$7,$8,'待到货',$9,$10) returning id`,
        [batchCode, supplier.code, order.material_name, order.spec, order.po_no, num(order.qty), order.unit, order.trace_mode, order.id, supplier.code],
      );
      if (order.trace_mode === "single") {
        const count = Math.min(Math.max(Math.round(num(order.qty)), 1), 200);
        for (let i = 0; i < count; i += 1) {
          const piece = await nextCode("P", "pieces", "piece_code");
          await sql("insert into pieces (piece_code, batch_id, status) values ($1, $2, '待到货')", [piece, inserted[0].id]);
        }
      }
      await sql("update purchase_orders set status = '已送货' where id = $1", [order.id]);
      return ok({ batchCode });
    }
  }

  const user = await requireUser();

  if (path === "dashboard" && method === "GET") {
    const [batches, stock, pending, running, waiting, reports, assemble] = await Promise.all([
      sql<{ n: string }>("select count(*)::text as n from batches"),
      sql<{ n: string }>("select count(*)::text as n from batches where status = '在库'"),
      sql<{ n: string }>("select count(*)::text as n from batches where status in ('待到货','待检验')"),
      sql<{ n: string }>("select count(*)::text as n from production_orders where status = '生产中'"),
      sql<{ n: string }>("select count(*)::text as n from production_orders where status in ('待生产','草稿')"),
      sql<{ n: string }>("select count(*)::text as n from work_reports where cancelled = false and created_at::date = current_date"),
      sql<{ n: string }>("select count(*)::text as n from production_orders where assemble_required = '无' and status = '生产中'"),
    ]);
    const quality = await sql<{ total: string; fail: string }>(
      `select count(*)::text as total,
              count(*) filter (where result = '不合格')::text as fail
       from inspections where created_at >= now() - interval '30 days'`,
    );
    const ranking = await sql(
      `select u.name, coalesce(sum(r.good_qty),0)::text as good, count(*)::text as times
       from work_reports r join users u on u.id = r.employee_id
       where r.cancelled = false and r.created_at::date = current_date
       group by u.name order by sum(r.good_qty) desc`,
    );
    const recent = await sql(
      `select created_at::text as time, op_type as action, operator, qty::text as qty, remark
       from stock_ops order by id desc limit 20`,
    );
    const orders = await sql(
      `select id, vehicle_no, customer_order_no, vehicle_model, status, due_date::text as due_date
       from production_orders where status in ('生产中','待生产') order by id desc limit 60`,
    );
    const totalQ = Number(quality[0]?.total ?? 0);
    const failQ = Number(quality[0]?.fail ?? 0);
    return ok({
      cards: {
        batches: Number(batches[0]?.n ?? 0),
        stock: Number(stock[0]?.n ?? 0),
        pending: Number(pending[0]?.n ?? 0),
        running: Number(running[0]?.n ?? 0),
        waiting: Number(waiting[0]?.n ?? 0),
        reports: Number(reports[0]?.n ?? 0),
        assemble: Number(assemble[0]?.n ?? 0),
      },
      quality: {
        total: totalQ,
        fail: failQ,
        passRate: totalQ === 0 ? "—" : `${(((totalQ - failQ) / totalQ) * 100).toFixed(1)}%`,
      },
      ranking,
      recent,
      orders,
    });
  }

  if (path === "search" && method === "GET") {
    const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
    if (!q) return ok({ orders: [] });
    const orders = await sql(
      `select id, order_no, customer_order_no, vehicle_no, vehicle_model, status
       from production_orders
       where order_no ilike $1 or vehicle_no ilike $1 or customer_order_no ilike $1
       order by id desc limit 30`,
      [`%${q}%`],
    );
    return ok({ orders });
  }

  if (path === "employees" && method === "GET") {
    if (!canAdmin(user)) throw new Error("只有超级管理员可以看人员");
    return ok({ employees: await sql("select id, account, name, role, department, phone, feishu, wechat, status from users order by id") });
  }

  if (path === "employees" && method === "POST") {
    if (!canAdmin(user)) throw new Error("只有超级管理员可以开通账号");
    const input = await body(request);
    const name = text(input.name, 40);
    const account = text(input.account || input.phone, 40);
    const password = String(input.password ?? "");
    const role = text(input.role, 30);
    if (!name || !account || !password || !role) throw new Error("姓名、账号、密码、角色都要填");
    await sql(
      `insert into users (account, name, password_hash, role, department, phone)
       values ($1,$2,$3,$4,$5,$6)`,
      [account, name, hashPassword(password), role, text(input.department, 40), text(input.phone || account, 30)],
    );
    await audit(user.name, "开通账号", account);
    return ok({ ok: true });
  }

  if (path === "employees/update" && method === "POST") {
    if (!canAdmin(user)) throw new Error("只有超级管理员可以改人员");
    const input = await body(request);
    const id = Number(input.id);
    if (input.action === "disable") {
      if (id === user.id) throw new Error("不能停用当前登录账号");
      await sql("update users set status = '停用' where id = $1", [id]);
      await sql("delete from sessions where user_id = $1", [id]);
      return ok({ ok: true });
    }
    if (input.action === "enable") {
      await sql("update users set status = '启用' where id = $1", [id]);
      return ok({ ok: true });
    }
    if (input.action === "reset") {
      const password = String(input.password ?? "");
      if (!password) throw new Error("请填写新密码");
      await sql("update users set password_hash = $1 where id = $2", [hashPassword(password), id]);
      return ok({ ok: true });
    }
    await sql(
      "update users set name = $1, account = $2, role = $3, department = $4, phone = $5 where id = $6",
      [text(input.name, 40), text(input.account, 40), text(input.role, 30), text(input.department, 40), text(input.phone, 30), id],
    );
    return ok({ ok: true });
  }

  if (path === "suppliers" && method === "GET") {
    return ok({ suppliers: await sql("select id, code, name, contact, phone from suppliers order by code") });
  }

  if (path === "suppliers" && method === "POST") {
    if (!["admin", "procurement"].includes(user.role)) throw new Error("没有供应商维护权限");
    const input = await body(request);
    const code = text(input.code, 40);
    const name = text(input.name, 80);
    if (!code || !name) throw new Error("供应商代码和名称都要填");
    const existing = await sql<{ id: number }>("select id from suppliers where code = $1", [code]);
    if (existing[0]) {
      await sql("update suppliers set name = $1, contact = $2, phone = $3 where code = $4", [
        name, text(input.contact, 40), text(input.phone, 30), code,
      ]);
      const password = String(input.password ?? "");
      if (password) await sql("update suppliers set password_hash = $1 where code = $2", [hashPassword(password), code]);
    } else {
      const password = String(input.password ?? "");
      if (!password) throw new Error("新供应商要设置门户密码");
      await sql(
        "insert into suppliers (code, name, contact, phone, password_hash) values ($1,$2,$3,$4,$5)",
        [code, name, text(input.contact, 40), text(input.phone, 30), hashPassword(password)],
      );
    }
    return ok({ ok: true });
  }

  if (path === "bom" && method === "GET") {
    return ok({ items: await sql("select * from bom_items order by template_name, id") });
  }

  if (path === "bom" && method === "POST") {
    if (!["admin", "procurement"].includes(user.role)) throw new Error("没有 BOM 权限");
    const input = await body(request);
    if (input.action === "delete") {
      await sql("delete from bom_items where id = $1", [Number(input.id)]);
      return ok({ ok: true });
    }
    await sql(
      `insert into bom_items (template_name, vehicle_model, material_code, material_name, spec, qty, unit, supplier_code, trace_mode, critical)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        text(input.template_name, 60) || "默认BOM",
        text(input.vehicle_model, 40),
        text(input.material_code, 40),
        text(input.material_name, 80),
        text(input.spec, 80),
        num(input.qty) || 1,
        text(input.unit, 10) || "个",
        text(input.supplier_code, 40),
        text(input.trace_mode, 10) || "box",
        Boolean(input.critical),
      ],
    );
    return ok({ ok: true });
  }

  if (path === "bom/explode" && method === "POST") {
    if (!["admin", "procurement"].includes(user.role)) throw new Error("没有 BOM 权限");
    const input = await body(request);
    const template = text(input.template_name, 60);
    const model = text(input.vehicle_model, 40);
    const qty = Math.max(1, Math.round(num(input.qty) || 1));
    const orderRef = text(input.order_ref, 60);
    const items = await sql<{ material_name: string; spec: string; qty: string; unit: string; supplier_code: string; trace_mode: string }>(
      `select material_name, spec, qty::text, unit, supplier_code, trace_mode
       from bom_items where template_name = $1 and (vehicle_model = '' or vehicle_model = $2)`,
      [template, model],
    );
    if (!items.length) throw new Error("这个 BOM 还没有物料，请先维护 BOM");
    const created: string[] = [];
    for (const item of items) {
      if (!item.supplier_code) throw new Error(`${item.material_name} 还没有供应商代码`);
      const po = await nextCode("PO", "purchase_orders", "po_no");
      await sql(
        `insert into purchase_orders (po_no, supplier_code, material_name, spec, qty, unit, trace_mode, order_ref, status, source)
         values ($1,$2,$3,$4,$5,$6,$7,$8,'待下发','bom')`,
        [po, item.supplier_code, item.material_name, item.spec, num(item.qty) * qty, item.unit, item.trace_mode, orderRef],
      );
      created.push(po);
    }
    return ok({ created });
  }

  if (path === "purchase-orders" && method === "GET") {
    return ok({
      orders: await sql(
        `select id, po_no, supplier_code, material_name, spec, qty, unit, status, delivery_date::text as delivery_date, source
         from purchase_orders order by id desc`,
      ),
    });
  }

  if (path === "purchase-orders" && method === "POST") {
    if (!["admin", "procurement"].includes(user.role)) throw new Error("没有采购权限");
    const input = await body(request);
    const po = await nextCode("PO", "purchase_orders", "po_no");
    const status = input.issue ? "已下发" : "草稿";
    await sql(
      `insert into purchase_orders (po_no, supplier_code, material_name, spec, qty, unit, trace_mode, delivery_date, order_ref, remark, status, source)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'spot')`,
      [
        po,
        text(input.supplier_code, 40),
        text(input.material_name, 80),
        text(input.spec, 80),
        num(input.qty),
        text(input.unit, 10) || "个",
        text(input.trace_mode, 10) || "box",
        text(input.delivery_date, 10) || null,
        text(input.order_ref, 60),
        text(input.remark, 120),
        status,
      ],
    );
    return ok({ po });
  }

  if (path === "purchase-orders/status" && method === "POST") {
    if (!["admin", "procurement"].includes(user.role)) throw new Error("没有采购权限");
    const input = await body(request);
    const status = text(input.status, 20);
    if (!["已下发", "已取消"].includes(status)) throw new Error("状态不对");
    await sql("update purchase_orders set status = $1 where id = $2", [status, Number(input.id)]);
    return ok({ ok: true });
  }

  if (path === "batches" && method === "GET") {
    const batches = await sql(
      `select id, batch_code, supplier_code, material_name, spec, factory_batch, qty, remain_qty, unit, trace_mode, warehouse, zone, status
       from batches order by id desc`,
    );
    const pieces = await sql("select piece_code, batch_id, status from pieces order by id desc limit 500");
    return ok({ batches, pieces });
  }

  if (path === "batches" && method === "POST") {
    if (!["admin", "warehouse", "procurement"].includes(user.role)) throw new Error("没有建批次权限");
    const input = await body(request);
    const mode = text(input.trace_mode, 10) === "single" ? "single" : "box";
    const qty = Math.max(1, Math.round(num(input.qty) || 1));
    const boxes = mode === "box" ? Math.min(Math.max(Math.round(num(input.box_count) || 1), 1), 200) : 1;
    const created: string[] = [];
    for (let i = 0; i < boxes; i += 1) {
      const batchCode = await nextCode("B", "batches", "batch_code");
      const inserted = await sql<{ id: number }>(
        `insert into batches (batch_code, supplier_code, material_name, spec, factory_batch, production_date, qty, remain_qty, unit, trace_mode, status, created_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'待检验',$11) returning id`,
        [
          batchCode,
          text(input.supplier_code, 40),
          text(input.material_name, 80),
          text(input.spec, 80),
          text(input.factory_batch, 60),
          text(input.production_date, 10) || null,
          qty,
          qty,
          text(input.unit, 10) || "个",
          mode,
          user.name,
        ],
      );
      created.push(batchCode);
      if (mode === "single") {
        for (let p = 0; p < qty; p += 1) {
          const piece = await nextCode("P", "pieces", "piece_code");
          await sql("insert into pieces (piece_code, batch_id) values ($1, $2)", [piece, inserted[0].id]);
          created.push(piece);
        }
      }
    }
    return ok({ created });
  }

  if (path === "orders" && method === "GET") {
    const orders = await sql(
      `select id, order_no, customer_order_no, customer, vehicle_no, vehicle_model, color, status, priority,
              due_date::text as due_date, assemble_required, review_status, finance_status, steps_text, config_json
       from production_orders order by id desc`,
    );
    return ok({ orders });
  }

  if (path === "orders" && method === "POST") {
    if (!["admin", "prod_clerk", "prod_manager"].includes(user.role)) throw new Error("没有下单权限");
    const input = await body(request);
    const vehicleNo = text(input.vehicle_no, 40);
    const orderNo = text(input.order_no, 40);
    const model = text(input.vehicle_model, 40);
    if (!vehicleNo || !orderNo || !model) throw new Error("订单编号、车辆编号、车型都要填");
    const steps = text(input.steps_text, 300) || DEFAULT_STEPS.join(",");
    const status = input.draft ? "草稿" : "待生产";
    const inserted = await sql<{ id: number }>(
      `insert into production_orders
        (order_no, customer_order_no, customer, vehicle_no, vehicle_model, color, seats, config_json, steps_text, planned_qty, priority, due_date, assemble_required, status)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`,
      [
        orderNo,
        text(input.customer_order_no, 60),
        text(input.customer, 60),
        vehicleNo,
        model,
        text(input.color, 30),
        text(input.seats, 20),
        JSON.stringify(input.config ?? {}),
        steps,
        Math.max(1, Math.round(num(input.planned_qty) || 1)),
        text(input.priority, 4) || "C",
        text(input.due_date, 10) || null,
        text(input.assemble_required, 4) === "无" ? "无" : "有",
        status,
      ],
    );
    const stepList = steps.split(",").map((item) => item.trim()).filter(Boolean);
    for (let i = 0; i < stepList.length; i += 1) {
      await sql("insert into vehicle_steps (order_id, step_no, step_name) values ($1,$2,$3)", [inserted[0].id, i + 1, stepList[i]]);
    }
    return ok({ id: inserted[0].id });
  }

  if (path === "orders/action" && method === "POST") {
    const input = await body(request);
    const id = Number(input.id);
    const action = text(input.action, 30);
    const orders = await sql<{ id: number; status: string; assemble_required: string }>(
      "select id, status, assemble_required from production_orders where id = $1",
      [id],
    );
    const order = orders[0];
    if (!order) throw new Error("订单不存在");
    if (action === "confirm") {
      if (!["admin", "prod_clerk", "prod_manager"].includes(user.role)) throw new Error("没有确认权限");
      await sql("update production_orders set status = '待生产' where id = $1 and status = '草稿'", [id]);
    } else if (action === "review") {
      requireRole(user, ["admin", "prod_clerk", "prod_manager"], "没有转发评审权限");
      await sql("update production_orders set review_status = '已转发评审' where id = $1", [id]);
    } else if (action === "finance") {
      if (!canAdmin(user)) throw new Error("只有超级管理员可以确认到账并拆解");
      await sql("update production_orders set finance_status = '已到账' where id = $1", [id]);
      const items = await sql<{ material_name: string; spec: string; qty: string; unit: string; supplier_code: string; trace_mode: string }>(
        `select material_name, spec, qty::text, unit, supplier_code, trace_mode
         from bom_items where vehicle_model = '' or vehicle_model = (select vehicle_model from production_orders where id = $1)`,
        [id],
      );
      const orderRef = (await sql<{ order_no: string }>("select order_no from production_orders where id = $1", [id]))[0]?.order_no ?? "";
      for (const item of items) {
        if (!item.supplier_code) continue;
        const po = await nextCode("PO", "purchase_orders", "po_no");
        await sql(
          `insert into purchase_orders (po_no, supplier_code, material_name, spec, qty, unit, trace_mode, order_ref, status, source)
           values ($1,$2,$3,$4,$5,$6,$7,$8,'待下发','bom')`,
          [po, item.supplier_code, item.material_name, item.spec, num(item.qty), item.unit, item.trace_mode, orderRef],
        );
      }
    } else if (action === "delete") {
      if (!canAdmin(user)) throw new Error("只有超级管理员可以删除");
      await sql("delete from vehicle_steps where order_id = $1", [id]);
      await sql("delete from production_orders where id = $1 and status = '草稿'", [id]);
    } else if (action === "priority") {
      requireRole(user, ["admin", "prod_clerk", "prod_manager"], "没有调整优先级权限");
      await sql("update production_orders set priority = $1 where id = $2", [text(input.priority, 4), id]);
    } else if (action === "plan") {
      requireRole(user, ["admin", "prod_clerk", "prod_manager"], "没有排产权限");
      await sql("update production_orders set plan_start = current_date where status = '待生产'");
    } else if (action === "start") {
      requireRole(user, ["admin", "prod_clerk", "prod_manager"], "没有开工权限");
      await sql("update production_orders set status = '生产中' where id = $1 and status = '待生产'", [id]);
    } else {
      throw new Error("不支持的操作");
    }
    return ok({ ok: true });
  }

  if ((path === "schedule" && method === "GET") || (path === "schedule/simulate" && method === "POST")) {
    const insertId = path === "schedule/simulate" ? Number((await body(request)).id) : 0;
    const orders = await sql<{ id: number; vehicle_no: string; order_no: string; vehicle_model: string; color: string; priority: string; due_date: string | null; status: string; plan_start: string | null }>(
      `select id, vehicle_no, order_no, vehicle_model, color, priority, due_date::text as due_date, status, plan_start::text as plan_start
       from production_orders where status in ('待生产','生产中') order by case priority when 'A' then 1 when 'B' then 2 else 3 end, id`,
    );
    const stock = await sql<{ material_name: string; remain: string }>(
      "select material_name, coalesce(sum(remain_qty),0)::text as remain from batches where status = '在库' group by material_name",
    );
    const have = new Map(stock.map((row) => [row.material_name, Number(row.remain)]));
    const ready = [];
    const blocked = [];
    for (const order of orders) {
      const missing = CRITICAL_PARTS.filter((part) => (have.get(part) ?? 0) <= 0);
      if (missing.length) blocked.push({ ...order, missing: missing.join("、") });
      else ready.push(order);
    }
    if (insertId) {
      const index = ready.findIndex((order) => order.id === insertId);
      if (index > 0) {
        const [picked] = ready.splice(index, 1);
        ready.unshift({ ...picked, priority: "A" });
      }
    }
    const week: { day: number; orders: typeof ready }[] = [];
    for (let day = 1; day <= 7; day += 1) {
      week.push({ day, orders: ready.slice((day - 1) * 8, day * 8) });
    }
    return ok({
      rules: "正常班每天下线 8 台；缺电机、后桥、线束、塑件、车架不能开工；A 紧急优先，B 逾期发货优先，C 正常；换型约 1 小时；交期缓冲 3 天。",
      ready,
      blocked,
      week,
      capacity: 8,
      simulated: Boolean(insertId),
    });
  }

  if (path === "qrcode" && method === "GET") {
    const textValue = new URL(request.url).searchParams.get("text")?.trim() ?? "";
    if (!textValue || textValue.length > 200) throw new Error("二维码内容不对");
    const svg = await QRCode.toString(textValue, { type: "svg", margin: 1, width: 180 });
    return new NextResponse(svg, { headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "no-store" } });
  }

  if (path === "finance" && method === "GET") {
    const orderNo = new URL(request.url).searchParams.get("order_no")?.trim() ?? "";
    if (!orderNo) return ok({ orders: [] });
    const orders = await sql(
      `select id, order_no, vehicle_no, vehicle_model, status, finance_status
       from production_orders where order_no = $1 or customer_order_no = $1 order by id`,
      [orderNo],
    );
    return ok({ orders });
  }

  if (path === "scan" && method === "POST") {
    const input = await body(request);
    const code = text(input.code, 80);
    const batch = await sql("select * from batches where batch_code = $1", [code]);
    if (batch[0]) return ok({ kind: "batch", batch: batch[0] });
    const piece = await sql(
      `select p.*, b.batch_code, b.material_name, b.supplier_code, b.status as batch_status
       from pieces p join batches b on b.id = p.batch_id where p.piece_code = $1`,
      [code],
    );
    if (piece[0]) return ok({ kind: "piece", piece: piece[0] });
    const order = await sql("select * from production_orders where vehicle_no = $1 or order_no = $1", [code]);
    if (order[0]) {
      const steps = await sql("select step_no, step_name, status from vehicle_steps where order_id = $1 order by step_no", [order[0].id]);
      return ok({ kind: "vehicle", order: order[0], steps });
    }
    throw new Error("没有识别到这个码");
  }

  if (path === "report" && method === "POST") {
    const input = await body(request);
    const orderId = Number(input.order_id);
    const step = text(input.step_name, 40);
    const orders = await sql<{ status: string; assemble_required: string }>("select status, assemble_required from production_orders where id = $1", [orderId]);
    if (!orders[0] || !["待生产", "生产中"].includes(orders[0].status)) throw new Error("这台车现在不能报工");
    if (step === "整车组装" && orders[0].assemble_required === "无") throw new Error("这台车不需要整车组装");
    let debugRole = "";
    if (step === "整车调试") {
      const prev = await sql<{ n: string }>(
        "select count(*)::text as n from work_reports where order_id = $1 and step_name = '整车调试' and cancelled = false",
        [orderId],
      );
      debugRole = Number(prev[0]?.n ?? 0) === 0 ? "主要调试" : "辅助调试";
      if (input.solo) debugRole = "独立调试";
    }
    await sql(
      `insert into work_reports (order_id, step_name, employee_id, good_qty, defect_qty, remark, debug_role)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [orderId, step, user.id, Math.max(0, Math.round(num(input.good_qty) || 1)), Math.max(0, Math.round(num(input.defect_qty))), text(input.remark, 80), debugRole],
    );
    await sql("update vehicle_steps set status = '已完成' where order_id = $1 and step_name = $2", [orderId, step]);
    await sql("update production_orders set status = '生产中' where id = $1", [orderId]);
    const left = await sql<{ n: string }>(
      "select count(*)::text as n from vehicle_steps where order_id = $1 and status <> '已完成'",
      [orderId],
    );
    if (Number(left[0]?.n ?? 0) === 0) {
      await sql("update production_orders set status = '已完成' where id = $1", [orderId]);
      await sql(
        `insert into finished_goods (order_id, status, inbound_at, operator)
         values ($1, '在库', now(), $2)
         on conflict (order_id) do nothing`,
        [orderId, user.name],
      );
    }
    return ok({ debugRole });
  }

  if (path === "reports/cancel" && method === "POST") {
    if (!["admin", "prod_clerk", "prod_manager"].includes(user.role)) throw new Error("没有取消误报权限");
    const input = await body(request);
    await sql("update work_reports set cancelled = true where id = $1", [Number(input.id)]);
    return ok({ ok: true });
  }

  if (path === "stock" && method === "POST") {
    const input = await body(request);
    const code = text(input.code, 80);
    const op = text(input.op, 30);
    const qty = num(input.qty);
    const batches = await sql<{ id: number; remain_qty: string; status: string; trace_mode: string }>(
      "select id, remain_qty::text, status, trace_mode from batches where batch_code = $1",
      [code],
    );
    const batch = batches[0];
    if (!batch) throw new Error("请先识别批次码");
    const allowed = STOCK_ROLES[op];
    if (!allowed) throw new Error("不支持的库存操作");
    requireRole(user, allowed, "没有这项库存操作权限");
    if (op === "arrival") {
      await sql("update batches set status = '待检验' where id = $1", [batch.id]);
    } else if (op === "inspect_pass") {
      await sql("update batches set status = '待入库' where id = $1", [batch.id]);
    } else if (op === "inspect_fail") {
      await sql("update batches set status = '不合格' where id = $1", [batch.id]);
    } else if (op === "inbound") {
      await sql("update batches set status = '在库', warehouse = $1, zone = $2, remain_qty = $3 where id = $4", [
        text(input.warehouse, 20), text(input.zone, 20), qty || num(batch.remain_qty), batch.id,
      ]);
    } else if (op === "requisition" || op === "ship") {
      if (batch.status !== "在库") throw new Error("这批还没入库");
      if (qty <= 0 || qty > num(batch.remain_qty)) throw new Error("出库数量不对");
      await sql("update batches set remain_qty = remain_qty - $1 where id = $2", [qty, batch.id]);
    } else {
      throw new Error("不支持的库存操作");
    }
    await sql(
      `insert into stock_ops (batch_id, order_id, op_type, qty, operator, warehouse, zone, destination, remark)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [batch.id, input.order_id ? Number(input.order_id) : null, op, qty, user.name, text(input.warehouse, 20), text(input.zone, 20), text(input.destination, 20), text(input.remark, 80)],
    );
    return ok({ ok: true });
  }

  if (path === "inventory" && method === "GET") {
    const materials = await sql(
      `select material_name, trace_mode, unit, coalesce(sum(remain_qty),0)::text as qty, count(*)::text as batches
       from batches where status = '在库' group by material_name, trace_mode, unit order by material_name`,
    );
    const batches = await sql(
      `select batch_code, material_name, supplier_code, factory_batch, trace_mode, remain_qty, qty, status, warehouse, zone
       from batches order by id desc limit 200`,
    );
    const finished = await sql(
      `select f.status, f.inbound_at::text as inbound_at, f.outbound_at::text as outbound_at, f.operator,
              o.vehicle_no, o.customer_order_no, o.vehicle_model
       from finished_goods f join production_orders o on o.id = f.order_id order by f.id desc`,
    );
    return ok({ materials, batches, finished });
  }

  if (path === "finished/outbound" && method === "POST") {
    requireRole(user, ["admin", "warehouse"], "没有成品出库权限");
    const input = await body(request);
    const vehicle = text(input.vehicle_no, 40);
    const rows = await sql<{ id: number }>(
      `select f.id from finished_goods f join production_orders o on o.id = f.order_id
       where o.vehicle_no = $1 and f.status = '在库'`,
      [vehicle],
    );
    if (!rows[0]) throw new Error("成品库里没有这台车");
    await sql("update finished_goods set status = '已发货', outbound_at = now(), operator = $1 where id = $2", [user.name, rows[0].id]);
    return ok({ ok: true });
  }

  if (path === "trace" && method === "GET") {
    const code = new URL(request.url).searchParams.get("code")?.trim() ?? "";
    const batch = await sql("select * from batches where batch_code = $1", [code]);
    const piece = await sql("select * from pieces where piece_code = $1", [code]);
    const batchId = batch[0]?.id ?? piece[0]?.batch_id;
    if (!batchId) throw new Error("没有找到这个编码");
    const info = batch[0] ?? (await sql("select * from batches where id = $1", [batchId]))[0];
    const ops = await sql("select created_at::text as time, op_type, qty, operator, remark from stock_ops where batch_id = $1 order by id", [batchId]);
    return ok({ batch: info, piece: piece[0] ?? null, ops });
  }

  if (path === "inspect" && method === "POST") {
    if (!["admin", "iqc", "qc", "road_qc"].includes(user.role)) throw new Error("没有质检权限");
    const input = await body(request);
    await sql(
      `insert into inspections (order_id, kind, result, inspector_id, issue_step, issue_type, issue_desc, responsible)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        Number(input.order_id),
        text(input.kind, 20),
        text(input.result, 10),
        user.id,
        text(input.issue_step, 40),
        text(input.issue_type, 40),
        text(input.issue_desc, 120),
        text(input.responsible, 40),
      ],
    );
    return ok({ ok: true });
  }

  if (path === "wages" && method === "GET") {
    if (!["admin", "prod_manager", "prod_clerk"].includes(user.role)) throw new Error("没有计件查看权限");
    const url = new URL(request.url);
    const from = url.searchParams.get("from") || "1970-01-01";
    const to = url.searchParams.get("to") || "2999-01-01";
    const rows = await sql(
      `select r.created_at::text as time, u.name, u.department, o.vehicle_no, r.step_name, r.debug_role, r.good_qty, r.defect_qty,
              case
                when r.step_name = '整车调试' and r.debug_role = '辅助调试' then 4
                when r.step_name = '整车调试' then 20
                else coalesce(w.amount, 0)
              end::text as amount
       from work_reports r
       join users u on u.id = r.employee_id
       join production_orders o on o.id = r.order_id
       left join wage_rates w on w.step_name = r.step_name
       where r.cancelled = false and r.created_at::date between $1::date and $2::date
       order by r.id`,
      [from, to],
    );
    return ok({ rows, canExport: canAdmin(user) });
  }

  if (path === "wages/rate" && method === "POST") {
    if (!canAdmin(user)) throw new Error("只有超级管理员可以设计件单价");
    const input = await body(request);
    await sql(
      `insert into wage_rates (step_name, amount) values ($1, $2)
       on conflict (step_name) do update set amount = excluded.amount`,
      [text(input.step_name, 40), num(input.amount)],
    );
    return ok({ ok: true });
  }

  if (path === "idle" && method === "GET") {
    const requests = await sql(
      `select r.id, r.kind, r.missing_part, r.content, r.status, u.name
       from idle_requests r join users u on u.id = r.requester_id
       where r.status = '待开码' order by r.id`,
    );
    const tickets = await sql(
      `select t.id, t.ticket_no, t.kind, t.content, t.planned_minutes, t.status, o.vehicle_no
       from idle_tickets t left join production_orders o on o.id = t.order_id
       order by t.id desc limit 50`,
    );
    const people = await sql("select id, name, account from users where status = '启用' order by name");
    return ok({ requests, tickets, people });
  }

  if (path === "idle/request" && method === "POST") {
    const input = await body(request);
    await sql(
      "insert into idle_requests (order_id, requester_id, kind, missing_part, content) values ($1,$2,$3,$4,$5)",
      [input.order_id ? Number(input.order_id) : null, user.id, text(input.kind, 20) || "shortage", text(input.missing_part, 80), text(input.content, 200)],
    );
    return ok({ ok: true });
  }

  if (path === "idle/ticket" && method === "POST") {
    if (!["admin", "prod_clerk", "prod_manager"].includes(user.role)) throw new Error("没有开计时码权限");
    const input = await body(request);
    const ids = Array.isArray(input.user_ids) ? input.user_ids.map(Number).slice(0, 5) : [];
    if (!ids.length) throw new Error("请选择员工");
    const content = text(input.content, 200);
    if (!content) throw new Error("请填写工作内容");
    const ticketNo = await nextCode("T", "idle_tickets", "ticket_no");
    const inserted = await sql<{ id: number }>(
      `insert into idle_tickets (ticket_no, order_id, kind, content, planned_minutes, status, created_by)
       values ($1,$2,$3,$4,$5,'待开始',$6) returning id`,
      [ticketNo, input.order_id ? Number(input.order_id) : null, text(input.kind, 20), content, Number(input.minutes) || 60, user.id],
    );
    for (const id of ids) {
      await sql("insert into idle_members (ticket_id, user_id) values ($1,$2)", [inserted[0].id, id]);
    }
    if (input.request_id) await sql("update idle_requests set status = '已开码' where id = $1", [Number(input.request_id)]);
    return ok({ ticketNo });
  }

  if (path === "idle/scan" && method === "POST") {
    const input = await body(request);
    const ticketNo = text(input.ticket_no, 40);
    const tickets = await sql<{ id: number; status: string }>("select id, status from idle_tickets where ticket_no = $1", [ticketNo]);
    if (!tickets[0]) throw new Error("计时码不存在");
    const member = await sql<{ id: number; started_at: string | null }>(
      "select id, started_at::text as started_at from idle_members where ticket_id = $1 and user_id = $2",
      [tickets[0].id, user.id],
    );
    if (!member[0]) throw new Error("你不在这张停工单名单里");
    if (!member[0].started_at) {
      await sql("update idle_members set started_at = now() where id = $1", [member[0].id]);
      await sql("update idle_tickets set status = '计时中' where id = $1", [tickets[0].id]);
      return ok({ status: "已开始" });
    }
    await sql(
      `update idle_members
       set ended_at = now(), minutes = greatest(1, ceil(extract(epoch from (now() - started_at)) / 60))
       where id = $1`,
      [member[0].id],
    );
    return ok({ status: "已停止" });
  }

  if (path === "idle/cancel" && method === "POST") {
    if (!["admin", "prod_clerk"].includes(user.role)) throw new Error("没有取消权限");
    const input = await body(request);
    await sql("update idle_tickets set status = '已取消' where id = $1", [Number(input.id)]);
    return ok({ ok: true });
  }

  if (path === "idle/overcap" && method === "POST") {
    if (!["admin", "prod_manager"].includes(user.role)) throw new Error("只有生产负责人可以批准加时");
    const input = await body(request);
    await sql(
      "insert into idle_overcap (user_id, extra_minutes, reason, approved_by, day) values ($1,$2,$3,$4,current_date)",
      [Number(input.user_id), Number(input.minutes) || 60, text(input.reason, 80), user.id],
    );
    return ok({ ok: true });
  }

  if (path === "board" && method === "GET") {
    const dash = await sql<{ running: string; waiting: string; done: string }>(
      `select
         count(*) filter (where status = '生产中')::text as running,
         count(*) filter (where status = '待生产')::text as waiting,
         count(*) filter (where status = '已完成')::text as done
       from production_orders`,
    );
    const reports = await sql<{ n: string }>(
      "select coalesce(sum(good_qty),0)::text as n from work_reports where cancelled = false and created_at::date = current_date",
    );
    const ranking = await sql(
      `select u.name, coalesce(sum(r.good_qty),0)::text as good
       from work_reports r join users u on u.id = r.employee_id
       where r.cancelled = false and r.created_at::date = current_date
       group by u.name order by sum(r.good_qty) desc limit 10`,
    );
    const vehicles = await sql(
      `select o.vehicle_no, o.vehicle_model, o.status,
              coalesce((select step_name from vehicle_steps s where s.order_id = o.id and s.status <> '已完成' order by step_no limit 1), '已完成') as step_name
       from production_orders o where o.status in ('待生产','生产中') order by o.id desc limit 30`,
    );
    const stock = await sql<{ material_name: string; remain: string }>(
      "select material_name, coalesce(sum(remain_qty),0)::text as remain from batches where status = '在库' group by material_name",
    );
    const have = new Map(stock.map((row) => [row.material_name, Number(row.remain)]));
    const shortages = CRITICAL_PARTS.filter((part) => (have.get(part) ?? 0) <= 0).map((part) => ({ material_name: part, qty: have.get(part) ?? 0 }));
    return ok({
      running: Number(dash[0]?.running ?? 0),
      waiting: Number(dash[0]?.waiting ?? 0),
      done: Number(dash[0]?.done ?? 0),
      reports: Number(reports[0]?.n ?? 0),
      plan: 8,
      ranking,
      vehicles,
      shortages,
    });
  }

  if (path === "purchase-board" && method === "GET") {
    const orders = await sql(
      `select po_no, supplier_code, material_name, qty, status, delivery_date::text as delivery_date from purchase_orders where status in ('草稿','待下发','已下发','已接单') order by id desc limit 50`,
    );
    const low = await sql(
      `select material_name, coalesce(sum(remain_qty),0)::text as qty from batches where status = '在库' group by material_name order by material_name`,
    );
    const urgent = await sql(
      `select po_no, supplier_code, material_name, qty, status, delivery_date::text as delivery_date
       from purchase_orders
       where status in ('已下发','已接单') and delivery_date is not null and delivery_date <= current_date + 3
       order by delivery_date, id`,
    );
    const counts = await sql<{ done: string; running: string; waiting: string }>(
      `select
         count(*) filter (where status = '已完成')::text as done,
         count(*) filter (where status = '生产中')::text as running,
         count(*) filter (where status = '待生产')::text as waiting
       from production_orders`,
    );
    return ok({
      orders,
      low,
      urgent,
      plan: {
        done: Number(counts[0]?.done ?? 0),
        running: Number(counts[0]?.running ?? 0),
        waiting: Number(counts[0]?.waiting ?? 0),
      },
    });
  }

  return ok({ error: "接口不存在" }, 404);
}
