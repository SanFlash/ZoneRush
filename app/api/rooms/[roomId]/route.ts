import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const runtime = "nodejs";
type Context = { params: Promise<{ roomId: string }> };

export async function GET(request: NextRequest, context: Context) {
  try {
    const user = requireUser(request);
    const { roomId } = await context.params;
    const room = db.prepare("SELECT * FROM game_rooms WHERE id = ?").get(roomId) as any;
    if (!room || !db.prepare("SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?").get(roomId, user.id)) {
      return NextResponse.json({ error: "Room not found." }, { status: 404 });
    }
    const memberCount = (db.prepare("SELECT COUNT(*) AS count FROM room_members WHERE room_id = ?").get(roomId) as { count: number }).count;
    const match = db.prepare("SELECT * FROM matches WHERE room_id = ? ORDER BY started_at DESC LIMIT 1").get(roomId) as any;
    return NextResponse.json({
      room: { id: room.id, roomCode: room.room_code, roomName: room.room_name, gameMode: room.game_mode, maxPlayers: room.max_players, center: { lat: room.center_lat, lng: room.center_lng }, radius: room.arena_radius_m, status: room.status, hostId: room.host_id },
      memberCount,
      match: match ? { id: match.id, status: match.status, zoneStage: match.zone_stage, currentZoneRadiusM: match.current_zone_radius_m } : null
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to load room." }, { status: 401 });
  }
}

export async function POST(request: NextRequest, context: Context) {
  try {
    const user = requireUser(request);
    const { roomId } = await context.params;
    const room = db.prepare("SELECT * FROM game_rooms WHERE id = ?").get(roomId) as any;
    if (!room || room.host_id !== user.id || room.status !== "waiting") return NextResponse.json({ error: "Only the host can start a waiting room." }, { status: 403 });
    if (!Number.isFinite(room.center_lat) || !Number.isFinite(room.center_lng)) return NextResponse.json({ error: "Room has no valid arena centre." }, { status: 400 });
    const members = db.prepare("SELECT user_id FROM room_members WHERE room_id = ? ORDER BY joined_at,user_id").all(roomId) as { user_id: string }[];
    const teamSize = room.game_mode === "SOLO" ? 1 : room.game_mode === "DUO" ? 2 : room.game_mode === "SQUAD" ? 4 : 5;
    if (members.length < teamSize * 2) return NextResponse.json({ error: `This mode needs at least ${teamSize * 2} players to form two complete teams.` }, { status: 400 });
    const matchId = randomUUID();
    const now = new Date();
    const startedAt = now.toISOString();
    const nextZoneAt = new Date(now.getTime() + 180000).toISOString();
    const start = db.transaction(() => {
      db.prepare("INSERT INTO matches(id,room_id,status,zone_stage,initial_zone_radius_m,current_zone_radius_m,started_at,next_zone_at) VALUES(?,?,'active',0,?,?,?,?)")
        .run(matchId, roomId, room.arena_radius_m, room.arena_radius_m, startedAt, nextZoneAt);
      const insertPlayer = db.prepare("INSERT INTO match_players(match_id,user_id,team_id,health,is_alive) VALUES(?,?,?,100,1)");
      members.forEach((member, index) => {
        const teamId = room.game_mode === "SOLO" ? member.user_id : "team-" + Math.floor(index / teamSize + 1);
        insertPlayer.run(matchId, member.user_id, teamId);
      });
      db.prepare("UPDATE game_rooms SET status = 'active' WHERE id = ?").run(roomId);
    });
    start();
    return NextResponse.json({ matchId, zoneStage: 0, currentZoneRadiusM: room.arena_radius_m });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to start match." }, { status: 401 });
  }
}
