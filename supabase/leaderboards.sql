-- Tag Quest leaderboards: weekly, all-time and friends boards.
-- Run once in Supabase → SQL Editor. Safe to run again (it only adds or replaces its own tables and functions,
-- and never touches the players table).
--
-- lb_players: the name, character and colour shown on the boards (never the email), the friend key (so friends
--             can find each other's rows) and whether the player wants to be shown.
-- lb_rounds:  one row per counted round per player: when it ended and the points. Nothing about where.
-- leaderboard(): the only way to read other players' rows. It returns names and points, never ids or friend keys.

create table if not exists public.lb_players (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 24),
  avatar text not null check (avatar ~ '^[a-z0-9-]{1,24}$'),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  fpub text check (fpub is null or fpub ~ '^[A-Za-z0-9+/=]{80,100}$'),
  shown boolean not null default true,
  updated_at timestamptz not null default now()
);
create index if not exists lb_players_fpub on public.lb_players (fpub);

create table if not exists public.lb_rounds (
  user_id uuid not null references auth.users (id) on delete cascade,
  round_id text not null check (char_length(round_id) between 1 and 80),
  ended_at timestamptz not null,
  points integer not null check (points between 0 and 200),
  tags integer not null default 0 check (tags between 0 and 60),
  won boolean,
  mode text check (mode in ('classic', 'infection', 'surge', 'undercover')),
  created_at timestamptz not null default now(),
  primary key (user_id, round_id)
);
create index if not exists lb_rounds_ended on public.lb_rounds (ended_at);

-- Basic cheat guards: no rounds from the future or from before the game existed, and at most 40 counted rounds
-- in any 24 hours.
create or replace function public.lb_rounds_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.ended_at > now() + interval '10 minutes' then
    raise exception 'round ends in the future' using errcode = '22023';
  end if;
  if new.ended_at < timestamptz '2026-12-01 00:00Z' then
    raise exception 'round is too old' using errcode = '22023';
  end if;
  if (select count(*) from public.lb_rounds r
      where r.user_id = new.user_id and r.ended_at > new.ended_at - interval '24 hours' and r.ended_at <= new.ended_at + interval '24 hours') >= 40 then
    raise exception 'too many rounds in a day' using errcode = '22023';
  end if;
  new.created_at := now();
  return new;
end $$;

drop trigger if exists lb_rounds_guard on public.lb_rounds;
create trigger lb_rounds_guard before insert on public.lb_rounds for each row execute function public.lb_rounds_guard();

-- Row level security: each player can read and change only their own rows.
alter table public.lb_players enable row level security;
alter table public.lb_rounds enable row level security;

drop policy if exists "own lb row" on public.lb_players;
create policy "own lb row" on public.lb_players for all to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "own lb rounds read" on public.lb_rounds;
create policy "own lb rounds read" on public.lb_rounds for select to authenticated using (user_id = auth.uid());
drop policy if exists "own lb rounds add" on public.lb_rounds;
create policy "own lb rounds add" on public.lb_rounds for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "own lb rounds delete" on public.lb_rounds;
create policy "own lb rounds delete" on public.lb_rounds for delete to authenticated using (user_id = auth.uid());

revoke all on public.lb_players, public.lb_rounds from anon;
grant select, insert, update, delete on public.lb_players to authenticated;
grant select, insert, delete on public.lb_rounds to authenticated;

-- The boards. period: 'week' (since Monday 00:00 UK time) or 'all'. friends: the friend keys of the caller's
-- friends for the friends board, or null for everyone. Shown players with points, plus the caller's own row.
-- On the Everyone boards other players' rounds show an hour after they end, so a board never gives away that
-- someone is out playing right now.
create or replace function public.leaderboard(period text default 'week', friends text[] default null, lim integer default 100)
returns table (rank bigint, name text, avatar text, color text, points bigint, rounds bigint, wins bigint, me boolean)
language sql stable security definer set search_path = public as $$
  with since as (
    select case when period = 'week'
      then (date_trunc('week', now() at time zone 'Europe/London') at time zone 'Europe/London')
      else '-infinity'::timestamptz end as t
  ),
  totals as (
    select r.user_id, sum(r.points) as pts, count(*) as n, count(*) filter (where r.won) as w
    from public.lb_rounds r, since
    where r.ended_at >= since.t
      and (friends is not null or r.user_id = auth.uid() or r.ended_at <= now() - interval '1 hour')
    group by r.user_id
  ),
  board as (
    select p.id, p.name, p.avatar, p.color, t.pts, t.n, t.w
    from totals t join public.lb_players p on p.id = t.user_id
    where (p.shown or p.id = auth.uid())
      and (friends is null or p.id = auth.uid() or p.fpub = any (friends[1:500]))
  ),
  ranked as (
    select rank() over (order by b.pts desc) as rk, b.*, row_number() over (order by b.pts desc, b.w desc, b.n asc, b.name) as pos
    from board b
  )
  select rk, name, avatar, color, pts, n, w, id = auth.uid()
  from ranked
  where pos <= least(greatest(lim, 1), 200) or id = auth.uid()
  order by pos;
$$;

revoke all on function public.leaderboard(text, text[], integer) from public;
grant execute on function public.leaderboard(text, text[], integer) to anon, authenticated;
