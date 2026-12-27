"use client";

import { FormEvent, useEffect, useState } from "react";
import { api } from "@/lib/client";

export function MobileApp() {
  const [name, setName] = useState("");
  const [tab, setTab] = useState("扫码报工");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [orders, setOrders] = useState<Record<string, string>[]>([]);

  useEffect(() => {
    api<{ user: { name: string } }>("auth/me").then((data) => setName(data.user.name)).catch(() => setName(""));
  }, []);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("auth/login", { account: form.get("account"), password: form.get("password") });
      const me = await api<{ user: { name: string } }>("auth/me");
      setName(me.user.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败");
    }
  }

  if (!name) {
    return (
      <main className="login">
        <form className="card" onSubmit={login} style={{ width: 340 }}>
          <h1>手机端登录</h1>
          {error ? <div className="error">{error}</div> : null}
          <label>账号<input name="account" required /></label>
          <label>密码<input name="password" type="password" required /></label>
          <button className="btn primary" type="submit">登录</button>
        </form>
      </main>
    );
  }

  return (
    <main className="wrap">
      <h1>手机报工</h1>
      <p>{name}</p>
      <div className="tabs">
        {["工单", "扫码报工", "整单领料", "库存", "追溯", "质检", "停工", "收入"].map((item) => (
          <button key={item} className={tab === item ? "active" : ""} type="button" onClick={() => setTab(item)}>{item}</button>
        ))}
      </div>
      {error ? <div className="error">{error}</div> : null}
      {notice ? <div className="ok">{notice}</div> : null}
      {tab === "工单" ? <button className="btn" type="button" onClick={async () => setOrders((await api<{ orders: Record<string, string>[] }>("orders")).orders)}>刷新工单</button> : null}
      {tab === "工单" ? (orders.length === 0 ? <p>暂无工单</p> : orders.map((o) => <p key={o.id}>{o.vehicle_no} · {o.status}</p>)) : null}
      {tab === "扫码报工" ? <MobileScan setError={setError} setNotice={setNotice} /> : null}
      {tab === "整单领料" ? <MobilePick setError={setError} setNotice={setNotice} /> : null}
      {tab === "库存" ? <MobileInventory /> : null}
      {tab === "追溯" ? <MobileTrace setError={setError} /> : null}
      {tab === "质检" ? <MobileQc setError={setError} setNotice={setNotice} /> : null}
      {tab === "停工" ? <MobileIdle setError={setError} setNotice={setNotice} /> : null}
      {tab === "收入" ? <MobilePay setError={setError} /> : null}
    </main>
  );
}

function MobileScan({ setError, setNotice }: { setError: (v: string) => void; setNotice: (v: string) => void }) {
  const [order, setOrder] = useState<{ id: number; vehicle_no: string } | null>(null);
  const [steps, setSteps] = useState<{ step_name: string; status: string }[]>([]);
  const [batch, setBatch] = useState("");
  return (
    <div className="card">
      <form onSubmit={async (event) => {
        event.preventDefault();
        const code = String(new FormData(event.currentTarget).get("code") ?? "");
        try {
          const scan = await api<{ kind: string; order?: { id: number; vehicle_no: string }; steps?: { step_name: string; status: string }[]; batch?: { batch_code: string } }>("scan", { code });
          setOrder(scan.order ?? null);
          setSteps(scan.steps ?? []);
          setBatch(scan.batch?.batch_code ?? "");
          if (scan.kind !== "vehicle") setNotice("已识别零部件码，可在下方做入库或领料");
        } catch (err) { setError(err instanceof Error ? err.message : "失败"); }
      }}>
        <label>扫码或输入车号、批次码<input name="code" required /></label>
        <button className="btn primary" type="submit">识别</button>
      </form>
      {order ? <form className="form" onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        try {
          await api("report", { order_id: order.id, step_name: form.get("step_name"), good_qty: form.get("good_qty"), defect_qty: form.get("defect_qty") });
          setNotice(`已报工 ${order.vehicle_no}`);
        } catch (err) { setError(err instanceof Error ? err.message : "报工失败"); }
      }}>
        <p>车辆 {order.vehicle_no}</p>
        <label>工序<select name="step_name">{steps.filter((step) => step.status !== "已完成").map((step) => <option key={step.step_name}>{step.step_name}</option>)}</select></label>
        <label>良品<input name="good_qty" type="number" defaultValue={1} /></label>
        <label>不良<input name="defect_qty" type="number" defaultValue={0} /></label>
        <button className="btn primary" type="submit">提交报工</button>
      </form> : null}
      {batch ? <form className="form" onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        try { await api("stock", { code: batch, op: form.get("op"), qty: form.get("qty") }); setNotice("库存操作已提交"); }
        catch (err) { setError(err instanceof Error ? err.message : "操作失败"); }
      }}>
        <p>批次 {batch}</p>
        <label>操作<select name="op"><option value="arrival">采购到货</option><option value="inspect_pass">检验合格</option><option value="inbound">仓库入库</option><option value="requisition">员工领料</option></select></label>
        <label>数量<input name="qty" type="number" defaultValue={1} /></label>
        <button className="btn" type="submit">提交库存操作</button>
      </form> : null}
    </div>
  );
}

function MobilePick({ setError, setNotice }: { setError: (v: string) => void; setNotice: (v: string) => void }) {
  return (
    <form className="card form" onSubmit={async (event) => {
      event.preventDefault();
      const formEl = event.currentTarget;
      const form = new FormData(formEl);
      try {
        const scan = await api<{ kind: string; order?: { id: number; vehicle_no: string } }>("scan", { code: form.get("vehicle") });
        if (scan.kind !== "vehicle" || !scan.order) throw new Error("请先识别车辆编号");
        await api("stock", { code: form.get("batch"), op: "requisition", qty: form.get("qty"), order_id: scan.order.id });
        setNotice(`已为 ${scan.order.vehicle_no} 领料`);
        formEl.reset();
      } catch (err) { setError(err instanceof Error ? err.message : "领料失败"); }
    }}>
      <h2>整单领料</h2>
      <p className="hint">先填车辆编号，再填这台车要领的批次码和数量。</p>
      <label>车辆编号<input name="vehicle" required /></label>
      <label>批次码<input name="batch" required /></label>
      <label>数量<input name="qty" type="number" defaultValue={1} required /></label>
      <button className="btn primary" type="submit">确认领料</button>
    </form>
  );
}

function MobileInventory() {
  const [text, setText] = useState("点刷新查看库存");
  return <section className="card"><button className="btn" type="button" onClick={async () => {
    const data = await api<{ materials: { material_name: string; qty: string }[] }>("inventory");
    setText(data.materials.length ? data.materials.map((m) => `${m.material_name} ${m.qty}`).join("；") : "暂无库存");
  }}>刷新库存</button><p>{text}</p></section>;
}

function MobileTrace({ setError }: { setError: (v: string) => void }) {
  const [text, setText] = useState("");
  return <form className="card" onSubmit={async (event) => {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code") ?? "");
    try {
      const data = await api<{ batch: { batch_code: string; material_name: string } }>(`trace?code=${encodeURIComponent(code)}`);
      setText(`${data.batch.batch_code} ${data.batch.material_name}`);
    } catch (err) { setError(err instanceof Error ? err.message : "查询失败"); }
  }}><input name="code" placeholder="批次码或件码" /><button className="btn primary" type="submit">查询追溯</button><p>{text}</p></form>;
}

function MobileQc({ setError, setNotice }: { setError: (v: string) => void; setNotice: (v: string) => void }) {
  return <form className="card form" onSubmit={async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const scan = await api<{ order?: { id: number } }>("scan", { code: form.get("code") });
      if (!scan.order) throw new Error("请输入车辆编号");
      await api("inspect", { order_id: scan.order.id, kind: form.get("kind"), result: form.get("result"), issue_desc: form.get("issue_desc") });
      setNotice("质检已记录");
    } catch (err) { setError(err instanceof Error ? err.message : "质检失败"); }
  }}>
    <label>车辆编号<input name="code" required /></label>
    <label>检验类型<select name="kind"><option>来料检验</option><option>首件检验</option><option>过程检验</option><option>PDI检验</option><option>巡检</option><option>路试</option></select></label>
    <label>结果<select name="result"><option>合格</option><option>不合格</option></select></label>
    <label>问题描述<input name="issue_desc" /></label>
    <button className="btn primary" type="submit">提交质检</button>
  </form>;
}

function MobileIdle({ setError, setNotice }: { setError: (v: string) => void; setNotice: (v: string) => void }) {
  return <div className="card">
    <form onSubmit={async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      try { await api("idle/request", { kind: "shortage", content: form.get("content"), missing_part: form.get("missing_part") }); setNotice("已上报内勤开码"); }
      catch (err) { setError(err instanceof Error ? err.message : "上报失败"); }
    }}>
      <h2>缺件停工，上报内勤开码</h2>
      <label>缺什么件<input name="missing_part" /></label>
      <label>工作内容<input name="content" required /></label>
      <button className="btn" type="submit">上报</button>
    </form>
    <form onSubmit={async (event) => {
      event.preventDefault();
      const ticket = String(new FormData(event.currentTarget).get("ticket_no") ?? "");
      try { const result = await api<{ status: string }>("idle/scan", { ticket_no: ticket }); setNotice(result.status); }
      catch (err) { setError(err instanceof Error ? err.message : "计时失败"); }
    }}>
      <label>计时码<input name="ticket_no" /></label>
      <button className="btn primary" type="submit">开始或停止计时</button>
    </form>
  </div>;
}

function MobilePay({ setError }: { setError: (v: string) => void }) {
  const [text, setText] = useState("仅本人可在管理端计件页查看全部。这里显示今日是否有记录。");
  return <section className="card"><button className="btn" type="button" onClick={async () => {
    try {
      const data = await api<{ rows: unknown[] }>("wages?from=2020-01-01&to=2099-01-01");
      setText(data.rows.length ? `可见计件 ${data.rows.length} 条` : "暂无收入记录");
    } catch (err) { setError(err instanceof Error ? err.message : "无权查看"); }
  }}>查看收入</button><p>{text}</p></section>;
}
