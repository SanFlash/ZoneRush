import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const runtime = "nodejs";
type Context = { params: Promise<{ matchId: string }> };
const factors = [1, 0.75, 0.5, 0.3, 0.1, 0.05];
function updateZone(match: any) {
  const elapsed = Math.max(0, Math.floor((Date.now() - new Date(match.started_at).getTime()) / 1000));
  const stage = Math.min(5, Math.floor(elapsed / 180));
  const radius = Math.max(10, Math.round(match.initial_zone_radius_m * factors[stage]));
  const nextAt = stage < 5 ? new Date(new Date(match.started_at).getTime() + (stage + 1) * 180000).toISOString() : null;
  db.prepare("UPDATE matches SET zone_stage = ?, current_zone_radius_m = ?, next_zone_at = ? WHERE id = ?")
    .run(stage, radius, nextAt, match.id);
  return { zoneStage: stage, currentZoneRadiusM: radius, nextZoneAt: nextAt };
}
function haversine(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = (value: number) => value * Math.PI / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371008.8 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export async function GET(request: NextRequest, context: Context) {
  try {
    const user = requireUser(request);
    const { matchId } = await context.params;
    const participant = db.prepare("SELECT 1 FROM match_players WHERE match_id = ? AND user_id = ?").get(matchId, user.id);
    const match = db.prepare("SELECT * FROM matches WHERE id = ? AND status = 'active'").get(matchId) as any;
    if (!participant || !match) return NextResponse.json({ error: "Active match not found." }, { status: 404 });
    const zone = updateZone(match);
    const players = db.prepare(`
      SELECT mp.user_id, mp.team_id, mp.health, mp.is_alive,
             pl.latitude, pl.longitude, pl.updated_at
      FROM match_players mp
      LEFT JOIN player_locations pl ON pl.match_id = mp.match_id AND pl.user_id = mp.user_id
      WHERE mp.match_id = ?
    `).all(matchId);
    return NextResponse.json({ match: { id: matchId, ...zone }, players });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to load match." }, { status: 401 });
  }
}

export async function POST(request: NextRequest, context: Context) {
  try {
    const user = requireUser(request);
    const { matchId } = await context.params;
    const body = await request.json();
    const match = db.prepare("SELECT * FROM matches WHERE id = ? AND status = 'active'").get(matchId) as any;
    if (!match || !db.prepare("SELECT 1 FROM match_players WHERE match_id = ? AND user_id = ? AND is_alive = 1").get(matchId, user.id)) {
      return NextResponse.json({ error: "You are not an active player in this match." }, { status: 403 });
    }

    if (body.action === "location") {
      const lat = Number(body.latitude), lng = Number(body.longitude), accuracy = Number(body.accuracy);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) return NextResponse.json({ error: "Invalid GPS coordinates." }, { status: 400 });
      const now = new Date().toISOString();
      db.prepare(`INSERT INTO player_locations(match_id,user_id,latitude,longitude,accuracy_m,updated_at)
        VALUES(?,?,?,?,?,?) ON CONFLICT(match_id,user_id) DO UPDATE SET latitude=excluded.latitude,longitude=excluded.longitude,accuracy_m=excluded.accuracy_m,updated_at=excluded.updated_at`)
        .run(matchId, user.id, lat, lng, Number.isFinite(accuracy) ? accuracy : null, now);
      return NextResponse.json({ success: true, updatedAt: now });
    }

    if (body.action === "tag") {
      const targetId = String(body.targetId ?? "");
      const tagType = String(body.tagType ?? "general");
      if (!["general", "upper", "lower", "head_marker"].includes(tagType)) return NextResponse.json({ error: "Invalid virtual tag type." }, { status: 400 });
      const attacker = db.prepare("SELECT * FROM match_players WHERE match_id = ? AND user_id = ? AND is_alive = 1").get(matchId, user.id) as any;
      const target = db.prepare("SELECT * FROM match_players WHERE match_id = ? AND user_id = ? AND is_alive = 1").get(matchId, targetId) as any;
      if (!target || targetId === user.id) return NextResponse.json({ error: "Target is not an active opponent." }, { status: 400 });
      if (attacker.team_id && attacker.team_id === target.team_id) return NextResponse.json({ error: "Teammates cannot tag each other." }, { status: 400 });
      const attackerLocation = db.prepare("SELECT * FROM player_locations WHERE match_id = ? AND user_id = ?").get(matchId, user.id) as any;
      const targetLocation = db.prepare("SELECT * FROM player_locations WHERE match_id = ? AND user_id = ?").get(matchId, targetId) as any;
      const staleBefore = Date.now() - 15000;
      if (!attackerLocation || !targetLocation || new Date(attackerLocation.updated_at).getTime() < staleBefore || new Date(targetLocation.updated_at).getTime() < staleBefore) return NextResponse.json({ error: "Both players need a fresh GPS location." }, { status: 400 });
      const distance = haversine(attackerLocation.latitude, attackerLocation.longitude, targetLocation.latitude, targetLocation.longitude);
      if (distance > 35) return NextResponse.json({ error: "Target is outside virtual tag range." }, { status: 400 });
      const recent = db.prepare("SELECT created_at FROM tag_events WHERE match_id = ? AND attacker_id = ? ORDER BY created_at DESC LIMIT 1").get(matchId, user.id) as { created_at: string } | undefined;
      if (recent && Date.now() - new Date(recent.created_at).getTime() < 1200) return NextResponse.json({ error: "Tag cooldown active." }, { status: 429 });
      const damage = tagType === "head_marker" ? 25 : tagType === "upper" ? 15 : tagType === "lower" ? 10 : 5;
      const newHealth = Math.max(0, target.health - damage);
      const applyTag = db.transaction(() => {
        db.prepare("UPDATE match_players SET health = ?, is_alive = ? WHERE match_id = ? AND user_id = ?")
          .run(newHealth, newHealth > 0 ? 1 : 0, matchId, targetId);
        db.prepare("INSERT INTO tag_events(id,match_id,attacker_id,target_id,tag_type,points_deducted,created_at) VALUES(?,?,?,?,?,?,?)")
          .run(randomUUID(), matchId, user.id, targetId, tagType, damage, new Date().toISOString());
      });
      applyTag();
      return NextResponse.json({ targetId, health: newHealth, damage, eliminated: newHealth === 0, distanceM: Math.round(distance * 10) / 10 });
    }

    return NextResponse.json({ error: "Unsupported match action." }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Match operation failed." }, { status: 401 });
  }
}
