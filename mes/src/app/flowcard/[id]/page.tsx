import { currentUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { redirect } from "next/navigation";
import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";

export default async function FlowcardPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/mes");
  const { id } = await params;
  const orders = await sql<{
    order_no: string;
    vehicle_no: string;
    vehicle_model: string;
    color: string;
    customer_order_no: string;
    steps_text: string;
    assemble_required: string;
  }>("select order_no, vehicle_no, vehicle_model, color, customer_order_no, steps_text, assemble_required from production_orders where id = $1", [Number(id)]);
  const order = orders[0];
  if (!order) return <main className="wrap"><p>没有这张流转卡</p></main>;
  const steps = order.steps_text.split(",").map((item) => item.trim()).filter(Boolean);
  return (
    <main className="wrap">
      <h1>生产流转卡</h1>
      <p>订单 {order.order_no} · 车号 {order.vehicle_no}</p>
      <section className="card">
        <h2>正面 · 配置</h2>
        <p>客户订单号：{order.customer_order_no || "未填"}</p>
        <p>车型：{order.vehicle_model}</p>
        <p>颜色：{order.color || "未填"}</p>
        <p>整车组装：{order.assemble_required}</p>
        <p>车辆码：{order.vehicle_no}</p>
        <img alt={order.vehicle_no} src={`/api/qrcode?text=${encodeURIComponent(order.vehicle_no)}`} width={140} height={140} />
      </section>
      <section className="card">
        <h2>反面 · 工序签字</h2>
        <table>
          <thead><tr><th>序号</th><th>工序</th><th>操作员</th><th>质检</th></tr></thead>
          <tbody>{steps.map((step, index) => <tr key={step}><td>{index + 1}</td><td>{step}</td><td></td><td></td></tr>)}</tbody>
        </table>
      </section>
      <PrintButton />
    </main>
  );
}
