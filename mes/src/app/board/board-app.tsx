"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";

type BoardData = {
  running: number;
  waiting: number;
  done: number;
  reports: number;
  plan: number;
  ranking: { name: string; good: string }[];
  vehicles: { vehicle_no: string; vehicle_model: string; status: string; step_name: string }[];
  shortages: { material_name: string; qty: number }[];
};

const SCREENS = ["总指挥", "员工激励", "缺件警报", "车辆工序进度"];

export function BoardApp() {
  const [data, setData] = useState<BoardData | null>(null);
  const [error, setError] = useState("");
  const [screen, setScreen] = useState(0);
  useEffect(() => {
    const load = () => api<BoardData>("board").then(setData).catch((err: unknown) => setError(err instanceof Error ? err.message : "请先登录管理端"));
    load();
    const refresh = setInterval(load, 15000);
    const rotate = setInterval(() => setScreen((value) => (value + 1) % SCREENS.length), 12000);
    return () => { clearInterval(refresh); clearInterval(rotate); };
  }, []);
  return (
    <main className="board">
      <h1>江西巧途 · 生产运营中心</h1>
      <div className="tabs">{SCREENS.map((name, index) => <button key={name} className={screen === index ? "active" : ""} type="button" onClick={() => setScreen(index)}>{name}</button>)}</div>
      {error ? <p>{error}。<a href="/mes">去登录</a></p> : null}
      {data && screen === 0 ? (
        <div className="grid">
          <div className="stat"><span>今日计划</span><b>{data.plan}</b></div>
          <div className="stat"><span>待生产</span><b>{data.waiting}</b></div>
          <div className="stat"><span>生产中</span><b>{data.running}</b></div>
          <div className="stat"><span>已完成</span><b>{data.done}</b></div>
          <div className="stat"><span>今日良品</span><b>{data.reports}</b></div>
        </div>
      ) : null}
      {data && screen === 1 ? <section>{data.ranking.length === 0 ? <p>今天还没有报工</p> : data.ranking.map((row) => <p key={row.name}>{row.name} · 良品 {row.good}</p>)}</section> : null}
      {data && screen === 2 ? <section>{data.shortages.length === 0 ? <p>关键件库存正常</p> : data.shortages.map((row) => <p key={row.material_name}>{row.material_name} · 在库 {row.qty}</p>)}</section> : null}
      {data && screen === 3 ? <section>{data.vehicles.length === 0 ? <p>暂无在制车辆</p> : data.vehicles.map((row) => <p key={row.vehicle_no}>{row.vehicle_no} · {row.vehicle_model} · {row.status} · {row.step_name}</p>)}</section> : null}
    </main>
  );
}
