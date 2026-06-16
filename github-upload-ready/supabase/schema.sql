create extension if not exists pgcrypto;

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  line_user_id text not null unique,
  display_name text not null,
  picture_url text,
  role text not null default 'employee' check (role in ('employee', 'admin')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tools (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('holder', 'insert', 'drill')),
  code text not null unique,
  name text,
  brand text,
  spec text,
  material text,
  work_material text,
  image_url text,
  price numeric(12, 2) not null default 0 check (price >= 0),
  stock numeric(12, 2) not null default 0 check (stock >= 0),
  safety_stock numeric(12, 2) not null default 0 check (safety_stock >= 0),
  location text,
  status text not null default '可使用',
  regrinds integer not null default 0 check (regrinds >= 0),
  max_regrinds integer not null default 0 check (max_regrinds >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.issues (
  id uuid primary key default gen_random_uuid(),
  action text not null check (action in ('out', 'return', 'scrap')),
  quantity numeric(12, 2) not null check (quantity > 0),
  work_order text not null,
  product text,
  machine text,
  note text,
  tool_id uuid not null references public.tools(id) on delete restrict,
  user_id uuid not null references public.users(id) on delete restrict,
  operator_line_user_id text not null,
  operator_display_name text not null,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('low_stock', 'daily_report')),
  tool_id uuid references public.tools(id) on delete cascade,
  recipient_line_user_id text not null,
  message text not null,
  notification_date date not null default current_date,
  sent_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  error_message text,
  created_at timestamptz not null default now()
);

create unique index if not exists notifications_low_stock_once_per_day
  on public.notifications (tool_id, recipient_line_user_id, notification_date)
  where type = 'low_stock';

create unique index if not exists notifications_daily_report_once_per_day
  on public.notifications (recipient_line_user_id, notification_date)
  where type = 'daily_report';

create index if not exists tools_type_code_idx on public.tools (type, code);
create index if not exists issues_occurred_at_idx on public.issues (occurred_at desc);
create index if not exists issues_tool_id_idx on public.issues (tool_id);
create index if not exists notifications_date_idx on public.notifications (notification_date desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists users_set_updated_at on public.users;
create trigger users_set_updated_at
before update on public.users
for each row execute function public.set_updated_at();

drop trigger if exists tools_set_updated_at on public.tools;
create trigger tools_set_updated_at
before update on public.tools
for each row execute function public.set_updated_at();

create or replace function public.record_inventory_action(
  p_action text,
  p_quantity numeric,
  p_work_order text,
  p_product text,
  p_machine text,
  p_note text,
  p_tool_id uuid,
  p_user_id uuid,
  p_operator_line_user_id text,
  p_operator_display_name text
)
returns table (
  issue_id uuid,
  new_stock numeric,
  is_low_stock boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tool public.tools%rowtype;
  v_issue_id uuid;
  v_new_stock numeric;
begin
  if p_action not in ('out', 'return', 'scrap') then
    raise exception '不支援的庫存動作';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception '數量必須大於 0';
  end if;

  select * into v_tool
  from public.tools
  where id = p_tool_id
  for update;

  if not found then
    raise exception '找不到刀具';
  end if;

  if p_action in ('out', 'scrap') and v_tool.stock < p_quantity then
    raise exception '庫存不足，目前庫存 %', v_tool.stock;
  end if;

  v_new_stock := case
    when p_action = 'return' then v_tool.stock + p_quantity
    else v_tool.stock - p_quantity
  end;

  update public.tools
  set stock = v_new_stock
  where id = p_tool_id;

  insert into public.issues (
    action, quantity, work_order, product, machine, note, tool_id, user_id,
    operator_line_user_id, operator_display_name
  )
  values (
    p_action, p_quantity, p_work_order, nullif(p_product, ''),
    nullif(p_machine, ''), nullif(p_note, ''), p_tool_id, p_user_id,
    p_operator_line_user_id, p_operator_display_name
  )
  returning id into v_issue_id;

  return query
  select
    v_issue_id,
    v_new_stock,
    v_tool.type in ('insert', 'drill') and v_new_stock <= v_tool.safety_stock;
end;
$$;

revoke all on function public.record_inventory_action(
  text, numeric, text, text, text, text, uuid, uuid, text, text
) from public, anon, authenticated;
grant execute on function public.record_inventory_action(
  text, numeric, text, text, text, text, uuid, uuid, text, text
) to service_role;

alter table public.users enable row level security;
alter table public.tools enable row level security;
alter table public.issues enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "public tools are readable" on public.tools;
create policy "public tools are readable"
on public.tools for select
to anon, authenticated
using (true);

drop policy if exists "public issues are readable" on public.issues;
create policy "public issues are readable"
on public.issues for select
to anon, authenticated
using (true);

-- users 與 notifications 含個資或內部通知內容，不開放 anon 直接讀寫。
-- 所有新增、修改、刪除均由 Vercel API 使用 Service Role 執行。
