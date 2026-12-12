import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";

export type AppUser = { id: string; email: string };
const COOKIE_NAME = "zonerush_session";
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function getCurrentUser(request: NextRequest): AppUser | null {
  const token = request.cookies.get(COOKIE_NAME)?.value;
  if (!token) return null;
  const row = db.prepare(`
    SELECT users.id, users.email
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?
  `).get(hashToken(token), new Date().toISOString()) as AppUser | undefined;
  return row ?? null;
}

export function attachSession(response: NextResponse, userId: string) {
  const token = randomBytes(32).toString("hex");
  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  db.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)")
    .run(randomUUID(), userId, hashToken(token), expires.toISOString(), now.toISOString());
  response.cookies.set(COOKIE_NAME, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    path: "/", expires
  });
  return response;
}

export function clearSession(request: NextRequest, response: NextResponse) {
  const token = request.cookies.get(COOKIE_NAME)?.value;
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
  response.cookies.set(COOKIE_NAME, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  return response;
}

export function requireUser(request: NextRequest): AppUser {
  const user = getCurrentUser(request);
  if (!user) throw new Error("Please sign in to continue.");
  return user;
}
