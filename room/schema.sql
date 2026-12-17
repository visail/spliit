create table if not exists account(login text primary key, pwd text not null);
create table if not exists ticket(token text primary key, login text references account, expires timestamptz);
create table if not exists member(pid text primary key references "Participant", g text references "Group", login text references account, owner boolean default false, active boolean default true, unique(g,login));
create table if not exists invitation(token text primary key,g text references "Group", expires timestamptz);
create table if not exists posting(id text primary key references "Expense", actor text references member, period text not null, reversal text unique references posting, digest text);
create table if not exists statement_aa(g text references "Group", period text, snapshot jsonb not null, issued timestamptz default now(), primary key(g,period));
create table if not exists transfer(id uuid primary key,g text,period text, debtor text references member, creditor text references member, cents bigint check(cents>0), sent timestamptz,received timestamptz, foreign key(g,period) references statement_aa);
create table if not exists scans(pid text references member, digest text, scanned timestamptz default now());
