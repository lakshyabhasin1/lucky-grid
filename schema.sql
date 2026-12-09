-- LUCKY GRID DATABASE
-- Run this whole file once in Supabase Dashboard -> SQL Editor -> New query.
-- IMPORTANT: This game uses virtual coins only, not deposits, withdrawals or cash prizes.

create extension if not exists pgcrypto;

-- Player profile. Supabase Auth owns passwords; we never store raw passwords.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (char_length(username) between 3 and 24),
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance bigint not null default 1000 check (balance >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.game_history (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  selected_box smallint not null check (selected_box between 1 and 9),
  winning_box smallint not null check (winning_box between 1 and 9),
  stake bigint not null check (stake > 0),
  won boolean not null,
  net_change bigint not null,
  created_at timestamptz not null default now()
);

create table if not exists public.coin_transactions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('signup_bonus','daily_reward','bet_loss','bet_win','admin_refill')),
  amount bigint not null check (amount <> 0),
  note text,
  actor_id uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.daily_claims (
  user_id uuid not null references auth.users(id) on delete cascade,
  claim_date date not null,
  amount bigint not null default 100,
  created_at timestamptz not null default now(),
  primary key (user_id, claim_date)
);

-- Create profile, wallet and audit entry automatically after email signup.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  chosen_username text;
begin
  chosen_username := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'username'), ''),
    'player_' || substr(new.id::text, 1, 8)
  );

  insert into public.profiles(id, username) values (new.id, chosen_username);
  insert into public.wallets(user_id, balance) values (new.id, 1000);
  insert into public.coin_transactions(user_id, kind, amount, note)
  values (new.id, 'signup_bonus', 1000, 'Welcome bonus');
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_lucky_grid on auth.users;
create trigger on_auth_user_created_lucky_grid
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- RLS means a browser session can only read its own private records.
alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.game_history enable row level security;
alter table public.coin_transactions enable row level security;
alter table public.daily_claims enable row level security;

-- Helper: true only for the authenticated owner account.
create or replace function public.is_current_user_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_admin = true
  );
$$;

create policy "Read own profile or admin reads all"
on public.profiles for select to authenticated
using (id = auth.uid() or public.is_current_user_admin());

create policy "Read own wallet or admin reads all"
on public.wallets for select to authenticated
using (user_id = auth.uid() or public.is_current_user_admin());

create policy "Read own games or admin reads all"
on public.game_history for select to authenticated
using (user_id = auth.uid() or public.is_current_user_admin());

create policy "Read own transactions or admin reads all"
on public.coin_transactions for select to authenticated
using (user_id = auth.uid() or public.is_current_user_admin());

create policy "Read own daily claims or admin reads all"
on public.daily_claims for select to authenticated
using (user_id = auth.uid() or public.is_current_user_admin());

-- No client insert/update/delete policies are created for wallets, game history,
-- coin transactions or claims. The client must use the secure SQL functions below.

-- Signup profile view and wallet are separate; this view is admin-only via RLS.
create or replace view public.admin_user_overview
with (security_invoker = true)
as
select p.id as user_id, p.username, p.created_at, w.balance
from public.profiles p
join public.wallets w on w.user_id = p.id;

grant select on public.profiles, public.wallets, public.game_history,
  public.coin_transactions, public.daily_claims to authenticated;
grant select on public.admin_user_overview to authenticated;

-- Game logic runs in PostgreSQL, not in the player's browser.
-- Winning payout is 5x stake total (stake returned + 4x net gain).
create or replace function public.play_lucky_grid(p_selected_box integer, p_stake bigint)
returns table (
  winning_box integer,
  won boolean,
  net_change bigint,
  new_balance bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  current_balance bigint;
  chosen_winner integer;
  change_amount bigint;
begin
  if current_user_id is null then
    raise exception 'You must be logged in.';
  end if;
  if p_selected_box < 1 or p_selected_box > 9 then
    raise exception 'Choose a box from 1 to 9.';
  end if;
  if p_stake is null or p_stake < 1 then
    raise exception 'Bet must be at least 1 coin.';
  end if;

  select balance into current_balance
  from public.wallets where user_id = current_user_id for update;

  if not found then raise exception 'Wallet not found.'; end if;
  if current_balance < p_stake then raise exception 'Insufficient coin balance.'; end if;

  -- Random winning box is generated inside the database, never supplied by browser.
  chosen_winner := floor(random() * 9)::integer + 1;

  if chosen_winner = p_selected_box then
    change_amount := p_stake * 4; -- net profit; stake is returned too
    update public.wallets set balance = balance + (p_stake * 4), updated_at = now()
    where user_id = current_user_id;
    insert into public.coin_transactions(user_id, kind, amount, note)
    values (current_user_id, 'bet_win', p_stake * 4, 'Winning round; net profit');
  else
    change_amount := -p_stake;
    update public.wallets set balance = balance - p_stake, updated_at = now()
    where user_id = current_user_id;
    insert into public.coin_transactions(user_id, kind, amount, note)
    values (current_user_id, 'bet_loss', -p_stake, 'Losing round');
  end if;

  insert into public.game_history(user_id, selected_box, winning_box, stake, won, net_change)
  values (current_user_id, p_selected_box, chosen_winner, p_stake,
          chosen_winner = p_selected_box, change_amount);

  return query
  select chosen_winner, chosen_winner = p_selected_box, change_amount, w.balance
  from public.wallets w where w.user_id = current_user_id;
end;
$$;

-- One claim per UTC calendar day. Insert uniqueness prevents double-claim races.
create or replace function public.claim_daily_reward()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  reward bigint := 100;
begin
  if current_user_id is null then raise exception 'You must be logged in.'; end if;

  insert into public.daily_claims(user_id, claim_date, amount)
  values (current_user_id, (now() at time zone 'utc')::date, reward)
  on conflict (user_id, claim_date) do nothing;

  -- If today's claim already exists, FOUND is false and no coins are added.
  if not found then return 0; end if;

  update public.wallets
  set balance = balance + reward, updated_at = now()
  where user_id = current_user_id;

  if not found then raise exception 'Wallet not found.'; end if;

  insert into public.coin_transactions(user_id, kind, amount, note)
  values (current_user_id, 'daily_reward', reward, 'Daily login reward');

  return reward;
end;
$$;

-- Only the authenticated admin can refill any player's balance.
create or replace function public.admin_refill_coins(
  p_user_id uuid,
  p_amount bigint,
  p_note text default 'Manual admin refill'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  updated_balance bigint;
begin
  if actor is null or not public.is_current_user_admin() then
    raise exception 'Admin permission required.';
  end if;
  if p_amount is null or p_amount < 1 then
    raise exception 'Refill amount must be positive.';
  end if;
  if p_amount > 1000000000 then
    raise exception 'Refill amount exceeds the safety limit.';
  end if;

  update public.wallets
  set balance = balance + p_amount, updated_at = now()
  where user_id = p_user_id
  returning balance into updated_balance;

  if not found then raise exception 'Player wallet not found.'; end if;

  insert into public.coin_transactions(user_id, kind, amount, note, actor_id)
  values (p_user_id, 'admin_refill', p_amount, left(coalesce(p_note, 'Admin refill'), 200), actor);

  return updated_balance;
end;
$$;

-- Restrict function execution to logged-in users; functions check identity/role internally.
revoke all on function public.play_lucky_grid(integer, bigint) from public;
revoke all on function public.claim_daily_reward() from public;
revoke all on function public.admin_refill_coins(uuid, bigint, text) from public;
grant execute on function public.play_lucky_grid(integer, bigint) to authenticated;
grant execute on function public.claim_daily_reward() to authenticated;
grant execute on function public.admin_refill_coins(uuid, bigint, text) to authenticated;

-- IMPORTANT: after creating your account, promote YOUR profile to admin manually:
-- Find your auth.users id in Supabase -> Authentication -> Users, then run:
-- update public.profiles set is_admin = true where id = 'YOUR-USER-UUID';
-- Do not expose this admin SQL in a public-facing page or give admin role to players.
