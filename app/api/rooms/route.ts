import { NextRequest, NextResponse } from "next/server";
import { randomBytes, randomUUID } from "node:crypto";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const runtime = "nodejs";
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function makeRoomCode() {
  const bytes = randomBytes(6);
  return Array.from(bytes, value => CODE_CHARS[value % CODE_CHARS.length]).join("");
}

export async function POST(request: NextRequest) {
  try {
    const user = requireUser(request);
    const body = await request.json();
    const action = body.action;

    if (action === "create") {
      const mode = String(body.mode ?? "");
      if (!["SOLO", "DUO", "SQUAD", "TEAM"].includes(mode)) return NextResponse.json({ error: "Invalid game mode." }, { status: 400 });
      const lat = Number(body.center?.lat);
      const lng = Number(body.center?.lng);
      const radius = Number(body.radius);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) return NextResponse.json({ error: "A valid GPS arena centre is required." }, { status: 400 });
      if (!Number.isInteger(radius) || radius < 100 || radius > 2000) return NextResponse.json({ error: "Arena radius must be between 100 and 2,000 metres." }, { status: 400 });
      const maxPlayers = mode === "SOLO" || mode === "DUO" ? 16 : 32;
      const roomId = randomUUID();
      const roomName = String(body.roomName ?? "ZoneRush Room").trim().slice(0, 48) || "ZoneRush Room";
      let code = makeRoomCode();
      while (db.prepare("SELECT 1 FROM game_rooms WHERE room_code = ?").get(code)) code = makeRoomCode();
      const now = new Date().toISOString();
      const create = db.transaction(() => {
        db.prepare("INSERT INTO game_rooms(id,room_code,room_name,host_id,game_mode,max_players,center_lat,center_lng,arena_radius_m,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,'waiting',?)")
          .run(roomId, code, roomName, user.id, mode, maxPlayers, lat, lng, radius, now);
        db.prepare("INSERT INTO room_members(room_id,user_id,member_role,joined_at) VALUES(?,?,?,?)")
          .run(roomId, user.id, "host", now);
      });
      create();
      return NextResponse.json({ roomId, roomCode: code, memberCount: 1, status: "waiting" }, { status: 201 });
    }

    if (action === "join") {
      const code = String(body.roomCode ?? "").trim().toUpperCase();
      if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) return NextResponse.json({ error: "Enter a valid six-character room code." }, { status: 400 });
      const room = db.prepare("SELECT * FROM game_rooms WHERE room_code = ? AND status = 'waiting'").get(code) as any;
      if (!room) return NextResponse.json({ error: "Room not found or no longer accepting players." }, { status: 404 });
      const count = (db.prepare("SELECT COUNT(*) AS count FROM room_members WHERE room_id = ?").get(room.id) as { count: number }).count;
      if (count >= room.max_players) return NextResponse.json({ error: "This room is full." }, { status: 409 });
      db.prepare("INSERT OR IGNORE INTO room_members(room_id,user_id,member_role,joined_at) VALUES(?,?,?,?)")
        .run(room.id, user.id, "player", new Date().toISOString());
      const memberCount = (db.prepare("SELECT COUNT(*) AS count FROM room_members WHERE room_id = ?").get(room.id) as { count: number }).count;
      return NextResponse.json({ roomId: room.id, roomCode: room.room_code, status: room.status, memberCount, center: { lat: room.center_lat, lng: room.center_lng }, radius: room.arena_radius_m });
    }

    return NextResponse.json({ error: "Unsupported room action." }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Room operation failed." }, { status: 401 });
  }
}
