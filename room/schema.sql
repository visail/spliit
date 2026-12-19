create table if not exists account(login text primary key, pwd text not null);
create table if not exists ticket(token text primary key, login text references account, expires timestamptz);
create table if not exists member(pid text primary key references "Participant", g text references "Group", login text references account, owner boolean default false, active boolean default true, unique(g,login));
create table if not exists invitation(token text primary key,g text references "Group", expires timestamptz);
create table if not exists posting(id text primary key references "Expense", actor text references member, period text not null, reversal text unique references posting, digest text);
create table if not exists statement_aa(g text references "Group", period text, snapshot jsonb not null, issued timestamptz default now(), primary key(g,period));
create table if not exists transfer(id uuid primary key,g text,period text, debtor text references member, creditor text references member, cents bigint check(cents>0), sent timestamptz,received timestamptz, foreign key(g,period) references statement_aa);
create table if not exists scans(pid text references member, digest text, scanned timestamptz default now());
alter table account add column if not exists temporary boolean not null default false;
alter table account add column if not exists disabled boolean not null default false;
alter table account add column if not exists valid_until timestamptz;
alter table ticket add column if not exists management boolean not null default false;
create table if not exists access_audit(id bigserial primary key,actor text not null, action text not null, subject text, g text, changed timestamptz not null default now());
-- Optional metadata only. Existing postings and statement snapshots remain untouched.
alter table posting add column if not exists kind text;
alter table posting add column if not exists memo text;

alter table "Group" add column if not exists archived_at timestamptz;
alter table ticket add column if not exists admin_scope text;
alter table statement_aa add column if not exists mode text not null default 'legacy';
create table if not exists settlement_item(
 id text primary key references posting, g text not null, period text not null,
 foreign key(g,period) references statement_aa);
create index if not exists assigned_batch on settlement_item(g,period);
create table if not exists settlement_ack(
 g text, period text, pid text references member, confirmed timestamptz default now(),
 primary key(g,period,pid), foreign key(g,period) references statement_aa);
-- Original monthly snapshots already control their transfers, including partial ones.
insert into settlement_item(id,g,period)
select p.id,s.g,s.period from statement_aa s join "Expense" e on e."groupId"=s.g
 join posting p on p.id=e.id and p.period=s.period
 where s.mode='legacy' on conflict(id) do nothing;

-- Monthly reminders are separate from Expense, posting and settlement tables.
create table if not exists monthly_template (
 id uuid primary key, g text not null references "Group", creator text not null references member,
 config jsonb not null, enabled boolean not null, revision integer not null default 1,
 next_month date not null, unique(g,id)
);
create table if not exists monthly_draft (
 id uuid primary key default gen_random_uuid(), g text not null, template uuid not null,
 cycle date not null, due date not null, config jsonb not null,
 expense text unique references posting, confirmed_by text references member, confirmed_at timestamptz,
 foreign key(g,template) references monthly_template(g,id), unique(template,cycle)
);
create index if not exists pending_monthly on monthly_draft(g,due) where expense is null;

-- Private split presets never participate in postings or settlement snapshots.
create table if not exists split_preset (
 g text not null references "Group", author text not null references member,
 id uuid not null, name text not null, weights jsonb not null,
 revision integer not null default 1,
 primary key(g,author,id), unique(g,author,name)
);

create table if not exists settlement_notice (
 id uuid primary key default gen_random_uuid(),
 g text not null, period text not null, pid text not null references member,
 created timestamptz not null default now(), read_at timestamptz,
 unique(g,period,pid), foreign key(g,period) references statement_aa
);
create index if not exists notice_recipient on settlement_notice(pid,created desc);
