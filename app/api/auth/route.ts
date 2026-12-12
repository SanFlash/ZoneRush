import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import db from "@/lib/db";
import { attachSession, clearSession, getCurrentUser } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  return NextResponse.json({ user: getCurrentUser(request) });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const action = body.action;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    if (password.length < 8 || password.length > 128) return NextResponse.json({ error: "Password must be between 8 and 128 characters." }, { status: 400 });

    if (action === "signup") {
      const exists = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
      if (exists) return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
      const userId = randomUUID();
      db.prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES(?,?,?,?)")
        .run(userId, email, await bcrypt.hash(password, 12), new Date().toISOString());
      const response = NextResponse.json({ user: { id: userId, email } }, { status: 201 });
      return attachSession(response, userId);
    }

    if (action === "signin") {
      const user = db.prepare("SELECT id,email,password_hash FROM users WHERE email = ?").get(email) as { id: string; email: string; password_hash: string } | undefined;
      if (!user || !(await bcrypt.compare(password, user.password_hash))) {
        return NextResponse.json({ error: "Incorrect email or password." }, { status: 401 });
      }
      const response = NextResponse.json({ user: { id: user.id, email: user.email } });
      return attachSession(response, user.id);
    }
    return NextResponse.json({ error: "Unsupported authentication action." }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "Unable to process account request." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const response = NextResponse.json({ success: true });
  return clearSession(request, response);
}
