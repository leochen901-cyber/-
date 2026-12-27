insert into users (account, name, password_hash, role, department, phone, status)
values (
  '余超',
  '余超',
  '7c2bf8e8fd0f9806de882ed27e523fe1:7be8b22d8227e4cc02de1c33234ba452e919385e812bc7b530a1bcef3e4712eb',
  'admin',
  '管理',
  '',
  '启用'
);

insert into wage_rates (step_name, amount) values
  ('整车调试-主要', 20),
  ('整车调试-辅助', 4),
  ('整车调试-独立', 20);
