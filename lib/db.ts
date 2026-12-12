import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

const databasePath = process.env.DATABASE_PATH || join(process.cwd(), "data", "zonerush.sqlite");
mkdirSync(dirname(databasePath), { recursive: true });

const globalDatabase = globalThis as typeof globalThis & { __zoneRushDb?: Database.Database };
const db = globalDatabase.__zoneRushDb ?? new Database(databasePath);
globalDatabase.__zoneRushDb = db;

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.pragma("busy_timeout = 5000");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_token_idx ON sessions(token_hash);
CREATE TABLE IF NOT EXISTS game_rooms (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL UNIQUE,
  room_name TEXT NOT NULL,
  host_id TEXT NOT NULL REFERENCES users(id),
  game_mode TEXT NOT NULL CHECK(game_mode IN ('SOLO','DUO','SQUAD','TEAM')),
  max_players INTEGER NOT NULL,
  center_lat REAL NOT NULL,
  center_lng REAL NOT NULL,
  arena_radius_m INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','active','finished')),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS room_members (
  room_id TEXT NOT NULL REFERENCES game_rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_role TEXT NOT NULL DEFAULT 'player',
  joined_at TEXT NOT NULL,
  PRIMARY KEY(room_id,user_id)
);
CREATE INDEX IF NOT EXISTS room_members_user_idx ON room_members(user_id);
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES game_rooms(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active',
  zone_stage INTEGER NOT NULL DEFAULT 0,
  initial_zone_radius_m INTEGER NOT NULL,
  current_zone_radius_m INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  next_zone_at TEXT
);
CREATE INDEX IF NOT EXISTS matches_room_status_idx ON matches(room_id,status);
CREATE TABLE IF NOT EXISTS match_players (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_id TEXT,
  health INTEGER NOT NULL DEFAULT 100,
  is_alive INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(match_id,user_id)
);
CREATE TABLE IF NOT EXISTS player_locations (
  match_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  accuracy_m REAL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(match_id,user_id),
  FOREIGN KEY(match_id,user_id) REFERENCES match_players(match_id,user_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS tag_events (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  attacker_id TEXT NOT NULL REFERENCES users(id),
  target_id TEXT NOT NULL REFERENCES users(id),
  tag_type TEXT NOT NULL,
  points_deducted INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tag_events_match_created_idx ON tag_events(match_id,created_at);
`);

export default db;
