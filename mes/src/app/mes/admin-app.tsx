"use client";

import { FormEvent, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { DESTINATIONS, ROLES, VEHICLE_MODELS, WAREHOUSES, ZONES } from "@/lib/constants";

function roleName(role: string) {
  return ROLES.find(([value]) => value === role)?.[1] ?? role;
}

type User = { name: string; role: string; roleLabel: string };
const TABS = ["看板", "智能排产", "BOM 采购", "零部件采购", "供应商管理", "生成二维码", "生产订单", "扫码报工", "计件工资", "停工计时", "人员管理", "库存", "追溯查询"];

export function AdminApp() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState("看板");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    api<{ user: User }>("auth/me").then((data) => setUser(data.user)).catch(() => setUser(null)).finally(() => setReady(true));
  }, []);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    try {
      await api("auth/login", { account: form.get("account"), password: form.get("password") });
      const me = await api<{ user: User }>("auth/me");
      setUser(me.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败");
    }
  }

  if (!ready) return <main className="wrap"><p>正在检查登录…</p></main>;
  if (!user) {
    return (
      <main className="login">
        <form className="card" onSubmit={login} style={{ width: 360 }}>
          <h1>管理端登录</h1>
          <p className="hint">江西巧途 MES。生产员工请用 <a href="/m">手机报工</a>。</p>
          {error ? <div className="error">{error}</div> : null}
          <label>账号<input name="account" autoComplete="username" required /></label>
          <label>密码<input name="password" type="password" autoComplete="current-password" required /></label>
          <button className="btn primary" type="submit">登录</button>
          <p className="hint">飞书登录、微信登录要等企业应用开通后才能用。现在用账号密码登录。</p>
        </form>
      </main>
    );
  }

  return (
    <main>
      <header className="header">
        <h1>江西巧途 MES 数字化生产追溯</h1>
        <p>采购 · 质检 · 仓库 · 生产 · 报工 · 全程扫码追溯</p>
        <div className="row">
          <a href="/board" target="_blank">生产看板</a>
          <a href="/purchase-board" target="_blank">采购看板</a>
          <a href="/m" target="_blank">扫码报工</a>
          <a href="/supplier" target="_blank">供应商门户</a>
        </div>
        <p>已登录：{user.name}（{user.roleLabel}）</p>
        <button className="btn" type="button" onClick={async () => { await api("auth/logout", {}); setUser(null); }}>退出登录</button>
      </header>
      <div className="wrap">
        <SearchBox />
        <div className="tabs">
          {TABS.map((item) => <button key={item} className={tab === item ? "active" : ""} type="button" onClick={() => { setTab(item); setError(""); setNotice(""); }}>{item}</button>)}
        </div>
        {error ? <div className="error">{error}</div> : null}
        {notice ? <div className="ok">{notice}</div> : null}
        <Panel tab={tab} setError={setError} setNotice={setNotice} admin={user.role === "admin"} />
      </div>
    </main>
  );
}

function SearchBox() {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  return (
    <div className="card">
      <div className="row">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索订单号 / 车号 / 客户订单号" />
        <button className="btn primary" type="button" onClick={async () => {
          const data = await api<{ orders: Record<string, string>[] }>(`search?q=${encodeURIComponent(q)}`);
          setRows(data.orders);
        }}>搜索订单</button>
      </div>
      {rows.map((row) => <p key={row.id}>{row.vehicle_no} · {row.order_no} · {row.customer_order_no} · {row.status} · <a href={`/flowcard/${row.id}`}>流转卡</a></p>)}
    </div>
  );
}

function Panel({ tab, setError, setNotice, admin }: { tab: string; setError: (v: string) => void; setNotice: (v: string) => void; admin: boolean }) {
  if (tab === "看板") return <Dashboard />;
  if (tab === "智能排产") return <Schedule setError={setError} setNotice={setNotice} />;
  if (tab === "BOM 采购") return <Bom setError={setError} setNotice={setNotice} />;
  if (tab === "零部件采购") return <SpotPo setError={setError} setNotice={setNotice} />;
  if (tab === "供应商管理") return <Suppliers setError={setError} setNotice={setNotice} />;
  if (tab === "生成二维码") return <QrCreate setError={setError} setNotice={setNotice} />;
  if (tab === "生产订单") return <Orders setError={setError} setNotice={setNotice} />;
  if (tab === "扫码报工") return <Scan setError={setError} setNotice={setNotice} />;
  if (tab === "计件工资") return <Wages admin={admin} setError={setError} setNotice={setNotice} />;
  if (tab === "停工计时") return <Idle setError={setError} setNotice={setNotice} />;
  if (tab === "人员管理") return <Employees setError={setError} setNotice={setNotice} />;
  if (tab === "库存") return <Inventory setError={setError} setNotice={setNotice} />;
  return <Trace setError={setError} />;
}

function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  async function reload() {
    try { setData(await api<T>(path)); setError(""); }
    catch (err) { setError(err instanceof Error ? err.message : "读取失败"); }
  }
  useEffect(() => { reload(); }, [path]);
  return { data, error, reload };
}

function Dashboard() {
  const { data, error } = useLoad<{ cards: Record<string, number>; quality: Record<string, string | number>; ranking: Record<string, string>[]; recent: Record<string, string>[]; orders: Record<string, string>[] }>("dashboard");
  if (error) return <div className="error">{error}</div>;
  if (!data) return <p>正在读取看板…</p>;
  const labels: [string, string][] = [["batches", "总批次"], ["stock", "在库批次"], ["pending", "待检验"], ["running", "生产中"], ["waiting", "待生产"], ["reports", "今日报工"], ["assemble", "组装误报待核"]];
  return (
    <div>
      <div className="grid">{labels.map(([key, label]) => <div className="stat" key={key}><span>{label}</span><b>{data.cards[key]}</b></div>)}</div>
      <section className="card"><h2>整车组装核对</h2><p className="hint">每台流转卡必须选整车组装有或无。当前待核 {data.cards.assemble} 台。</p></section>
      <section className="card"><h2>质量统计（近30天）</h2><p>检验 {data.quality.total}，不合格 {data.quality.fail}，一次合格率 {data.quality.passRate}</p></section>
      <section className="card"><h2>生产进度</h2>{data.orders.length === 0 ? <p>暂无生产订单</p> : data.orders.map((o) => <p key={o.id}>{o.vehicle_no} · {o.vehicle_model} · {o.status}</p>)}</section>
      <section className="card"><h2>员工报工排行榜</h2>{data.ranking.length === 0 ? <p>今天还没有报工</p> : data.ranking.map((r) => <p key={r.name}>{r.name} · 良品 {r.good} · 报工 {r.times}</p>)}</section>
      <section className="card"><h2>最近操作记录</h2>{data.recent.length === 0 ? <p>暂无操作</p> : data.recent.map((r, i) => <p key={i}>{r.time} · {r.action} · {r.operator} · {r.qty}</p>)}</section>
    </div>
  );
}

function Schedule({ setError, setNotice }: { setError: (v: string) => void; setNotice: (v: string) => void }) {
  const { data, reload } = useLoad<{ rules: string; ready: Record<string, string>[]; blocked: Record<string, string>[]; week: { day: number; orders: Record<string, string>[] }[]; capacity: number }>("schedule");
  const [sim, setSim] = useState<{ ready: Record<string, string>[] } | null>(null);
  if (!data) return <p>正在读取排产…</p>;
  const queue = sim?.ready ?? data.ready;
  return (
    <div>
      <section className="card"><h2>智能排产</h2><p className="hint">{data.rules}</p><p>日产能 {data.capacity} 台。可开工 {data.ready.length} 台，等料 {data.blocked.length} 台。</p>
        <button className="btn" type="button" onClick={() => { setSim(null); reload(); }}>刷新</button>
        <button className="btn primary" type="button" onClick={async () => { try { await api("orders/action", { action: "plan", id: 0 }); setNotice("已写入今天的计划开工日"); reload(); } catch (err) { setError(err instanceof Error ? err.message : "失败"); } }}>写入计划开工日</button>
      </section>
      <section className="card"><h3>今日开工队列</h3>{queue.length === 0 ? <p>暂无</p> : queue.map((o, index) => <p key={o.id}>{index + 1} · {o.priority} · {o.vehicle_no} · {o.order_no} · {o.vehicle_model}</p>)}</section>
      <section className="card"><h3>本周排程（含换型）</h3>{data.week.every((day) => day.orders.length === 0) ? <p>本周暂无排程</p> : data.week.map((day) => <p key={day.day}>第 {day.day} 天：{day.orders.length ? day.orders.map((o) => o.vehicle_no).join("、") : "空"}</p>)}</section>
      <section className="card"><h3>等料不可开工</h3>{data.blocked.length === 0 ? <p>暂无</p> : data.blocked.map((o) => <p key={o.id}>{o.vehicle_no} · 缺 {o.missing}</p>)}</section>
      <section className="card"><h3>插单仿真</h3><p className="hint">先看影响，不改正式计划。输入订单 ID，按 A 紧急插到最前。</p>
        <form className="row" onSubmit={async (event) => {
          event.preventDefault();
          const id = String(new FormData(event.currentTarget).get("id") ?? "");
          try { setSim(await api<{ ready: Record<string, string>[] }>("schedule/simulate", { id })); setNotice("这是仿真结果，正式计划没有改"); }
          catch (err) { setError(err instanceof Error ? err.message : "仿真失败"); }
        }}>
          <input name="id" placeholder="订单 ID" />
          <button className="btn" type="submit">模拟插单</button>
          <button className="btn" type="button" onClick={() => setSim(null)}>恢复原计划</button>
        </form>
      </section>
    </div>
  );
}

function Bom({ setError, setNotice }: { setError: (v: string) => void; setNotice: (v: string) => void }) {
  const { data, reload } = useLoad<{ items: Record<string, string>[] }>("bom");
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    try {
      await api("bom", Object.fromEntries(form.entries()));
      formEl.reset();
      setNotice("BOM 物料已保存");
      reload();
    } catch (err) { setError(err instanceof Error ? err.message : "保存失败"); }
  }
  async function explode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const result = await api<{ created: string[] }>("bom/explode", Object.fromEntries(form.entries()));
      setNotice(`已生成采购单 ${result.created.join("、")}`);
    } catch (err) { setError(err instanceof Error ? err.message : "展开失败"); }
  }
  return (
    <div>
      <section className="card">
        <h2>BOM 采购</h2>
        <p className="hint">新工厂还没有 BOM。先在这里维护模板，再按订单配置展开采购单。</p>
        <form className="form" onSubmit={add}>
          <label>模板名称<input name="template_name" defaultValue="默认BOM" /></label>
          <label>车型<select name="vehicle_model"><option value="">全部车型</option>{VEHICLE_MODELS.map((m) => <option key={m}>{m}</option>)}</select></label>
          <label>物料编码<input name="material_code" required /></label>
          <label>物料名称<input name="material_name" required /></label>
          <label>规格<input name="spec" /></label>
          <label>单台用量<input name="qty" type="number" defaultValue={1} /></label>
          <label>单位<input name="unit" defaultValue="个" /></label>
          <label>供应商代码<input name="supplier_code" /></label>
          <label>追溯模式<select name="trace_mode"><option value="box">一箱一码</option><option value="single">一件一码</option></select></label>
          <label>关键件<select name="critical"><option value="">否</option><option value="true">是</option></select></label>
          <button className="btn primary" type="submit">保存 BOM 物料</button>
        </form>
      </section>
      <section className="card">
        <h3>按订单配置展开采购单</h3>
        <form className="form" onSubmit={explode}>
          <label>模板<input name="template_name" defaultValue="默认BOM" /></label>
          <label>车型<select name="vehicle_model">{VEHICLE_MODELS.map((m) => <option key={m}>{m}</option>)}</select></label>
          <label>台数<input name="qty" type="number" defaultValue={1} /></label>
          <label>客户订单号<input name="order_ref" /></label>
          <button className="btn primary" type="submit">展开 BOM 并生成采购单</button>
        </form>
      </section>
      <section className="card"><h3>BOM 物料</h3>{!data || data.items.length === 0 ? <p>暂无 BOM</p> : data.items.map((item) => <p key={item.id}>{item.template_name} · {item.material_name} · {item.qty}{item.unit} · {item.supplier_code || "未填供应商"}</p>)}</section>
    </div>
  );
}

function SpotPo({ setError, setNotice }: { setError: (v: string) => void; setNotice: (v: string) => void }) {
  const suppliers = useLoad<{ suppliers: Record<string, string>[] }>("suppliers");
  const orders = useLoad<{ orders: Record<string, string>[] }>("purchase-orders");
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    try {
      const result = await api<{ po: string }>("purchase-orders", { ...Object.fromEntries(form.entries()), issue: form.get("issue") === "on" });
      setNotice(`已创建 ${result.po}`);
      formEl.reset();
      orders.reload();
    } catch (err) { setError(err instanceof Error ? err.message : "创建失败"); }
  }
  return (
    <div>
      <section className="card"><h2>零部件单独采购</h2><p className="hint">不走 BOM 整单时使用。下发后供应商登录门户接单、送货。</p>
        <form className="form" onSubmit={create}>
          <label>供应商<select name="supplier_code" required><option value="">请选择</option>{suppliers.data?.suppliers.map((s) => <option key={s.code} value={s.code}>{s.code} {s.name}</option>)}</select></label>
          <label>物料名称<input name="material_name" required /></label>
          <label>规格<input name="spec" /></label>
          <label>数量<input name="qty" type="number" defaultValue={1} required /></label>
          <label>单位<input name="unit" defaultValue="个" /></label>
          <label>追溯模式<select name="trace_mode"><option value="box">一箱一码</option><option value="single">一件一码</option></select></label>
          <label>交期<input name="delivery_date" type="date" /></label>
          <label>关联订单<input name="order_ref" /></label>
          <label>备注<input name="remark" /></label>
          <label><input name="issue" type="checkbox" defaultChecked /> 保存后立即下发</label>
          <button className="btn primary" type="submit">创建采购单</button>
        </form>
      </section>
      <section className="card"><h3>采购单列表</h3>{!orders.data || orders.data.orders.length === 0 ? <p>暂无采购单</p> : orders.data.orders.map((o) => (
        <p key={o.id}>{o.po_no} · {o.supplier_code} · {o.material_name} · {o.qty}{o.unit} · {o.status}
          {o.status === "草稿" || o.status === "待下发" ? <button className="btn" type="button" onClick={async () => { await api("purchase-orders/status", { id: o.id, status: "已下发" }); orders.reload(); }}>下发</button> : null}
          <button className="btn" type="button" onClick={async () => { await api("purchase-orders/status", { id: o.id, status: "已取消" }); orders.reload(); }}>取消</button>
        </p>
      ))}</section>
    </div>
  );
}

function Suppliers({ setError, setNotice }: { setError: (v: string) => void; setNotice: (v: string) => void }) {
  const { data, reload } = useLoad<{ suppliers: Record<string, string>[] }>("suppliers");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    try {
      await api("suppliers", Object.fromEntries(new FormData(formEl).entries()));
      setNotice("供应商已保存");
      formEl.reset();
      reload();
    } catch (err) { setError(err instanceof Error ? err.message : "保存失败"); }
  }
  return (
    <div>
      <section className="card"><h2>供应商门户</h2><p>登录地址：<a href="/supplier">/supplier</a>。账号是供应商代码。</p></section>
      <form className="card form" onSubmit={save}>
        <h2>维护供应商资料</h2>
        <label>供应商代码<input name="code" required /></label>
        <label>供应商名称<input name="name" required /></label>
        <label>联系人<input name="contact" /></label>
        <label>电话<input name="phone" /></label>
        <label>门户密码<input name="password" /></label>
        <button className="btn primary" type="submit">保存供应商</button>
      </form>
      <section className="card"><h3>已开通供应商</h3>{!data || data.suppliers.length === 0 ? <p>暂无供应商</p> : data.suppliers.map((s) => <p key={s.id}>{s.code} · {s.name} · {s.contact} · {s.phone}</p>)}</section>
    </div>
  );
}

function QrCreate({ setError, setNotice }: { setError: (v: string) => void; setNotice: (v: string) => void }) {
  const [codes, setCodes] = useState<string[]>([]);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const result = await api<{ created: string[] }>("batches", Object.fromEntries(form.entries()));
      setCodes(result.created);
      setNotice(`已生成 ${result.created.length} 个编码`);
    } catch (err) { setError(err instanceof Error ? err.message : "生成失败"); }
  }
  return (
    <div>
      <form className="card form" onSubmit={create}>
        <h2>新建物料批次并生成二维码</h2>
        <p className="hint">大件用一件一码，小件用一箱一码。一次最多 200 张。</p>
        <label>追溯模式<select name="trace_mode"><option value="box">一箱一码</option><option value="single">一件一码</option></select></label>
        <label>供应商代码<input name="supplier_code" required /></label>
        <label>物料名称<input name="material_name" required /></label>
        <label>规格<input name="spec" /></label>
        <label>出厂批次号<input name="factory_batch" required /></label>
        <label>生产日期<input name="production_date" type="date" /></label>
        <label>数量<input name="qty" type="number" defaultValue={1} required /></label>
        <label>打印张数<input name="box_count" type="number" defaultValue={1} /></label>
        <label>单位<input name="unit" defaultValue="个" /></label>
        <button className="btn primary" type="submit">生成批次与二维码</button>
      </form>
      {codes.length ? <section className="card"><h3>二维码已生成</h3>
        <div className="qr-grid">{codes.map((code) => <figure key={code}><img alt={code} src={`/api/qrcode?text=${encodeURIComponent(code)}`} /><figcaption>{code}</figcaption></figure>)}</div>
        <button className="btn primary" type="button" onClick={() => window.print()}>打印二维码</button>
      </section> : null}
    </div>
  );
}

function Orders({ setError, setNotice }: { setError: (v: string) => void; setNotice: (v: string) => void }) {
  const { data, reload } = useLoad<{ orders: Record<string, string>[] }>("orders");
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    try {
      const result = await api<{ id: number }>("orders", { ...Object.fromEntries(form.entries()), draft: form.get("draft") === "on", config: { color: form.get("color"), assemble: form.get("assemble_required") } });
      setNotice("订单已创建");
      formEl.reset();
      reload();
      window.open(`/flowcard/${result.id}`, "_blank");
    } catch (err) { setError(err instanceof Error ? err.message : "创建失败"); }
  }
  const orders = data?.orders ?? [];
  return (
    <div>
      <section className="card"><h2>草稿订单</h2>{orders.filter((o) => o.status === "草稿").length === 0 ? <p>暂无草稿</p> : orders.filter((o) => o.status === "草稿").map((o) => (
        <p key={o.id}>{o.order_no} · {o.vehicle_no} · {o.vehicle_model}
          <button className="btn" type="button" onClick={async () => { await api("orders/action", { id: o.id, action: "confirm" }); reload(); }}>确认生成正式订单</button>
          <button className="btn" type="button" onClick={async () => { await api("orders/action", { id: o.id, action: "review" }); reload(); }}>转发评审</button>
          <button className="btn" type="button" onClick={async () => { await api("orders/action", { id: o.id, action: "delete" }); reload(); }}>删除</button>
        </p>
      ))}</section>
      <form className="card form" onSubmit={create}>
        <h2>创建生产订单（车辆流转卡）</h2>
        <label>订单编号<input name="order_no" required /></label>
        <label>客户订单号<input name="customer_order_no" /></label>
        <label>客户<input name="customer" /></label>
        <label>车辆编号<input name="vehicle_no" required /></label>
        <label>车型<select name="vehicle_model">{VEHICLE_MODELS.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label>颜色<input name="color" /></label>
        <label>座位<input name="seats" /></label>
        <label>交期<input name="due_date" type="date" /></label>
        <label>优先级<select name="priority"><option value="C">C 正常</option><option value="B">B 逾期发货优先</option><option value="A">A 紧急优先</option></select></label>
        <label>整车组装<select name="assemble_required"><option>有</option><option>无</option></select></label>
        <label>工序<input name="steps_text" placeholder="留空则用默认工序" /></label>
        <label><input name="draft" type="checkbox" /> 先存为草稿</label>
        <button className="btn primary" type="submit">创建订单并打开流转卡</button>
      </form>
      <section className="card"><h2>官网订单到账后拆解 BOM</h2><p className="hint">财务确认到账后，管理员查询订单号并确认到账，系统按 BOM 拆出采购单。新工厂还没有官网订单。</p>
        <form className="row" onSubmit={async (event) => {
          event.preventDefault();
          const orderNo = String(new FormData(event.currentTarget).get("order_no") ?? "");
          try {
            const data = await api<{ orders: Record<string, string>[] }>(`finance?order_no=${encodeURIComponent(orderNo)}`);
            if (!data.orders.length) { setNotice("没有找到这张订单"); return; }
            for (const order of data.orders) await api("orders/action", { id: order.id, action: "finance" });
            setNotice(`已确认到账并拆解 ${data.orders.length} 台`);
            reload();
          } catch (err) { setError(err instanceof Error ? err.message : "确认失败"); }
        }}>
          <input name="order_no" placeholder="订单号或客户订单号" />
          <button className="btn primary" type="submit">到账后拆解 BOM</button>
        </form>
      </section>
      <section className="card"><h2>进行中的订单</h2>{orders.filter((o) => o.status === "待生产" || o.status === "生产中").length === 0 ? <p>暂无进行中订单</p> : orders.filter((o) => o.status === "待生产" || o.status === "生产中").map((o) => (
        <p key={o.id}>{o.vehicle_no} · {o.order_no} · {o.status} · <a href={`/flowcard/${o.id}`}>流转卡</a>
          {o.status === "待生产" ? <button className="btn" type="button" onClick={async () => { await api("orders/action", { id: o.id, action: "start" }); reload(); }}>开工</button> : null}
        </p>
      ))}</section>
      <section className="card"><h2>已完成</h2>{orders.filter((o) => o.status === "已完成").length === 0 ? <p>暂无完工订单</p> : orders.filter((o) => o.status === "已完成").map((o) => <p key={o.id}>{o.vehicle_no} · {o.order_no}</p>)}</section>
    </div>
  );
}

function Scan({ setError, setNotice }: { setError: (v: string) => void; setNotice: (v: string) => void }) {
  const [code, setCode] = useState("");
  const [scan, setScan] = useState<Record<string, unknown> | null>(null);
  async function lookup() {
    try { setScan(await api("scan", { code })); setError(""); }
    catch (err) { setError(err instanceof Error ? err.message : "识别失败"); }
  }
  const order = scan?.order as Record<string, string> | undefined;
  const steps = (scan?.steps as { step_name: string; status: string }[] | undefined) ?? [];
  const batch = scan?.batch as Record<string, string> | undefined;
  return (
    <div>
      <section className="card">
        <h2>扫码报工</h2>
        <p className="hint">扫车辆码报工，扫零部件码做入库和领料。</p>
        <textarea value={code} onChange={(e) => setCode(e.target.value)} placeholder="粘贴二维码内容、车号或批次码" />
        <button className="btn primary" type="button" onClick={lookup}>识别</button>
      </section>
      {order ? <section className="card"><h3>车辆报工 {order.vehicle_no}</h3>
        <form className="form" onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          try { await api("report", { order_id: order.id, step_name: form.get("step_name"), good_qty: form.get("good_qty"), defect_qty: form.get("defect_qty"), remark: form.get("remark") }); setNotice("报工已提交"); lookup(); }
          catch (err) { setError(err instanceof Error ? err.message : "报工失败"); }
        }}>
          <label>工序<select name="step_name">{steps.map((s) => <option key={s.step_name}>{s.step_name}</option>)}</select></label>
          <label>良品<input name="good_qty" type="number" defaultValue={1} /></label>
          <label>不良<input name="defect_qty" type="number" defaultValue={0} /></label>
          <label>备注<input name="remark" /></label>
          <button className="btn primary" type="submit">提交报工</button>
        </form>
        {steps.map((s) => <p key={s.step_name}>{s.step_name} · {s.status}</p>)}
      </section> : null}
      {batch ? <section className="card"><h3>批次 {batch.batch_code} · {batch.material_name} · {batch.status}</h3>
        <div className="row">
          <button className="btn" type="button" onClick={async () => { await api("stock", { code: batch.batch_code, op: "arrival", qty: 0 }); setNotice("已确认到货"); lookup(); }}>采购到货</button>
          <button className="btn" type="button" onClick={async () => { await api("stock", { code: batch.batch_code, op: "inspect_pass", qty: 0 }); lookup(); }}>检验合格</button>
          <button className="btn" type="button" onClick={async () => { await api("stock", { code: batch.batch_code, op: "inspect_fail", qty: 0 }); lookup(); }}>检验不合格</button>
        </div>
        <form className="form" onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          try { await api("stock", { code: batch.batch_code, op: "inbound", qty: form.get("qty"), warehouse: form.get("warehouse"), zone: form.get("zone") }); setNotice("已入库"); lookup(); }
          catch (err) { setError(err instanceof Error ? err.message : "入库失败"); }
        }}>
          <label>实收<input name="qty" type="number" defaultValue={batch.remain_qty} /></label>
          <label>仓库<select name="warehouse">{WAREHOUSES.map((w) => <option key={w}>{w}</option>)}</select></label>
          <label>区域<select name="zone">{ZONES.map((z) => <option key={z}>{z}</option>)}</select></label>
          <button className="btn primary" type="submit">仓库入库</button>
        </form>
        <form className="form" onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          try { await api("stock", { code: batch.batch_code, op: form.get("op"), qty: form.get("qty"), destination: form.get("destination") }); setNotice("已出库"); lookup(); }
          catch (err) { setError(err instanceof Error ? err.message : "出库失败"); }
        }}>
          <label>数量<input name="qty" type="number" defaultValue={1} /></label>
          <label>目的地<select name="destination">{DESTINATIONS.map((d) => <option key={d}>{d}</option>)}</select></label>
          <label>操作<select name="op"><option value="requisition">员工领料</option><option value="ship">批量发货出库</option></select></label>
          <button className="btn" type="submit">出库</button>
        </form>
      </section> : null}
    </div>
  );
}

function Wages({ admin, setError, setNotice }: { admin: boolean; setError: (v: string) => void; setNotice: (v: string) => void }) {
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  return (
    <section className="card">
      <h2>计件工资 / 报工导出</h2>
      <p className="hint">整车调试：主要调试 20 元，辅助调试 4 元，独立调试 20 元。其他工序单价由超级管理员维护。当前没有报工时，预览为空。</p>
      <form className="form" onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        try { await api("wages/rate", { step_name: form.get("step_name"), amount: form.get("amount") }); setNotice("单价已保存"); }
        catch (err) { setError(err instanceof Error ? err.message : "保存失败"); }
      }}>
        <label>工序<input name="step_name" /></label>
        <label>单价<input name="amount" type="number" /></label>
        {admin ? <button className="btn" type="submit">保存工序单价</button> : null}
      </form>
      <form className="form" onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const from = String(form.get("from") || "2020-01-01");
        const to = String(form.get("to") || "2099-01-01");
        try { const data = await api<{ rows: Record<string, string>[] }>(`wages?from=${from}&to=${to}`); setRows(data.rows); }
        catch (err) { setError(err instanceof Error ? err.message : "预览失败"); }
      }}>
        <label>开始日期<input name="from" type="date" /></label>
        <label>结束日期<input name="to" type="date" /></label>
        <button className="btn primary" type="submit">预览计件明细</button>
      </form>
      {admin ? <button className="btn" type="button" onClick={() => {
        const csv = ["时间,员工,车号,工序,金额", ...rows.map((r) => `${r.time},${r.name},${r.vehicle_no},${r.step_name},${r.amount}`)].join("\n");
        const blob = new Blob(["\ufeff" + csv], { type: "text/csv" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = "计件明细.csv"; a.click();
      }}>导出 CSV</button> : null}
      {rows.length === 0 ? <p>暂无计件记录</p> : rows.map((r, i) => <p key={i}>{r.name} · {r.vehicle_no} · {r.step_name} · {r.amount}</p>)}
    </section>
  );
}

function Idle({ setError, setNotice }: { setError: (v: string) => void; setNotice: (v: string) => void }) {
  const { data, reload } = useLoad<{ requests: Record<string, string>[]; tickets: Record<string, string>[]; people: Record<string, string>[] }>("idle");
  if (!data) return <p>正在读取停工计时…</p>;
  return (
    <div>
      <section className="card"><h2>停工计时</h2><p className="hint">缺件等料、售后维修、其他计时。每人每天最多 4 小时，一张单最多 5 人。</p>
        <h3>待开码申请</h3>{data.requests.length === 0 ? <p>当前没有待开码申请</p> : data.requests.map((r) => <p key={r.id}>{r.name} · {r.content}</p>)}
        <form className="form" onSubmit={async (event) => {
          event.preventDefault();
          const formEl = event.currentTarget;
          const form = new FormData(formEl);
          const ids = form.getAll("user_ids");
          try { const result = await api<{ ticketNo: string }>("idle/ticket", { kind: form.get("kind"), content: form.get("content"), minutes: form.get("minutes"), user_ids: ids }); setNotice(`已生成 ${result.ticketNo}`); reload(); }
          catch (err) { setError(err instanceof Error ? err.message : "开码失败"); }
        }}>
          <label>类型<select name="kind"><option value="shortage">缺件等料</option><option value="repair">售后维修</option><option value="other">其他计时</option></select></label>
          <label>工作内容<textarea name="content" required /></label>
          <label>时长<select name="minutes"><option>30</option><option>60</option><option>90</option><option>120</option></select></label>
          <div>{data.people.map((p) => <label key={p.id}><input type="checkbox" name="user_ids" value={p.id} /> {p.name}</label>)}</div>
          <button className="btn primary" type="submit">生成计时二维码</button>
        </form>
      </section>
      <section className="card"><h3>当天停工单</h3>{data.tickets.length === 0 ? <p>暂无停工单</p> : data.tickets.map((t) => <p key={t.id}>{t.ticket_no} · {t.content} · {t.status} <button className="btn" type="button" onClick={async () => { await api("idle/cancel", { id: t.id }); reload(); }}>取消误报</button></p>)}
        <form className="form" onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          try { await api("idle/overcap", { user_id: form.get("user_id"), minutes: form.get("minutes"), reason: form.get("reason") }); setNotice("已批准加时"); }
          catch (err) { setError(err instanceof Error ? err.message : "批准失败"); }
        }}>
          <label>员工<select name="user_id">{data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>加分钟<input name="minutes" type="number" defaultValue={60} /></label>
          <label>原因<input name="reason" /></label>
          <button className="btn" type="submit">负责人批准加时</button>
        </form>
      </section>
    </div>
  );
}

function Employees({ setError, setNotice }: { setError: (v: string) => void; setNotice: (v: string) => void }) {
  const { data, error, reload } = useLoad<{ employees: Record<string, string>[] }>("employees");
  if (error) return <div className="error">{error}</div>;
  return (
    <div>
      <form className="card form" onSubmit={async (event) => {
        event.preventDefault();
        const formEl = event.currentTarget;
        try { await api("employees", Object.fromEntries(new FormData(formEl).entries())); setNotice("账号已开通"); formEl.reset(); reload(); }
        catch (err) { setError(err instanceof Error ? err.message : "开通失败"); }
      }}>
        <h2>人员管理</h2>
        <label>姓名<input name="name" required /></label>
        <label>登录账号<input name="account" required /></label>
        <label>手机号<input name="phone" /></label>
        <label>初始密码<input name="password" required /></label>
        <label>角色<select name="role">{ROLES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>部门<input name="department" /></label>
        <button className="btn primary" type="submit">开通账号</button>
      </form>
      <section className="card"><h3>已开通人员</h3>{data?.employees.map((e) => <p key={e.id}>{e.name} · {e.account} · {roleName(e.role)} · {e.status}
        {e.status === "启用" ? <button className="btn" type="button" onClick={async () => { await api("employees/update", { id: e.id, action: "disable" }); reload(); }}>停用</button> : <button className="btn" type="button" onClick={async () => { await api("employees/update", { id: e.id, action: "enable" }); reload(); }}>启用</button>}
        <button className="btn" type="button" onClick={async () => {
          const password = window.prompt("输入新密码");
          if (!password) return;
          try { await api("employees/update", { id: e.id, action: "reset", password }); setNotice("密码已重置"); }
          catch (err) { setError(err instanceof Error ? err.message : "重置失败"); }
        }}>重置密码</button>
      </p>)}</section>
    </div>
  );
}

function Inventory({ setError, setNotice }: { setError: (v: string) => void; setNotice: (v: string) => void }) {
  const { data, reload } = useLoad<{ materials: Record<string, string>[]; batches: Record<string, string>[]; finished: Record<string, string>[] }>("inventory");
  if (!data) return <p>正在读取库存…</p>;
  return (
    <div>
      <section className="card"><h2>成品库</h2>
        <form className="row" onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          try { await api("finished/outbound", { vehicle_no: form.get("vehicle_no") }); setNotice("整车已出库"); reload(); }
          catch (err) { setError(err instanceof Error ? err.message : "出库失败"); }
        }}>
          <input name="vehicle_no" placeholder="车辆编号" />
          <button className="btn primary" type="submit">整车出库</button>
        </form>
        {data.finished.length === 0 ? <p>成品库为空</p> : data.finished.map((f) => <p key={f.vehicle_no}>{f.vehicle_no} · {f.vehicle_model} · {f.status}</p>)}
      </section>
      <section className="card"><h2>零部件库存</h2>{data.materials.length === 0 ? <p>暂无库存</p> : data.materials.map((m) => <p key={m.material_name}>{m.material_name} · {m.qty}{m.unit} · {m.batches} 批</p>)}</section>
      <section className="card"><h3>批次明细</h3>{data.batches.length === 0 ? <p>暂无批次</p> : data.batches.map((b) => <p key={b.batch_code}>{b.batch_code} · {b.material_name} · {b.supplier_code} · {b.remain_qty}/{b.qty} · {b.status}</p>)}</section>
    </div>
  );
}

function Trace({ setError }: { setError: (v: string) => void }) {
  const [result, setResult] = useState("");
  return (
    <section className="card">
      <h2>永久追溯查询</h2>
      <form className="row" onSubmit={async (event) => {
        event.preventDefault();
        const code = String(new FormData(event.currentTarget).get("code") ?? "");
        try {
          const data = await api<{ batch: Record<string, string>; ops: Record<string, string>[] }>(`trace?code=${encodeURIComponent(code)}`);
          setResult(`${data.batch.batch_code} ${data.batch.material_name} ${data.batch.supplier_code}\n${data.ops.map((op) => `${op.time} ${op.op_type} ${op.operator}`).join("\n") || "还没有后续操作"}`);
        } catch (err) { setError(err instanceof Error ? err.message : "查询失败"); }
      }}>
        <input name="code" placeholder="批次编码 B... 或单件编码 P..." />
        <button className="btn primary" type="submit">查询追溯链</button>
      </form>
      <pre>{result}</pre>
    </section>
  );
}
