"use client";

import { FormEvent, useState } from "react";
import { api } from "@/lib/client";

export function SupplierApp() {
  const [ready, setReady] = useState(false);
  const [orders, setOrders] = useState<Record<string, string>[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const data = await api<{ orders: Record<string, string>[] }>("supplier/orders");
    setOrders(data.orders);
    setReady(true);
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("supplier/login", { code: form.get("code"), password: form.get("password") });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败");
    }
  }

  if (!ready) {
    return (
      <main className="login">
        <form className="card" onSubmit={login} style={{ width: 340 }}>
          <h1>供应商门户</h1>
          {error ? <div className="error">{error}</div> : null}
          <label>供应商代码<input name="code" required /></label>
          <label>密码<input name="password" type="password" required /></label>
          <button className="btn primary" type="submit">登录</button>
        </form>
      </main>
    );
  }

  return (
    <main className="wrap">
      <h1>供应商门户</h1>
      {notice ? <div className="ok">{notice}</div> : null}
      {error ? <div className="error">{error}</div> : null}
      {orders.length === 0 ? <p>暂无采购单</p> : orders.map((order) => (
        <p key={order.id}>{order.po_no} · {order.material_name} · {order.qty}{order.unit} · {order.status}
          {order.status === "已下发" ? <button className="btn" type="button" onClick={async () => { await api("supplier/accept", { id: order.id }); await load(); }}>接单</button> : null}
          {order.status === "已接单" ? <button className="btn primary" type="button" onClick={async () => { const result = await api<{ batchCode: string }>("supplier/ship", { id: order.id }); setNotice(`已生成送货码 ${result.batchCode}`); await load(); }}>生成二维码并送货</button> : null}
        </p>
      ))}
    </main>
  );
}
