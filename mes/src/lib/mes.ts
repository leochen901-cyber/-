import { sql } from "./db";
import { nextStep } from "./steps";

export type Model = { id: number; code: string; name: string; seats: number };
export type Material = {
  id: number;
  code: string;
  name: string;
  unit: string;
  qty: number;
  safety_qty: number;
  kind: string;
};
export type WorkOrder = {
  id: number;
  wo_no: string;
  customer_po: string;
  model_id: number;
  model_name: string;
  options_text: string;
  qty: number;
  due_date: string | null;
  status: string;
};
export type Vehicle = {
  id: number;
  work_order_id: number;
  wo_no: string;
  customer_po: string;
  model_name: string;
  vin: string;
  battery_sn: string;
  motor_sn: string;
  controller_sn: string;
  status: string;
  current_step: string;
};
export type Shortage = { material: string; need: number; have: number; unit: string };

function num(value: unknown): number {
  return Number(value ?? 0);
}

function text(value: unknown, max = 80): string {
  return String(value ?? "").trim().slice(0, max);
}

export async function getState() {
  const [models, materials, orders, vehicles] = await Promise.all([
    sql<Model>("select id, code, name, seats from models order by seats"),
    sql<Material>("select id, code, name, unit, qty, safety_qty, kind from materials order by code"),
    sql<WorkOrder>(
      `select wo.id, wo.wo_no, wo.customer_po, wo.model_id, m.name as model_name, wo.options_text, wo.qty,
              wo.due_date::text as due_date, wo.status
       from work_orders wo join models m on m.id = wo.model_id
       order by wo.id desc`,
    ),
    sql<Vehicle>(
      `select v.id, v.work_order_id, wo.wo_no, wo.customer_po, m.name as model_name, v.vin,
              v.battery_sn, v.motor_sn, v.controller_sn, v.status, v.current_step
       from vehicles v
       join work_orders wo on wo.id = v.work_order_id
       join models m on m.id = wo.model_id
       order by v.id`,
    ),
  ]);

  const materialRows = materials.map((row) => ({
    ...row,
    qty: num(row.qty),
    safety_qty: num(row.safety_qty),
  }));

  return {
    sample: true,
    models,
    materials: materialRows,
    orders,
    vehicles,
    board: {
      openOrders: orders.filter((o) => o.status !== "已完工").length,
      inProcess: vehicles.filter((v) => v.status === "在制" || v.status === "返工").length,
      waitingInspect: vehicles.filter((v) => v.status === "待终检").length,
      waitingStock: vehicles.filter((v) => v.status === "合格待入库").length,
      lowStock: materialRows.filter((m) => m.qty <= m.safety_qty).length,
    },
  };
}

export async function createOrder(input: {
  customerPo: unknown;
  modelId: unknown;
  qty: unknown;
  dueDate: unknown;
  optionsText: unknown;
}) {
  const customerPo = text(input.customerPo, 40);
  const modelId = Number(input.modelId);
  const qty = Number(input.qty);
  const dueDate = text(input.dueDate, 10);
  const optionsText = text(input.optionsText, 120);
  if (!customerPo) throw new Error("请填写巧客订单号");
  if (!Number.isInteger(modelId)) throw new Error("请选择车型");
  if (!Number.isInteger(qty) || qty < 1 || qty > 20) throw new Error("数量请填 1 到 20");
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw new Error("交期格式不对");

  const models = await sql<{ id: number }>("select id from models where id = $1", [modelId]);
  if (models.length === 0) throw new Error("车型不存在");

  const seq = await sql<{ n: string }>("select count(*)::text as n from work_orders");
  const woNo = `WO-${String(Number(seq[0]?.n ?? 0) + 1).padStart(4, "0")}`;
  const inserted = await sql<{ id: number }>(
    `insert into work_orders (wo_no, customer_po, model_id, options_text, qty, due_date, status)
     values ($1, $2, $3, $4, $5, $6, '待齐套') returning id`,
    [woNo, customerPo, modelId, optionsText, qty, dueDate || null],
  );
  const orderId = inserted[0].id;
  const vinSeq = await sql<{ n: string }>("select count(*)::text as n from vehicles");
  let next = Number(vinSeq[0]?.n ?? 0);
  for (let i = 0; i < qty; i += 1) {
    next += 1;
    const vin = `GC${String(next).padStart(8, "0")}`;
    await sql(
      `insert into vehicles (work_order_id, vin, status, current_step)
       values ($1, $2, '待开工', '车架')`,
      [orderId, vin],
    );
  }
  return { woNo };
}

async function shortagesFor(orderId: number): Promise<Shortage[]> {
  const rows = await sql<{ name: string; need: string; have: string; unit: string }>(
    `select mat.name, (b.qty * wo.qty)::text as need, mat.qty::text as have, mat.unit
     from work_orders wo
     join bom_lines b on b.model_id = wo.model_id
     join materials mat on mat.id = b.material_id
     where wo.id = $1 and mat.qty < b.qty * wo.qty
     order by mat.code`,
    [orderId],
  );
  return rows.map((row) => ({
    material: row.name,
    need: num(row.need),
    have: num(row.have),
    unit: row.unit,
  }));
}

export async function issueOrder(orderId: number) {
  const orders = await sql<{ id: number; status: string; wo_no: string }>(
    "select id, status, wo_no from work_orders where id = $1",
    [orderId],
  );
  const order = orders[0];
  if (!order) throw new Error("工单不存在");
  if (order.status !== "待齐套") throw new Error("这张工单已经开工或已结束");
  const shortages = await shortagesFor(orderId);
  if (shortages.length > 0) {
    const detail = shortages.map((s) => `${s.material}缺${s.need - s.have}${s.unit}`).join("，");
    throw new Error(`物料不齐，不能开工：${detail}`);
  }

  const lines = await sql<{ material_id: number; qty: string }>(
    `select b.material_id, (b.qty * wo.qty)::text as qty
     from work_orders wo join bom_lines b on b.model_id = wo.model_id
     where wo.id = $1`,
    [orderId],
  );
  for (const line of lines) {
    const qty = num(line.qty);
    await sql("update materials set qty = qty - $1 where id = $2", [qty, line.material_id]);
    await sql(
      `insert into stock_moves (material_id, work_order_id, direction, qty, note)
       values ($1, $2, '领料', $3, '工单开工领料')`,
      [line.material_id, orderId, qty],
    );
  }
  await sql("update work_orders set status = '生产中' where id = $1", [orderId]);
  await sql("update vehicles set status = '在制' where work_order_id = $1", [orderId]);
  return { woNo: order.wo_no };
}

export async function receiveStock(input: { materialId: unknown; qty: unknown; note: unknown }) {
  const materialId = Number(input.materialId);
  const qty = Number(input.qty);
  const note = text(input.note, 80) || "到货入库";
  if (!Number.isInteger(materialId)) throw new Error("请选择物料");
  if (!Number.isFinite(qty) || qty <= 0 || qty > 10000) throw new Error("入库数量不对");
  const updated = await sql<{ id: number }>(
    "update materials set qty = qty + $1 where id = $2 returning id",
    [qty, materialId],
  );
  if (updated.length === 0) throw new Error("物料不存在");
  await sql(
    `insert into stock_moves (material_id, direction, qty, note) values ($1, '入库', $2, $3)`,
    [materialId, qty, note],
  );
}

export async function bindVehicle(vehicleId: number, input: {
  batterySn: unknown;
  motorSn: unknown;
  controllerSn: unknown;
}) {
  const batterySn = text(input.batterySn, 40);
  const motorSn = text(input.motorSn, 40);
  const controllerSn = text(input.controllerSn, 40);
  if (!batterySn || !motorSn || !controllerSn) throw new Error("电池、电机、控制器序列号都要填");
  const rows = await sql<{ status: string }>("select status from vehicles where id = $1", [vehicleId]);
  if (!rows[0]) throw new Error("车辆不存在");
  if (rows[0].status === "已入库") throw new Error("已入库车辆不能再改序列号");
  await sql(
    "update vehicles set battery_sn = $1, motor_sn = $2, controller_sn = $3 where id = $4",
    [batterySn, motorSn, controllerSn, vehicleId],
  );
}

export async function reportVehicle(vehicleId: number, input: { operator: unknown; note: unknown }) {
  const operator = text(input.operator, 20);
  const note = text(input.note, 80);
  if (!operator) throw new Error("请填写报工人");
  const rows = await sql<Vehicle>(
    `select v.id, v.work_order_id, wo.wo_no, wo.customer_po, m.name as model_name, v.vin,
            v.battery_sn, v.motor_sn, v.controller_sn, v.status, v.current_step
     from vehicles v
     join work_orders wo on wo.id = v.work_order_id
     join models m on m.id = wo.model_id
     where v.id = $1`,
    [vehicleId],
  );
  const vehicle = rows[0];
  if (!vehicle) throw new Error("车辆不存在");
  if (vehicle.status === "待开工") throw new Error("工单还没开工领料");
  if (vehicle.status === "待终检") throw new Error("这台车在等终检");
  if (vehicle.status === "已入库") throw new Error("这台车已经入库");
  if (vehicle.current_step === "终检") throw new Error("终检请走质检");

  await sql(
    "insert into reports (vehicle_id, step, operator, note) values ($1, $2, $3, $4)",
    [vehicleId, vehicle.current_step, operator, note],
  );
  const advanced = nextStep(vehicle.current_step);
  if (advanced === "终检") {
    await sql("update vehicles set current_step = '终检', status = '待终检' where id = $1", [vehicleId]);
  } else if (advanced === "完成") {
    await sql("update vehicles set current_step = '完成', status = '已入库' where id = $1", [vehicleId]);
    const left = await sql<{ n: string }>(
      "select count(*)::text as n from vehicles where work_order_id = $1 and status <> '已入库'",
      [vehicle.work_order_id],
    );
    if (Number(left[0]?.n ?? 0) === 0) {
      await sql("update work_orders set status = '已完工' where id = $1", [vehicle.work_order_id]);
    }
  } else {
    await sql("update vehicles set current_step = $1, status = '在制' where id = $2", [advanced, vehicleId]);
  }
}

export async function inspectVehicle(vehicleId: number, input: {
  result: unknown;
  inspector: unknown;
  note: unknown;
}) {
  const result = text(input.result, 10);
  const inspector = text(input.inspector, 20);
  const note = text(input.note, 80);
  if (result !== "合格" && result !== "不合格") throw new Error("终检结果只能是合格或不合格");
  if (!inspector) throw new Error("请填写检验员");
  const rows = await sql<Vehicle>(
    `select v.id, v.work_order_id, wo.wo_no, wo.customer_po, m.name as model_name, v.vin,
            v.battery_sn, v.motor_sn, v.controller_sn, v.status, v.current_step
     from vehicles v
     join work_orders wo on wo.id = v.work_order_id
     join models m on m.id = wo.model_id
     where v.id = $1`,
    [vehicleId],
  );
  const vehicle = rows[0];
  if (!vehicle) throw new Error("车辆不存在");
  if (vehicle.status !== "待终检") throw new Error("这台车还没到终检");
  if (result === "合格" && (!vehicle.battery_sn || !vehicle.motor_sn || !vehicle.controller_sn)) {
    throw new Error("合格前请先绑定电池、电机、控制器序列号");
  }
  await sql(
    "insert into inspections (vehicle_id, result, inspector, note) values ($1, $2, $3, $4)",
    [vehicleId, result, inspector, note],
  );
  if (result === "合格") {
    await sql("update vehicles set status = '合格待入库', current_step = '包装入库' where id = $1", [vehicleId]);
  } else {
    await sql("update vehicles set status = '返工', current_step = '调试' where id = $1", [vehicleId]);
  }
}

export async function orderShortages(orderId: number) {
  return shortagesFor(orderId);
}
