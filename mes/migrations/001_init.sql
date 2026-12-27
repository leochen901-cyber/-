create table models (
  id serial primary key,
  code text not null unique,
  name text not null,
  seats integer not null
);

create table materials (
  id serial primary key,
  code text not null unique,
  name text not null,
  unit text not null,
  qty numeric not null default 0,
  safety_qty numeric not null default 0,
  kind text not null
);

create table bom_lines (
  id serial primary key,
  model_id integer not null references models(id),
  material_id integer not null references materials(id),
  qty numeric not null,
  unique (model_id, material_id)
);

create table work_orders (
  id serial primary key,
  wo_no text not null unique,
  customer_po text not null,
  model_id integer not null references models(id),
  options_text text not null default '',
  qty integer not null,
  due_date date,
  status text not null,
  created_at timestamptz not null default now()
);

create table vehicles (
  id serial primary key,
  work_order_id integer not null references work_orders(id),
  vin text not null unique,
  battery_sn text not null default '',
  motor_sn text not null default '',
  controller_sn text not null default '',
  status text not null,
  current_step text not null
);

create table reports (
  id serial primary key,
  vehicle_id integer not null references vehicles(id),
  step text not null,
  operator text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create table inspections (
  id serial primary key,
  vehicle_id integer not null references vehicles(id),
  result text not null,
  inspector text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create table stock_moves (
  id serial primary key,
  material_id integer not null references materials(id),
  work_order_id integer references work_orders(id),
  direction text not null,
  qty numeric not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create index vehicles_work_order_id_idx on vehicles (work_order_id);
create index reports_vehicle_id_idx on reports (vehicle_id);
