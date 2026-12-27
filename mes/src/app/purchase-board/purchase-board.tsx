"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";

type PurchaseData = {
  orders: Record<string, string>[];
  low: Record<string, string>[];
  urgent: Record<string, string>[];
  plan: { done: number; running: number; waiting: number };
};

export function PurchaseBoard() {
  const [data, setData] = useState<PurchaseData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const load = () => api<PurchaseData>("purchase-board").then(setData).catch((err: unknown) => setError(err instanceof Error ? err.message : "请先登录"));
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, []);
  return (
    <main className="wrap">
      <h1>采购看板</h1>
      <p className="hint">缺什么 · 买多少 · 别买错 · 别买多 · 安全库存预警</p>
      {error ? <div className="error">{error} <a href="/mes">去登录</a></div> : null}
      <section className="card">
        <h2>月度计划</h2>
        <div className="grid">
          <div className="stat"><span>已完成</span><b>{data?.plan.done ?? 0}</b></div>
          <div className="stat"><span>生产中</span><b>{data?.plan.running ?? 0}</b></div>
          <div className="stat"><span>待生产</span><b>{data?.plan.waiting ?? 0}</b></div>
        </div>
      </section>
      <section className="card"><h2>自动采购待办</h2>{!data || data.orders.length === 0 ? <p>暂无待办</p> : data.orders.map((o) => <p key={o.po_no}>{o.po_no} · {o.supplier_code} · {o.material_name} · {o.status}</p>)}</section>
      <section className="card"><h2>紧急 / 超期采购</h2>{!data || data.urgent.length === 0 ? <p>暂无紧急采购</p> : data.urgent.map((o) => <p key={o.po_no}>{o.po_no} · {o.material_name} · 交期 {o.delivery_date}</p>)}</section>
      <section className="card"><h2>通用库存概览</h2>{!data || data.low.length === 0 ? <p>暂无库存</p> : data.low.map((o) => <p key={o.material_name}>{o.material_name} · {o.qty}</p>)}</section>
    </main>
  );
}
