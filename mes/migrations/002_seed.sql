insert into models (code, name, seats) values
  ('GC-2', '两座高尔夫球车', 2),
  ('GC-4', '四座高尔夫球车', 4),
  ('GC-6', '六座高尔夫球车', 6);

insert into materials (code, name, unit, qty, safety_qty, kind) values
  ('M-FRAME', '车架', '件', 8, 2, '自购'),
  ('M-BODY', '车身覆盖件', '套', 8, 2, '自购'),
  ('M-MOTOR', '电机', '台', 6, 2, '自购'),
  ('M-CTRL', '控制器', '台', 6, 2, '自购'),
  ('M-BATT', '锂电池组', '组', 4, 2, '客供'),
  ('M-TIRE', '轮胎', '条', 40, 8, '自购'),
  ('M-SEAT', '座椅', '套', 10, 2, '自购'),
  ('M-CHARGER', '充电机', '台', 5, 2, '客供');

insert into bom_lines (model_id, material_id, qty)
select m.id, mat.id, v.qty
from (values
  ('GC-2', 'M-FRAME', 1),
  ('GC-2', 'M-BODY', 1),
  ('GC-2', 'M-MOTOR', 1),
  ('GC-2', 'M-CTRL', 1),
  ('GC-2', 'M-BATT', 1),
  ('GC-2', 'M-TIRE', 4),
  ('GC-2', 'M-SEAT', 1),
  ('GC-2', 'M-CHARGER', 1),
  ('GC-4', 'M-FRAME', 1),
  ('GC-4', 'M-BODY', 1),
  ('GC-4', 'M-MOTOR', 1),
  ('GC-4', 'M-CTRL', 1),
  ('GC-4', 'M-BATT', 1),
  ('GC-4', 'M-TIRE', 4),
  ('GC-4', 'M-SEAT', 2),
  ('GC-4', 'M-CHARGER', 1),
  ('GC-6', 'M-FRAME', 1),
  ('GC-6', 'M-BODY', 1),
  ('GC-6', 'M-MOTOR', 1),
  ('GC-6', 'M-CTRL', 1),
  ('GC-6', 'M-BATT', 1),
  ('GC-6', 'M-TIRE', 4),
  ('GC-6', 'M-SEAT', 3),
  ('GC-6', 'M-CHARGER', 1)
) as v(model_code, material_code, qty)
join models m on m.code = v.model_code
join materials mat on mat.code = v.material_code;

insert into work_orders (wo_no, customer_po, model_id, options_text, qty, due_date, status)
select 'WO-DEMO-001', 'QK-PO-1001', id, '白色车身，锂电池', 2, current_date + 7, '生产中'
from models where code = 'GC-4';

insert into vehicles (work_order_id, vin, battery_sn, motor_sn, controller_sn, status, current_step)
select wo.id, v.vin, v.battery_sn, v.motor_sn, v.controller_sn, v.status, v.current_step
from work_orders wo
join (values
  ('GC20261227001', 'BAT-1001', 'MOT-1001', 'CTL-1001', '在制', '总装'),
  ('GC20261227002', '', '', '', '在制', '车架')
) as v(vin, battery_sn, motor_sn, controller_sn, status, current_step) on true
where wo.wo_no = 'WO-DEMO-001';

update materials set qty = qty - 2 where code in ('M-FRAME', 'M-BODY', 'M-MOTOR', 'M-CTRL', 'M-BATT', 'M-CHARGER');
update materials set qty = qty - 8 where code = 'M-TIRE';
update materials set qty = qty - 4 where code = 'M-SEAT';

insert into stock_moves (material_id, work_order_id, direction, qty, note)
select mat.id, wo.id, '领料', case when mat.code = 'M-TIRE' then 8 when mat.code = 'M-SEAT' then 4 else 2 end, '示例工单开工领料'
from materials mat
join work_orders wo on wo.wo_no = 'WO-DEMO-001'
where mat.code in ('M-FRAME', 'M-BODY', 'M-MOTOR', 'M-CTRL', 'M-BATT', 'M-TIRE', 'M-SEAT', 'M-CHARGER');

insert into reports (vehicle_id, step, operator, note)
select v.id, s.step, '示例班组', '示例报工'
from vehicles v
join (values ('车架'), ('涂装'), ('底盘')) as s(step) on true
where v.vin = 'GC20261227001';
