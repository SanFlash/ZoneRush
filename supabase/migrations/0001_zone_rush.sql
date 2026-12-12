-- ZoneRush initial schema.
-- Apply with: supabase db push
create extension if not exists pgcrypto;

create table if not exists public.game_rooms (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique default upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 6)),
  room_name text not null default 'ZoneRush Room',
  host_id uuid not null references auth.users(id) on delete cascade,
  game_mode text not null check (game_mode in ('SOLO','DUO','SQUAD','TEAM')),
  max_players integer not null check (max_players between 2 and 32),
  center_lat double precision,
  center_lng double precision,
  arena_radius_m integer not null default 500 check (arena_radius_m between 100 and 2000),
  status text not null default 'waiting' check (status in ('waiting','active','completed','cancelled')),
  created_at timestamptz not null default now(),
  constraint room_center_pair check ((center_lat is null and center_lng is null) or (center_lat between -90 and 90 and center_lng between -180 and 180))
);

create table if not exists public.room_members (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  member_role text not null default 'player' check (member_role in ('host','player')),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  status text not null default 'active' check (status in ('active','completed','cancelled')),
  started_at timestamptz not null default now(),
  ends_at timestamptz,
  zone_stage integer not null default 0 check (zone_stage between 0 and 5),
  zone_center_lat double precision not null,
  zone_center_lng double precision not null,
  initial_zone_radius_m integer not null,
  current_zone_radius_m integer not null,
  next_zone_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.match_players (
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  team_id uuid,
  health integer not null default 100 check (health between 0 and 100),
  score integer not null default 0,
  is_alive boolean not null default true,
  joined_at timestamptz not null default now(),
  primary key (match_id, user_id)
);

create table if not exists public.player_locations (
  match_id uuid not null,
  user_id uuid not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m double precision,
  updated_at timestamptz not null default now(),
  primary key (match_id, user_id),
  foreign key (match_id, user_id) references public.match_players(match_id, user_id) on delete cascade
);

create table if not exists public.tag_events (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  attacker_id uuid not null references auth.users(id) on delete cascade,
  target_id uuid not null references auth.users(id) on delete cascade,
  tag_type text not null check (tag_type in ('general','upper','lower','head_marker')),
  points_deducted integer not null check (points_deducted between 1 and 25),
  created_at timestamptz not null default now(),
  constraint no_self_tag check (attacker_id <> target_id)
);

create index if not exists game_rooms_status_created_idx on public.game_rooms(status, created_at desc);
create index if not exists room_members_user_idx on public.room_members(user_id);
create index if not exists matches_room_status_idx on public.matches(room_id, status);
create index if not exists tag_events_match_created_idx on public.tag_events(match_id, created_at desc);

alter table public.game_rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.matches enable row level security;
alter table public.match_players enable row level security;
alter table public.player_locations enable row level security;
alter table public.tag_events enable row level security;

-- SECURITY DEFINER membership helpers avoid recursive RLS lookups.
create or replace function public.is_room_member(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select exists (select 1 from public.room_members rm where rm.room_id = p_room_id and rm.user_id = auth.uid()) $$;

create or replace function public.is_match_player(p_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select exists (select 1 from public.match_players mp where mp.match_id = p_match_id and mp.user_id = auth.uid()) $$;

revoke all on function public.is_room_member(uuid) from public;
revoke all on function public.is_match_player(uuid) from public;
grant execute on function public.is_room_member(uuid) to authenticated;
grant execute on function public.is_match_player(uuid) to authenticated;

drop policy if exists "Members can view their rooms" on public.game_rooms;
create policy "Members can view their rooms" on public.game_rooms for select to authenticated
using (public.is_room_member(game_rooms.id));

drop policy if exists "Members can view room membership" on public.room_members;
create policy "Members can view room membership" on public.room_members for select to authenticated
using (public.is_room_member(room_members.room_id));

drop policy if exists "Room members can view matches" on public.matches;
create policy "Room members can view matches" on public.matches for select to authenticated
using (public.is_room_member(matches.room_id));

drop policy if exists "Match participants can view match players" on public.match_players;
create policy "Match participants can view match players" on public.match_players for select to authenticated
using (public.is_match_player(match_players.match_id));

drop policy if exists "Participants can view approximate match locations" on public.player_locations;
create policy "Participants can view approximate match locations" on public.player_locations for select to authenticated
using (public.is_match_player(player_locations.match_id));

drop policy if exists "Players can update their own location" on public.player_locations;
create policy "Players can update their own location" on public.player_locations for insert to authenticated
with check (user_id = auth.uid() and exists (
  select 1 from public.match_players mp where mp.match_id = player_locations.match_id and mp.user_id = auth.uid() and mp.is_alive
));

drop policy if exists "Players can refresh their own location" on public.player_locations;
create policy "Players can refresh their own location" on public.player_locations for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "Participants can view match tag events" on public.tag_events;
create policy "Participants can view match tag events" on public.tag_events for select to authenticated
using (public.is_match_player(tag_events.match_id));

-- Room creation is performed through this RPC so clients cannot impersonate a host.
create or replace function public.create_game_room(
  p_room_name text,
  p_game_mode text,
  p_max_players integer,
  p_center_lat double precision,
  p_center_lng double precision,
  p_arena_radius_m integer
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_game_mode not in ('SOLO','DUO','SQUAD','TEAM') then raise exception 'Invalid game mode'; end if;
  if p_max_players < 2 or p_max_players > 32 then raise exception 'Invalid player limit'; end if;
  if p_arena_radius_m < 100 or p_arena_radius_m > 2000 then raise exception 'Invalid arena radius'; end if;
  if (p_center_lat is null) <> (p_center_lng is null) then raise exception 'Both coordinates must be supplied together'; end if;

  insert into public.game_rooms(room_name, host_id, game_mode, max_players, center_lat, center_lng, arena_radius_m)
  values (left(coalesce(nullif(trim(p_room_name),''),'ZoneRush Room'), 48), auth.uid(), p_game_mode, p_max_players, p_center_lat, p_center_lng, p_arena_radius_m)
  returning * into v_room;

  insert into public.room_members(room_id, user_id, member_role)
  values (v_room.id, auth.uid(), 'host');

  return jsonb_build_object('room_id', v_room.id, 'room_code', v_room.room_code, 'status', v_room.status);
end;
$$;

create or replace function public.join_game_room(p_room_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms;
  v_count integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_room from public.game_rooms
  where room_code = upper(trim(p_room_code)) and status = 'waiting'
  for update;
  if not found then raise exception 'Room not found or no longer accepting players'; end if;

  select count(*) into v_count from public.room_members where room_id = v_room.id;
  if v_count >= v_room.max_players then raise exception 'Room is full'; end if;

  insert into public.room_members(room_id, user_id, member_role)
  values (v_room.id, auth.uid(), 'player')
  on conflict (room_id, user_id) do nothing;

  return jsonb_build_object('room_id', v_room.id, 'room_code', v_room.room_code, 'status', v_room.status);
end;
$$;


-- Host starts a match only after at least two authenticated players have joined.
create or replace function public.start_room_match(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $zone$
declare
  v_room public.game_rooms;
  v_count integer;
  v_team_size integer;
  v_match public.matches;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_room from public.game_rooms
  where id = p_room_id and host_id = auth.uid() and status = 'waiting'
  for update;
  if not found then raise exception 'Only the room host can start a waiting room'; end if;
  if v_room.center_lat is null or v_room.center_lng is null then
    raise exception 'Room requires a GPS arena centre';
  end if;
  select count(*) into v_count from public.room_members where room_id = p_room_id;
  v_team_size := case v_room.game_mode when 'SOLO' then 1 when 'DUO' then 2 when 'SQUAD' then 4 else 5 end;
  if v_count < (v_team_size * 2) then
    raise exception 'This mode needs at least % players to form two complete teams', (v_team_size * 2);
  end if;

  insert into public.matches(room_id, zone_center_lat, zone_center_lng, initial_zone_radius_m, current_zone_radius_m, next_zone_at)
  values (p_room_id, v_room.center_lat, v_room.center_lng, v_room.arena_radius_m, v_room.arena_radius_m, now() + interval '3 minutes')
  returning * into v_match;

  insert into public.match_players(match_id, user_id, team_id)
  select
    v_match.id,
    ranked.user_id,
    case
      when v_room.game_mode = 'SOLO' then ranked.user_id
      else md5(v_room.id::text || ':' || floor((ranked.player_number - 1)::numeric / v_team_size)::text)::uuid
    end
  from (
    select user_id, row_number() over (order by joined_at, user_id) as player_number
    from public.room_members where room_id = p_room_id
  ) ranked;

  update public.game_rooms set status = 'active' where id = p_room_id;
  return jsonb_build_object('match_id', v_match.id, 'status', v_match.status, 'zone_stage', v_match.zone_stage, 'current_zone_radius_m', v_match.current_zone_radius_m);
end;
$zone$;

-- The database clock is the source of truth for the shrinking zone.
create or replace function public.sync_match_zone(p_match_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $zone$
declare
  v_match public.matches;
  v_elapsed integer;
  v_stage integer;
  v_factor numeric;
  v_radius integer;
  v_next timestamptz;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.match_players where match_id = p_match_id and user_id = auth.uid()) then
    raise exception 'Only match participants can read the zone state';
  end if;

  select * into v_match from public.matches where id = p_match_id and status = 'active' for update;
  if not found then raise exception 'Match is not active'; end if;

  v_elapsed := greatest(0, floor(extract(epoch from (now() - v_match.started_at)))::integer);
  v_stage := least(5, floor(v_elapsed / 180.0)::integer);
  v_factor := (array[1.00, 0.75, 0.50, 0.30, 0.10, 0.05]::numeric[])[v_stage + 1];
  v_radius := greatest(10, round(v_match.initial_zone_radius_m * v_factor)::integer);
  v_next := case when v_stage < 5 then v_match.started_at + ((v_stage + 1) * interval '3 minutes') else null end;

  update public.matches
  set zone_stage = v_stage, current_zone_radius_m = v_radius, next_zone_at = v_next
  where id = p_match_id;

  return jsonb_build_object(
    'match_id', p_match_id,
    'zone_stage', v_stage,
    'current_zone_radius_m', v_radius,
    'next_zone_at', v_next,
    'server_time', now()
  );
end;
$zone$;

-- Tagging is virtual-only. This RPC validates match membership, freshness, distance and cooldown on the server.
create or replace function public.apply_virtual_tag(
  p_match_id uuid,
  p_target_id uuid,
  p_tag_type text default 'general'
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attacker uuid := auth.uid();
  v_attacker_loc public.player_locations;
  v_target_loc public.player_locations;
  v_attacker_player public.match_players;
  v_target_player public.match_players;
  v_damage integer;
  v_distance double precision;
  v_new_health integer;
begin
  if v_attacker is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.matches where id = p_match_id and status = 'active') then
    raise exception 'Match is not active';
  end if;
  if p_tag_type not in ('general','upper','lower','head_marker') then raise exception 'Invalid virtual tag type'; end if;
  select * into v_attacker_player from public.match_players
  where match_id = p_match_id and user_id = v_attacker and is_alive;
  if not found then raise exception 'Attacker is not an active participant'; end if;

  select * into v_target_player from public.match_players
  where match_id = p_match_id and user_id = p_target_id and is_alive;
  if not found then raise exception 'Target is not an active participant'; end if;
  if v_attacker_player.team_id is not distinct from v_target_player.team_id
     and v_attacker_player.team_id is not null then
    raise exception 'Teammates cannot tag each other';
  end if;

  select * into v_attacker_loc from public.player_locations
  where match_id = p_match_id and user_id = v_attacker;
  select * into v_target_loc from public.player_locations
  where match_id = p_match_id and user_id = p_target_id;

  if v_attacker_loc.user_id is null or v_target_loc.user_id is null then
    raise exception 'Both players must share a fresh match location';
  end if;
  if v_attacker_loc.updated_at < now() - interval '15 seconds'
     or v_target_loc.updated_at < now() - interval '15 seconds' then
    raise exception 'Location signal is stale';
  end if;

  v_distance := 6371008.8 * 2 * asin(sqrt(
    power(sin(radians(v_target_loc.latitude - v_attacker_loc.latitude) / 2), 2) +
    cos(radians(v_attacker_loc.latitude)) * cos(radians(v_target_loc.latitude)) *
    power(sin(radians(v_target_loc.longitude - v_attacker_loc.longitude) / 2), 2)
  ));
  if v_distance > 35 then raise exception 'Target is outside virtual tag range'; end if;

  if exists (
    select 1 from public.tag_events
    where match_id = p_match_id and attacker_id = v_attacker
      and created_at > now() - interval '1200 milliseconds'
  ) then raise exception 'Tag cooldown active'; end if;

  v_damage := case p_tag_type when 'head_marker' then 25 when 'upper' then 15 when 'lower' then 10 else 5 end;
  update public.match_players
  set health = greatest(0, health - v_damage),
      is_alive = (health - v_damage) > 0
  where match_id = p_match_id and user_id = p_target_id
  returning health into v_new_health;

  insert into public.tag_events(match_id, attacker_id, target_id, tag_type, points_deducted)
  values (p_match_id, v_attacker, p_target_id, p_tag_type, v_damage);

  return jsonb_build_object('target_id', p_target_id, 'health', v_new_health, 'damage', v_damage, 'eliminated', v_new_health = 0, 'distance_m', round(v_distance::numeric, 1));
end;
$$;

revoke all on function public.create_game_room(text,text,integer,double precision,double precision,integer) from public;
revoke all on function public.join_game_room(text) from public;
revoke all on function public.apply_virtual_tag(uuid,uuid,text) from public;
revoke all on function public.start_room_match(uuid) from public;
revoke all on function public.sync_match_zone(uuid) from public;
grant execute on function public.create_game_room(text,text,integer,double precision,double precision,integer) to authenticated;
grant execute on function public.join_game_room(text) to authenticated;
grant execute on function public.apply_virtual_tag(uuid,uuid,text) to authenticated;
grant execute on function public.start_room_match(uuid) to authenticated;
grant execute on function public.sync_match_zone(uuid) to authenticated;

-- Enable Supabase Realtime for match state tables when the publication exists.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.room_members; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.matches; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.match_players; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.tag_events; exception when duplicate_object then null; end;
  end if;
end $$;
