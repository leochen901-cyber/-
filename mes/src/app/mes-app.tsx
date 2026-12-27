"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";

type Model = { id: number; code: string; name: string; seats: number };
type Material = { id: number; code: string; name: string; unit: string; qty: number; safety_qty: number; kind: string };
type Order = {
  id: number;
  wo_no: string;
  customer_po: string;
  model_name: string;
  options_text: string;
  qty: number;
  due_date: string | null;
  status: string;
};
type Vehicle = {
  id: number;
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
export type MesState = {
  models: Model[];
  materials: Material[];
  orders: Order[];
  vehicles: Vehicle[];
  board: {
    openOrders: number;
    inProcess: number;
    waitingInspect: number;
    waitingStock: number;
    lowStock: number;
  };
};

const TABS = ["看板", "工单", "报工", "质检", "库存", "车辆"] as const;

async function send(url: string, body?: unknown) {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "操作失败");
  return data;
}

export function MesApp({ initial }: { initial: MesState }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("看板");
  const [state, setState] = useState<MesState>(initial);
  const [error, setError] = useState("");
  const [operator, setOperator] = useState("车间");

  async function reload() {
    const data = (await send("/api/state")) as MesState;
    setState(data);
  }

  useEffect(() => {
    const saved = window.localStorage.getItem("mes-operator");
    if (saved) setOperator(saved);
  }, []);

  async function run(action: () => Promise<void>) {
    setError("");
    try {
      await action();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败");
    }
  }

  const reportable = useMemo(
    () => state?.vehicles.filter((v) => v.status === "在制" || v.status === "返工" || v.status === "合格待入库") ?? [],
    [state],
  );
  const inspectable = useMemo(() => state?.vehicles.filter((v) => v.status === "待终检") ?? [], [state]);

  return (
    <main className="app">
      <div className="top">
        <div>
          <h1>球车车间 MES</h1>
          <p className="sub">巧客代工：工单、齐套领料、工序报工、终检、一车一档</p>
        </div>
        <label>
          当前操作人
          <input
            value={operator}
            onChange={(event) => {
              setOperator(event.target.value);
              window.localStorage.setItem("mes-operator", event.target.value);
            }}
          />
        </label>
      </div>
      <div className="banner">当前是示例数据，方便先把流程跑通。正式使用时，按巧客订单重新开单、入库即可。</div>
      {error ? <div className="error">{error}</div> : null}
      <div className="tabs">
        {TABS.map((item) => (
          <button key={item} className={tab === item ? "active" : ""} onClick={() => setTab(item)} type="button">
            {item}
          </button>
        ))}
      </div>
      {tab === "看板" ? <Board state={state} /> : null}
      {tab === "工单" ? <Orders state={state} run={run} /> : null}
      {tab === "报工" ? <Reports vehicles={reportable} operator={operator} run={run} /> : null}
      {tab === "质检" ? <Inspect vehicles={inspectable} operator={operator} run={run} /> : null}
      {tab === "库存" ? <Stock state={state} run={run} /> : null}
      {tab === "车辆" ? <Vehicles vehicles={state.vehicles} run={run} /> : null}
    </main>
  );
}

function Board({ state }: { state: MesState }) {
  return (
    <div className="stack">
      <div className="grid">
        <div className="stat"><span>未完工单</span><b>{state.board.openOrders}</b></div>
        <div className="stat"><span>在制车辆</span><b>{state.board.inProcess}</b></div>
        <div className="stat"><span>待终检</span><b>{state.board.waitingInspect}</b></div>
        <div className="stat"><span>待入库</span><b>{state.board.waitingStock}</b></div>
        <div className="stat"><span>低库存</span><b>{state.board.lowStock}</b></div>
      </div>
      <section className="card">
        <h2>在制车辆</h2>
        <VehicleTable vehicles={state.vehicles.filter((v) => v.status !== "已入库")} />
      </section>
    </div>
  );
}

function Orders({ state, run }: { state: MesState; run: (action: () => Promise<void>) => Promise<void> }) {
  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    await run(async () => {
      await send("/api/orders", {
        customerPo: form.get("customerPo"),
        modelId: form.get("modelId"),
        qty: form.get("qty"),
        dueDate: form.get("dueDate"),
        optionsText: form.get("optionsText"),
      });
      formEl.reset();
    });
  }

  return (
    <div className="stack">
      <form className="card stack" onSubmit={onCreate}>
        <h2>按巧客订单开生产工单</h2>
        <div className="row">
          <label>巧客订单号<input name="customerPo" required placeholder="QK-PO-1002" /></label>
          <label>车型
            <select name="modelId" required defaultValue={state.models[1]?.id}>
              {state.models.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
            </select>
          </label>
          <label>数量<input name="qty" type="number" min={1} max={20} defaultValue={1} required /></label>
          <label>交期<input name="dueDate" type="date" /></label>
        </div>
        <label>选配<input name="optionsText" placeholder="颜色、电池、座椅" /></label>
        <button className="btn primary" type="submit">开单并生成车架号</button>
      </form>
      <section className="card">
        <h2>工单</h2>
        <table>
          <thead><tr><th>工单</th><th>订单</th><th>车型</th><th>数量</th><th>状态</th><th></th></tr></thead>
          <tbody>
            {state.orders.map((order) => (
              <tr key={order.id}>
                <td>{order.wo_no}<div className="muted">{state.vehicles.filter((v) => v.wo_no === order.wo_no).map((v) => v.vin).join("、")}</div></td>
                <td>{order.customer_po}<div className="muted">{order.options_text || "无选配"}</div></td>
                <td>{order.model_name}</td>
                <td>{order.qty}</td>
                <td>{order.status}</td>
                <td>
                  {order.status === "待齐套" ? (
                    <button className="btn primary" type="button" onClick={() => run(async () => { await send(`/api/orders/${order.id}/issue`, {}); })}>
                      齐套开工
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Reports({ vehicles, operator, run }: { vehicles: Vehicle[]; operator: string; run: (action: () => Promise<void>) => Promise<void> }) {
  return (
    <section className="card stack">
      <h2>工序报工</h2>
      <p className="muted">每台车按车架、涂装、底盘、总装、调试、包装入库往下走。到终检后去质检页。</p>
      {vehicles.length === 0 ? <p>现在没有可报工的车。</p> : null}
      {vehicles.map((vehicle) => (
        <div key={vehicle.id} className="row">
          <div>
            <b>{vehicle.vin}</b>
            <div className="muted">{vehicle.wo_no} · {vehicle.model_name} · {vehicle.status}</div>
          </div>
          <button
            className="btn primary"
            type="button"
            onClick={() => run(async () => { await send(`/api/vehicles/${vehicle.id}/report`, { operator, note: "" }); })}
          >
            完成「{vehicle.current_step}」
          </button>
        </div>
      ))}
    </section>
  );
}

function Inspect({ vehicles, operator, run }: { vehicles: Vehicle[]; operator: string; run: (action: () => Promise<void>) => Promise<void> }) {
  return (
    <section className="card stack">
      <h2>终检</h2>
      <p className="muted">合格前必须绑好电池、电机、控制器序列号。不合格退回调试。</p>
      {vehicles.length === 0 ? <p>现在没有待终检车辆。</p> : null}
      {vehicles.map((vehicle) => (
        <div key={vehicle.id} className="stack">
          <div><b>{vehicle.vin}</b> <span className="muted">{vehicle.model_name}</span></div>
          <div className="muted">电池 {vehicle.battery_sn || "未绑定"} · 电机 {vehicle.motor_sn || "未绑定"} · 控制器 {vehicle.controller_sn || "未绑定"}</div>
          <div className="row">
            <button className="btn primary" type="button" onClick={() => run(async () => { await send(`/api/vehicles/${vehicle.id}/inspect`, { result: "合格", inspector: operator, note: "" }); })}>合格</button>
            <button className="btn" type="button" onClick={() => run(async () => { await send(`/api/vehicles/${vehicle.id}/inspect`, { result: "不合格", inspector: operator, note: "退回调试" }); })}>不合格</button>
          </div>
        </div>
      ))}
    </section>
  );
}

function Stock({ state, run }: { state: MesState; run: (action: () => Promise<void>) => Promise<void> }) {
  async function onReceive(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    await run(async () => {
      await send("/api/stock", {
        materialId: form.get("materialId"),
        qty: form.get("qty"),
        note: form.get("note"),
      });
      formEl.reset();
    });
  }
  return (
    <div className="stack">
      <form className="card row" onSubmit={onReceive}>
        <label>物料
          <select name="materialId" required>
            {state.materials.map((item) => <option key={item.id} value={item.id}>{item.name}（{item.kind}）</option>)}
          </select>
        </label>
        <label>入库数量<input name="qty" type="number" min={1} step="1" required /></label>
        <label>备注<input name="note" placeholder="到货入库" /></label>
        <button className="btn primary" type="submit">入库</button>
      </form>
      <section className="card">
        <table>
          <thead><tr><th>物料</th><th>属性</th><th>库存</th><th>安全库存</th></tr></thead>
          <tbody>
            {state.materials.map((item) => (
              <tr key={item.id}>
                <td>{item.name}<div className="muted">{item.code}</div></td>
                <td>{item.kind}</td>
                <td className={item.qty <= item.safety_qty ? "bad" : "ok"}>{item.qty} {item.unit}</td>
                <td>{item.safety_qty} {item.unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Vehicles({ vehicles, run }: { vehicles: Vehicle[]; run: (action: () => Promise<void>) => Promise<void> }) {
  return (
    <div className="stack">
      {vehicles.map((vehicle) => <VehicleCard key={vehicle.id} vehicle={vehicle} run={run} />)}
    </div>
  );
}

function VehicleCard({ vehicle, run }: { vehicle: Vehicle; run: (action: () => Promise<void>) => Promise<void> }) {
  async function onBind(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await run(async () => {
      await send(`/api/vehicles/${vehicle.id}/bind`, {
        batterySn: form.get("batterySn"),
        motorSn: form.get("motorSn"),
        controllerSn: form.get("controllerSn"),
      });
    });
  }
  return (
    <form className="card stack" onSubmit={onBind}>
      <div>
        <b>{vehicle.vin}</b>
        <div className="muted">{vehicle.wo_no} · {vehicle.customer_po} · {vehicle.model_name} · {vehicle.status} · {vehicle.current_step}</div>
      </div>
      <div className="row">
        <label>电池序列号<input name="batterySn" defaultValue={vehicle.battery_sn} /></label>
        <label>电机序列号<input name="motorSn" defaultValue={vehicle.motor_sn} /></label>
        <label>控制器序列号<input name="controllerSn" defaultValue={vehicle.controller_sn} /></label>
        <button className="btn" type="submit">保存一车一档</button>
      </div>
    </form>
  );
}

function VehicleTable({ vehicles }: { vehicles: Vehicle[] }) {
  if (vehicles.length === 0) return <p>当前没有在制车辆。</p>;
  return (
    <table>
      <thead><tr><th>车架号</th><th>工单</th><th>工序</th><th>状态</th></tr></thead>
      <tbody>
        {vehicles.map((vehicle) => (
          <tr key={vehicle.id}>
            <td>{vehicle.vin}</td>
            <td>{vehicle.wo_no}</td>
            <td>{vehicle.current_step}</td>
            <td>{vehicle.status}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
