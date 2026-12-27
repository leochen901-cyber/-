create table users (
  id serial primary key,
  account text not null unique,
  name text not null,
  password_hash text not null,
  role text not null,
  department text not null default '',
  phone text not null default '',
  feishu text not null default '',
  wechat text not null default '',
  status text not null default '启用',
  created_at timestamptz not null default now()
);

create table sessions (
  token text primary key,
  user_id integer references users(id),
  supplier_id integer,
  kind text not null,
  created_at timestamptz not null default now()
);

create table suppliers (
  id serial primary key,
  code text not null unique,
  name text not null,
  contact text not null default '',
  phone text not null default '',
  password_hash text not null default '',
  created_at timestamptz not null default now()
);

create table bom_items (
  id serial primary key,
  template_name text not null,
  vehicle_model text not null default '',
  material_code text not null,
  material_name text not null,
  spec text not null default '',
  qty numeric not null default 1,
  unit text not null default '个',
  supplier_code text not null default '',
  trace_mode text not null default 'box',
  critical boolean not null default false
);

create table wage_rates (
  id serial primary key,
  step_name text not null unique,
  amount numeric not null default 0
);

create table purchase_orders (
  id serial primary key,
  po_no text not null unique,
  supplier_code text not null,
  material_name text not null,
  spec text not null default '',
  qty numeric not null,
  unit text not null default '个',
  trace_mode text not null default 'box',
  delivery_date date,
  order_ref text not null default '',
  remark text not null default '',
  status text not null,
  source text not null default 'spot',
  created_at timestamptz not null default now()
);

create table batches (
  id serial primary key,
  batch_code text not null unique,
  supplier_code text not null,
  material_name text not null,
  spec text not null default '',
  factory_batch text not null,
  production_date date,
  qty numeric not null,
  remain_qty numeric not null,
  unit text not null default '个',
  trace_mode text not null,
  warehouse text not null default '',
  zone text not null default '',
  status text not null,
  purchase_order_id integer references purchase_orders(id),
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create table pieces (
  id serial primary key,
  piece_code text not null unique,
  batch_id integer not null references batches(id),
  status text not null default '在库'
);

create table production_orders (
  id serial primary key,
  order_no text not null,
  customer_order_no text not null default '',
  customer text not null default '',
  vehicle_no text not null,
  vehicle_model text not null,
  color text not null default '',
  seats text not null default '',
  config_json text not null default '{}',
  steps_text text not null,
  planned_qty integer not null default 1,
  priority text not null default 'C',
  due_date date,
  assemble_required text not null default '有',
  status text not null,
  review_status text not null default '',
  finance_status text not null default '',
  plan_start date,
  created_at timestamptz not null default now()
);

create table vehicle_steps (
  id serial primary key,
  order_id integer not null references production_orders(id),
  step_no integer not null,
  step_name text not null,
  status text not null default '未开始',
  unique (order_id, step_no)
);

create table work_reports (
  id serial primary key,
  order_id integer not null references production_orders(id),
  step_name text not null,
  employee_id integer not null references users(id),
  good_qty integer not null default 1,
  defect_qty integer not null default 0,
  remark text not null default '',
  debug_role text not null default '',
  cancelled boolean not null default false,
  created_at timestamptz not null default now()
);

create table stock_ops (
  id serial primary key,
  batch_id integer references batches(id),
  piece_id integer references pieces(id),
  order_id integer references production_orders(id),
  op_type text not null,
  qty numeric not null default 0,
  operator text not null,
  warehouse text not null default '',
  zone text not null default '',
  destination text not null default '',
  remark text not null default '',
  created_at timestamptz not null default now()
);

create table inspections (
  id serial primary key,
  order_id integer not null references production_orders(id),
  kind text not null,
  result text not null,
  inspector_id integer not null references users(id),
  issue_step text not null default '',
  issue_type text not null default '',
  issue_desc text not null default '',
  responsible text not null default '',
  created_at timestamptz not null default now()
);

create table finished_goods (
  id serial primary key,
  order_id integer not null unique references production_orders(id),
  status text not null,
  inbound_at timestamptz,
  outbound_at timestamptz,
  operator text not null default ''
);

create table idle_requests (
  id serial primary key,
  order_id integer references production_orders(id),
  requester_id integer not null references users(id),
  kind text not null,
  missing_part text not null default '',
  content text not null,
  status text not null default '待开码',
  created_at timestamptz not null default now()
);

create table idle_tickets (
  id serial primary key,
  ticket_no text not null unique,
  order_id integer references production_orders(id),
  kind text not null,
  content text not null,
  planned_minutes integer not null,
  status text not null,
  created_by integer not null references users(id),
  created_at timestamptz not null default now()
);

create table idle_members (
  id serial primary key,
  ticket_id integer not null references idle_tickets(id),
  user_id integer not null references users(id),
  started_at timestamptz,
  ended_at timestamptz,
  minutes integer not null default 0
);

create table idle_overcap (
  id serial primary key,
  user_id integer not null references users(id),
  extra_minutes integer not null,
  reason text not null,
  approved_by integer not null references users(id),
  day date not null,
  created_at timestamptz not null default now()
);

create table audit_log (
  id serial primary key,
  actor text not null,
  action text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);

create index sessions_user_id_idx on sessions (user_id);
create index production_orders_status_idx on production_orders (status);
create index work_reports_order_id_idx on work_reports (order_id);
create index batches_status_idx on batches (status);
