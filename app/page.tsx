"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import {
  Activity, ArrowUpRight, Camera, Check, ChevronRight, Compass, Crosshair,
  Crown, Gamepad2, LogOut, MapPin, Menu, Radio, Shield, ShieldCheck,
  Signal, Sparkles, Users, X, Zap, Copy
} from "lucide-react";
import type { Session } from "@supabase/supabase-js";
const MapView = dynamic(() => import("@/components/MapView"), { ssr: false, loading: () => <div className="map-loading">LOADING LIVE MAP…</div> });
import { getSupabaseBrowserClient } from "@/lib/supabase";

type Mode = "SOLO" | "DUO" | "SQUAD" | "TEAM";
type Modal = null | "match" | "practice" | "camera" | "location" | "create" | "account" | "room" | "join";
type Coordinates = { lat: number; lng: number };
type Opponent = { user_id: string; health: number; is_alive: boolean; team_id: string | null; latitude: number; longitude: number; updated_at: string };
function distanceMeters(a: Coordinates, b: Coordinates) {
  const toRad = (value: number) => value * Math.PI / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371008.8 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}
function bearingDegrees(a: Coordinates, b: Coordinates) {
  const toRad = (value: number) => value * Math.PI / 180;
  const toDeg = (value: number) => value * 180 / Math.PI;
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}
const modeInfo: { id: Mode; name: string; desc: string; players: string; icon: typeof Users }[] = [
  { id: "SOLO", name: "SOLO", desc: "Every player for themselves", players: "1 PLAYER", icon: Crosshair },
  { id: "DUO", name: "DUO", desc: "Pair up. Stay in sync.", players: "2 PLAYERS", icon: Users },
  { id: "SQUAD", name: "SQUAD", desc: "Your crew. Your territory.", players: "4 PLAYERS", icon: Shield },
  { id: "TEAM", name: "TEAM CLASH", desc: "Compete as a united team", players: "5+ PLAYERS", icon: Zap }
];

function Logo() {
  return <div className="brand"><div className="brand-mark"><svg width="25" height="25" viewBox="0 0 32 32" fill="none" aria-label="ZoneRush mark"><path d="M16 2.8 27.5 9.4v13.2L16 29.2 4.5 22.6V9.4L16 2.8Z" stroke="#73F7D4" strokeWidth="1.6"/><path d="M9 10.2h14L10 21.8h13" stroke="#73F7D4" strokeWidth="2.4" strokeLinecap="square"/><circle cx="16" cy="16" r="2.2" fill="#73F7D4"/></svg></div><div><div className="brand-name">ZONE<span>RUSH</span></div><div className="brand-tag">OWN THE ZONE</div></div></div>;
}

export default function Home() {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const [mode, setMode] = useState<Mode>("SQUAD");
  const [modal, setModal] = useState<Modal>(null);
  const [toast, setToast] = useState("");
  const [locationLabel, setLocationLabel] = useState("LOCATION NOT SET");
  const [coords, setCoords] = useState<Coordinates | null>(null);
  const [arenaCenter, setArenaCenter] = useState<Coordinates | null>(null);
  const [radius, setRadius] = useState(500);
  const [safeRadius, setSafeRadius] = useState(290);
  const [zoneStage, setZoneStage] = useState(0);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [roomName, setRoomName] = useState("ZoneRush Room");
  const [joinCode, setJoinCode] = useState("");
  const [roomId, setRoomId] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState("");
  const [roomMembers, setRoomMembers] = useState(1);
  const [matchId, setMatchId] = useState<string | null>(null);
  const [opponents, setOpponents] = useState<Opponent[]>([]);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [tagging, setTagging] = useState(false);
  const [practiceMode, setPracticeMode] = useState(false);
  const [practiceHealth, setPracticeHealth] = useState(100);
  const [practiceScore, setPracticeScore] = useState(0);
  const [deviceHeading, setDeviceHeading] = useState<number | null>(null);
  const [roomStatus, setRoomStatus] = useState<"waiting" | "active">("waiting");

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => data.subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    if (!supabase || !roomId) return;
    const refreshCount = async () => {
      const { count } = await supabase.from("room_members").select("*", { count: "exact", head: true }).eq("room_id", roomId);
      if (typeof count === "number") setRoomMembers(count);
    };
    void refreshCount();
    const channel = supabase.channel("room-members-" + roomId)
      .on("postgres_changes", { event: "*", schema: "public", table: "room_members", filter: "room_id=eq." + roomId }, () => void refreshCount())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [supabase, roomId]);

  useEffect(() => {
    if (!supabase || !roomId) return;
    const refreshMatch = async () => {
      const { data } = await supabase.from("matches")
        .select("id,zone_stage,current_zone_radius_m")
        .eq("room_id", roomId)
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) {
        setMatchId(data.id);
        setZoneStage(data.zone_stage);
        setSafeRadius(data.current_zone_radius_m);
        setRoomStatus("active");
      }
    };
    void refreshMatch();
    const channel = supabase.channel("room-match-" + roomId)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "matches", filter: "room_id=eq." + roomId }, () => void refreshMatch())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [supabase, roomId]);

  useEffect(() => {
    if (!matchId || !supabase || !session) {
      setOpponents([]);
      setSelectedTargetId(null);
      return;
    }
    const refreshTargets = async () => {
      const [playersResult, locationsResult] = await Promise.all([
        supabase.from("match_players").select("user_id,team_id,health,is_alive").eq("match_id", matchId),
        supabase.from("player_locations").select("user_id,latitude,longitude,updated_at").eq("match_id", matchId)
      ]);
      if (playersResult.error || locationsResult.error) return;
      const ownPlayer = playersResult.data.find(player => player.user_id === session.user.id);
      const locationByUser = new Map(locationsResult.data.map(location => [location.user_id, location]));
      const nextTargets = playersResult.data.flatMap(player => {
        if (player.user_id === session.user.id || !player.is_alive || player.team_id === ownPlayer?.team_id) return [];
        const location = locationByUser.get(player.user_id);
        if (!location) return [];
        return [{
          user_id: player.user_id,
          team_id: player.team_id,
          health: player.health,
          is_alive: player.is_alive,
          latitude: location.latitude,
          longitude: location.longitude,
          updated_at: location.updated_at
        }];
      });
      setOpponents(nextTargets);
      setSelectedTargetId(current => current && nextTargets.some(target => target.user_id === current) ? current : nextTargets[0]?.user_id ?? null);
    };
    void refreshTargets();
    const channel = supabase.channel("match-targets-" + matchId)
      .on("postgres_changes", { event: "*", schema: "public", table: "match_players", filter: "match_id=eq." + matchId }, () => void refreshTargets())
      .on("postgres_changes", { event: "*", schema: "public", table: "player_locations", filter: "match_id=eq." + matchId }, () => void refreshTargets())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "tag_events", filter: "match_id=eq." + matchId }, () => void refreshTargets())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [matchId, supabase, session]);

  useEffect(() => {
    if (!matchId || !supabase || !session || !navigator.geolocation) return;
    let lastLocationWrite = 0;
    const watchId = navigator.geolocation.watchPosition(position => {
      const now = Date.now();
      if (now - lastLocationWrite < 4000) return;
      lastLocationWrite = now;
      setCoords({ lat: position.coords.latitude, lng: position.coords.longitude });
      void supabase.from("player_locations").upsert({
        match_id: matchId,
        user_id: session.user.id,
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy_m: position.coords.accuracy,
        updated_at: new Date().toISOString()
      }, { onConflict: "match_id,user_id" });
    }, () => notify("GPS update paused. Check location permission."), {
      enableHighAccuracy: true, maximumAge: 2500, timeout: 12000
    });

    const syncZone = async () => {
      const { data, error } = await supabase.rpc("sync_match_zone", { p_match_id: matchId });
      if (!error && data) {
        setSafeRadius(data.current_zone_radius_m);
        setZoneStage(data.zone_stage);
      }
    };
    void syncZone();
    const timer = window.setInterval(() => void syncZone(), 15000);
    return () => {
      navigator.geolocation.clearWatch(watchId);
      window.clearInterval(timer);
    };
  }, [matchId, supabase, session]);

  useEffect(() => {
    if (modal !== "camera") return;
    const handleOrientation = (event: Event) => {
      const reading = event as DeviceOrientationEvent & { webkitCompassHeading?: number };
      const heading = typeof reading.webkitCompassHeading === "number"
        ? reading.webkitCompassHeading
        : reading.alpha == null ? null : (360 - reading.alpha + 360) % 360;
      if (heading !== null && Number.isFinite(heading)) setDeviceHeading(heading);
    };
    window.addEventListener("deviceorientation", handleOrientation, true);
    window.addEventListener("deviceorientationabsolute", handleOrientation, true);
    return () => {
      window.removeEventListener("deviceorientation", handleOrientation, true);
      window.removeEventListener("deviceorientationabsolute", handleOrientation, true);
      setDeviceHeading(null);
    };
  }, [modal]);

  useEffect(() => {
    const video = document.getElementById("camera-video") as HTMLVideoElement | null;
    if (video && stream) video.srcObject = stream;
  }, [stream, modal]);

  useEffect(() => () => stream?.getTracks().forEach(track => track.stop()), [stream]);

  const notify = (message: string) => setToast(message);

  const getLocation = () => {
    if (!navigator.geolocation) {
      notify("Location is not supported on this device.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      position => {
        const nextPosition = { lat: position.coords.latitude, lng: position.coords.longitude };
        setCoords(nextPosition);
        if (!roomId) setArenaCenter(nextPosition);
        setLocationLabel("GPS LOCATION ACQUIRED");
        setModal(null);
        notify("Arena location acquired. The map is centred on your device.");
      },
      () => notify("Location permission denied or unavailable. Allow location access and retry."),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 }
    );
  };

  const openCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      notify("Camera access requires HTTPS and a supported browser.");
      return;
    }
    try {
      let orientationGranted = true;
      if (typeof DeviceOrientationEvent !== "undefined") {
        const orientationApi = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
        if (orientationApi.requestPermission) {
          try { orientationGranted = (await orientationApi.requestPermission()) === "granted"; }
          catch { orientationGranted = false; }
        }
      }
      const nextStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      setDeviceHeading(null);
      if (!orientationGranted) notify("Compass permission was declined. You can still select targets from the list.");
      setStream(nextStream);
      setModal("camera");
    } catch {
      notify("Camera or compass permission unavailable. Check browser permissions.");
    }
  };

  const closeCamera = () => {
    stream?.getTracks().forEach(track => track.stop());
    setStream(null);
    setPracticeMode(false);
    setPracticeHealth(100);
    setPracticeScore(0);
    setModal(null);
  };

  const createRoom = async () => {
    if (!supabase) {
      setAuthNotice("Add your Supabase URL and anon key, then apply the SQL migration before creating rooms.");
      setModal("account");
      return;
    }
    if (!session) {
      setAuthNotice("Sign in or create an account to host a room.");
      setModal("account");
      return;
    }
    if (!coords) {
      setAuthNotice("Set your GPS arena before creating a location-based room.");
      setModal("location");
      return;
    }
    const selectedCenter = arenaCenter ?? coords;
    if (distanceMeters(coords, selectedCenter) > 2000) {
      notify("Choose an arena centre within 2 km of your current GPS position.");
      return;
    }
    const maxPlayers = mode === "SOLO" ? 16 : mode === "DUO" ? 16 : 32;
    const { data, error } = await supabase.rpc("create_game_room", {
      p_room_name: roomName,
      p_game_mode: mode,
      p_max_players: maxPlayers,
      p_center_lat: selectedCenter.lat,
      p_center_lng: selectedCenter.lng,
      p_arena_radius_m: radius
    });
    if (error) {
      notify(error.message);
      return;
    }
    setArenaCenter(selectedCenter);
    setRoomId(data.room_id);
    setRoomCode(data.room_code);
    setRoomMembers(1);
    setRoomStatus("waiting");
    setMatchId(null);
    setModal("room");
  };

  const joinRoom = async () => {
    if (!supabase || !session) {
      setAuthNotice("Sign in to join a private room.");
      setModal("account");
      return;
    }
    const { data, error } = await supabase.rpc("join_game_room", { p_room_code: joinCode.trim().toUpperCase() });
    if (error) {
      notify(error.message);
      return;
    }
    const { data: roomDetails } = await supabase.from("game_rooms")
      .select("center_lat,center_lng,arena_radius_m")
      .eq("id", data.room_id)
      .single();
    if (roomDetails?.center_lat != null && roomDetails?.center_lng != null) {
      setArenaCenter({ lat: roomDetails.center_lat, lng: roomDetails.center_lng });
      setRadius(roomDetails.arena_radius_m);
    }
    setRoomId(data.room_id);
    setRoomCode(data.room_code);
    setRoomStatus(data.status === "active" ? "active" : "waiting");
    setModal("room");
  };

  const startMatch = async () => {
    if (!supabase || !roomId) return;
    const { data, error } = await supabase.rpc("start_room_match", { p_room_id: roomId });
    if (error) {
      notify(error.message);
      return;
    }
    setMatchId(data.match_id);
    setSafeRadius(data.current_zone_radius_m ?? radius);
    setZoneStage(data.zone_stage ?? 0);
    setRoomStatus("active");
    notify("Match started. Zone state is now controlled by the database.");
  };

  const performVirtualTag = async (targetId: string, tagType: "general" | "upper" | "lower" | "head_marker") => {
    if (!supabase || !session || !matchId || tagging) return;
    setTagging(true);
    const { data, error } = await supabase.rpc("apply_virtual_tag", {
      p_match_id: matchId,
      p_target_id: targetId,
      p_tag_type: tagType
    });
    setTagging(false);
    if (error) {
      notify(error.message);
      return;
    }
    setOpponents(current => current.map(target => target.user_id === targetId
      ? { ...target, health: data.health, is_alive: !data.eliminated }
      : target).filter(target => target.is_alive));
    if (data.eliminated) setSelectedTargetId(null);
    notify("Virtual tag confirmed · -" + data.damage + " HP · " + data.health + " HP remaining");
  };

  const performPracticeTag = (tagType: "general" | "upper" | "lower" | "head_marker") => {
    const damage = ({ general: 5, lower: 10, upper: 15, head_marker: 25 } as const)[tagType];
    const nextHealth = Math.max(0, practiceHealth - damage);
    setPracticeHealth(nextHealth);
    setPracticeScore(score => score + damage);
    notify(nextHealth === 0 ? "Training target cleared. Reset it to practise again." : "Practice tag · -" + damage + " HP · " + nextHealth + " HP left");
  };

  const signIn = async () => {
    if (!supabase) {
      setAuthNotice("Supabase is not configured yet. Follow the setup instructions in README.md.");
      return;
    }
    if (!email.trim() || password.length < 8) {
      setAuthNotice("Enter a valid email and a password of at least 8 characters.");
      return;
    }
    const result = authMode === "signup"
      ? await supabase.auth.signUp({ email: email.trim(), password })
      : await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (result.error) {
      setAuthNotice(result.error.message);
      return;
    }
    if (authMode === "signup" && !result.data.session) {
      setAuthNotice("Account created. Check your email to confirm, then sign in.");
      return;
    }
    setSession(result.data.session);
    setAuthNotice("You're signed in.");
    notify("Welcome to ZoneRush.");
  };

  const signOut = async () => {
    await supabase?.auth.signOut();
    setSession(null);
    setModal(null);
    notify("Signed out.");
  };

  const adjustRadius = (amount: number) => setRadius(value => Math.min(2000, Math.max(100, value + amount)));

  return <main className="shell">
    <header className="topbar">
      <Logo />
      <div className="top-actions">
        <div className="subtle" style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 6, height: 6, borderRadius: 9, background: "#73f7d4", display: "inline-block" }} /> {session ? "ACCOUNT READY" : "GUEST MODE"}</div>
        <button className="icon-btn" aria-label="Join room" onClick={() => setModal("join")}><Users size={16} /></button>
        <button className="profile-btn" onClick={() => setModal("account")}><span className="avatar">{session?.user.email?.slice(0, 2).toUpperCase() || "ZR"}</span><span>{session ? "ACCOUNT" : "SIGN IN"}</span><ChevronRight size={13} /></button>
      </div>
    </header>

    <section className="hero">
      <div><div className="eyebrow">REAL WORLD. NEW RULES.</div><h1>THE ZONE IS <span>YOURS.</span></h1><p>Step into your arena. Tag virtual rivals. Be the last one in the zone.</p></div>
      <div className="rank-chip"><Crown size={18} color="#73f7d4" /><div><small>YOUR RANK</small><strong>ROOKIE <span style={{ color: "#73f7d4" }}>I</span></strong></div></div>
    </section>

    <section className="content-grid">
      <div className="panel">
        <div className="panel-head"><div><div className="panel-title">YOUR ARENA</div><div className="subtle" style={{ marginTop: 3 }}>{locationLabel}</div></div><button className="secondary-btn" onClick={() => setModal("location")}><MapPin size={12} style={{ display: "inline", verticalAlign: "-2px", marginRight: 5 }} />SET LOCATION</button></div>
        <div className="map-wrap"><MapView center={coords} arenaCenter={arenaCenter ?? coords} radius={radius} safeRadius={matchId ? safeRadius : radius * 0.58} opponents={opponents} onSelectCenter={matchId ? undefined : point => { setArenaCenter(point); notify("Arena centre selected. It must remain within 2 km of your GPS position."); }} /></div>
        <div className="stats-row">
          <div className="stat"><span>ARENA RADIUS</span><strong>{radius}<em> m</em></strong></div>
          <div className="stat"><span>ROOM MEMBERS</span><strong>{roomId ? roomMembers : "—"}<em>{roomId ? " joined" : " no room"}</em></strong></div>
          <div className="stat"><span>ZONE STATUS</span><strong style={{ color: "#73f7d4" }}>{roomStatus === "active" ? "PHASE " + (zoneStage + 1) : "READY"}</strong></div>
        </div>
      </div>

      <div className="right-stack">
        <div className="panel">
          <div className="panel-head"><div><div className="panel-title">SELECT YOUR MODE</div><div className="subtle" style={{ marginTop: 3 }}>Choose how you enter the zone</div></div><Gamepad2 color="#73f7d4" size={19} /></div>
          <div className="mode-list">{modeInfo.map(item => { const Icon = item.icon; return <button key={item.id} className={`mode ${mode === item.id ? "active" : ""}`} onClick={() => setMode(item.id)}><span className="mode-icon"><Icon size={19} /></span><span><strong>{item.name}</strong><small>{item.desc}</small></span><span className="check">{mode === item.id ? <Check size={17} /> : <span className="subtle">{item.players}</span>}</span></button>; })}</div>
          <button className="primary-btn" onClick={() => { setRoomName("ZoneRush " + mode); setModal("match"); }}>ENTER THE ZONE <ArrowUpRight size={15} style={{ display: "inline", verticalAlign: "-3px", marginLeft: 6 }} /></button>
        </div>
        <div className="panel">
          <div className="panel-head"><div className="panel-title">TRAINING GROUNDS</div><span className="eyebrow" style={{ fontSize: 8 }}>ALWAYS OPEN</span></div>
          <div className="zone-info"><div className="zone-orb">∞</div><div><strong>NO PLAYERS? NO PROBLEM.</strong><p>Master your aim, learn the zone and sharpen your timing in solo practice.</p></div></div>
          <button className="primary-btn" style={{ background: "transparent", border: "1px solid rgba(115,247,212,.38)", color: "#9df8e1", boxShadow: "none" }} onClick={() => setModal("practice")}>START PRACTICE <ChevronRight size={14} style={{ display: "inline", verticalAlign: "-3px" }} /></button>
        </div>
      </div>
    </section>

    <section className="lower-grid">
      <div className="panel"><div className="panel-head"><div><div className="panel-title">QUICK ACCESS</div><div className="subtle" style={{ marginTop: 3 }}>Gear up before you drop in</div></div><Sparkles color="#73f7d4" size={17} /></div><div className="quick-actions">
        <button className="quick-card" onClick={() => setModal("location")}><Compass size={19} /><strong>FIND ARENA</strong><small>Use your GPS position</small></button>
        <button className="quick-card" onClick={() => { setRoomName("Private ZoneRush Room"); setModal("create"); }}><Users size={19} /><strong>CREATE ROOM</strong><small>Invite your crew</small></button>
        <button className="quick-card" onClick={openCamera}><Camera size={19} /><strong>CAMERA TEST</strong><small>Check device access</small></button>
      </div></div>
      <div className="panel"><div className="panel-head"><div><div className="panel-title">ZONE INTEL</div><div className="subtle" style={{ marginTop: 3 }}>Know the rules. Own the match.</div></div><Radio color="#73f7d4" size={18} /></div><div className="zone-info"><div className="zone-orb"><Activity size={25} /></div><div><strong>THE SAFE ZONE SHRINKS.</strong><p>Zone timing is calculated from the server match clock. The map shows a preview until a match is started.</p></div></div></div>
    </section>

    <footer className="footer"><span>© 2026 ZONERUSH • PLAY SMART. PLAY SAFE.</span><span>GPS + AR TAGGING EXPERIENCE <ShieldCheck size={11} style={{ display: "inline", verticalAlign: "-2px", marginLeft: 4 }} /></span></footer>

    {modal && <div className="modal-backdrop" onClick={() => modal === "camera" ? closeCamera() : setModal(null)}><div className="modal" onClick={event => event.stopPropagation()}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><div className="eyebrow">ZONERUSH // {modal.toUpperCase()}</div><button className="icon-btn" onClick={() => modal === "camera" ? closeCamera() : setModal(null)} aria-label="Close"><X size={16} /></button></div>

      {modal === "location" && <><h2>SET YOUR ARENA</h2><p>Use your device GPS to centre a real map arena. Location is requested only when you choose this action.</p><label className="subtle">ARENA RADIUS</label><select className="field" value={radius} onChange={event => setRadius(Number(event.target.value))}>{[100, 250, 500, 1000, 2000].map(value => <option key={value} value={value}>{value >= 1000 ? value / 1000 + " km" : value + " metres"}</option>)}</select><div className="modal-actions"><button className="secondary-btn" onClick={() => setModal(null)}>CANCEL</button><button className="primary-btn" style={{ margin: 0 }} onClick={getLocation}>USE MY LOCATION</button></div></>}

      {modal === "match" && <><h2>READY TO DROP IN?</h2><p>You selected <b style={{ color: "#73f7d4" }}>{mode}</b>. Create a room for your players. Room creation requires a signed-in account, GPS arena and configured Supabase project.</p><div className="stat"><span>ARENA</span><strong>{radius}m <em>radius</em></strong></div><div className="modal-actions"><button className="secondary-btn" onClick={() => setModal(null)}>BACK</button><button className="primary-btn" style={{ margin: 0 }} onClick={createRoom}>CREATE LOBBY</button></div></>}

      {(modal === "create" || modal === "join") && <><h2>{modal === "create" ? "CREATE A PRIVATE ROOM" : "JOIN A ROOM"}</h2><p>{modal === "create" ? "Create an invite-only room. Your room code will be shared with your squad." : "Enter the room code shared by your host."}</p>{modal === "create" ? <><label className="subtle">ROOM NAME</label><input className="field" value={roomName} onChange={event => setRoomName(event.target.value)} maxLength={48} /><label className="subtle">GAME MODE</label><select className="field" value={mode} onChange={event => setMode(event.target.value as Mode)}>{modeInfo.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></> : <><label className="subtle">ROOM CODE</label><input className="field" value={joinCode} onChange={event => setJoinCode(event.target.value.toUpperCase())} maxLength={6} placeholder="E.G. A1B2C3" /></>}<div className="modal-actions"><button className="secondary-btn" onClick={() => setModal(null)}>CANCEL</button><button className="primary-btn" style={{ margin: 0 }} onClick={modal === "create" ? createRoom : joinRoom}>{modal === "create" ? "CREATE ROOM" : "JOIN ROOM"}</button></div></>}

      {modal === "account" && <><h2>{session ? "ACCOUNT CONNECTED" : authMode === "signin" ? "WELCOME BACK" : "CREATE YOUR ACCOUNT"}</h2>{session ? <><p>Signed in as <b style={{ color: "#73f7d4" }}>{session.user.email}</b>.</p><div className="modal-actions"><button className="secondary-btn" onClick={() => setModal(null)}>CLOSE</button><button className="primary-btn" style={{ margin: 0 }} onClick={signOut}><LogOut size={14} style={{ display: "inline", verticalAlign: "-2px" }} /> SIGN OUT</button></div></> : <><p>Use your ZoneRush account to host rooms and join private matches.</p><label className="subtle">EMAIL ADDRESS</label><input className="field" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" /><label className="subtle">PASSWORD</label><input className="field" type="password" autoComplete={authMode === "signin" ? "current-password" : "new-password"} value={password} onChange={event => setPassword(event.target.value)} placeholder="At least 8 characters" />{authNotice && <p role="status" style={{ color: "#9df8e1" }}>{authNotice}</p>}<div className="modal-actions"><button className="secondary-btn" onClick={() => setAuthMode(authMode === "signin" ? "signup" : "signin")}>{authMode === "signin" ? "CREATE ACCOUNT" : "I HAVE AN ACCOUNT"}</button><button className="primary-btn" style={{ margin: 0 }} onClick={signIn}>{authMode === "signin" ? "SIGN IN" : "SIGN UP"}</button></div></>}</>}

      {modal === "room" && <><h2>{roomStatus === "active" ? "MATCH IS LIVE" : "YOUR ROOM IS READY"}</h2><p>Share this private room code with your squad. Only authenticated room members can see the room and its membership.</p><div className="room-code">{roomCode}<button className="secondary-btn" onClick={() => { void navigator.clipboard?.writeText(roomCode); notify("Room code copied."); }}><Copy size={13} /></button></div><div className="stat"><span>PLAYERS JOINED</span><strong>{roomMembers}<em> / room limit</em></strong></div>{matchId && <p>Match ID: <code>{matchId.slice(0, 8)}</code></p>}<div className="modal-actions"><button className="secondary-btn" onClick={() => setModal(null)}>CLOSE</button>{roomStatus === "waiting" && <button className="primary-btn" style={{ margin: 0 }} onClick={startMatch}>START MATCH</button>}</div><p className="subtle">A match requires at least two players. GPS updates and virtual tagging become available after the match starts.</p></>}

      {modal === "practice" && <><h2>TRAINING GROUNDS</h2><p>Practice is separate from live GPS matchmaking. A local virtual target lets you test the reticle, tag types and HP scoring without other players or GPS.</p><div className="stat"><span>TRAINING TARGET</span><strong>100 <em>HP · local simulation</em></strong></div><div className="modal-actions"><button className="secondary-btn" onClick={() => setModal(null)}>CLOSE</button><button className="primary-btn" style={{ margin: 0 }} onClick={() => { setPracticeMode(true); setPracticeHealth(100); setPracticeScore(0); void openCamera(); }}>START PRACTICE</button></div></>}

      {modal === "camera" && <><h2>{matchId ? "AR TAGGING VIEW" : practiceMode ? "PRACTICE VIEW" : "CAMERA CALIBRATION"}</h2><p>{matchId ? "Virtual targets are projected by GPS bearing and device compass. Select a consenting in-match avatar and submit a server-validated tag. No real-person body detection is used." : practiceMode ? "Local training target. Try the virtual tag markers and see its simulated health change. Nothing is sent to a server." : "Camera preview stays on this device. ZoneRush does not record or upload camera footage."}</p><div className="camera-preview ar-preview">{stream && <video id="camera-video" autoPlay playsInline muted style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />}{practiceMode && <div className="practice-target-marker"><span>TRAINING AVATAR</span><strong>{practiceHealth} HP</strong><i /></div>}{matchId && coords && deviceHeading !== null && opponents.map(target => { const bearing = bearingDegrees(coords, { lat: target.latitude, lng: target.longitude }); const relative = ((bearing - deviceHeading + 540) % 360) - 180; if (Math.abs(relative) > 55) return null; const left = Math.max(8, Math.min(92, 50 + (relative / 55) * 40)); return <button key={target.user_id} className={`ar-target-marker ${selectedTargetId === target.user_id ? "active" : ""}`} style={{ left: left + "%" }} onClick={() => setSelectedTargetId(target.user_id)}><span>{target.health} HP</span><b>{target.user_id.slice(0, 2).toUpperCase()}</b></button>; })}<div className="ar-crosshair"><span /><span /></div>{(matchId || practiceMode) && <div className="ar-target-badge">{practiceMode && !matchId ? "LOCAL TRAINING TARGET · " + practiceScore + " PRACTICE POINTS" : deviceHeading === null ? "COMPASS UNAVAILABLE · SELECT BELOW" : opponents.some(target => target.user_id === selectedTargetId) ? "VIRTUAL TARGET LOCKED" : "NO OPPONENT IN THIS MATCH"}</div>}</div>{matchId && <><div className="target-list">{opponents.map(target => { const distance = coords ? distanceMeters(coords, { lat: target.latitude, lng: target.longitude }) : null; return <button key={target.user_id} className={`target-choice ${selectedTargetId === target.user_id ? "selected" : ""}`} onClick={() => setSelectedTargetId(target.user_id)}><span className="target-avatar">{target.user_id.slice(0, 2).toUpperCase()}</span><span className="target-meta"><strong>PLAYER {target.user_id.slice(0, 5).toUpperCase()}</strong><small>{distance == null ? "DISTANCE UNKNOWN" : Math.round(distance) + "M AWAY"} · {target.health} HP</small></span><span className="target-health">{target.health}</span></button>; })}{opponents.length === 0 && <div className="subtle">No eligible opponent locations received yet. Both players must be in this active match and sharing a fresh GPS fix.</div>}</div><div className="tag-type-grid">{([{ label: "GENERAL · 5 HP", value: "general" }, { label: "LOWER · 10 HP", value: "lower" }, { label: "UPPER · 15 HP", value: "upper" }, { label: "HEAD MARKER · 25 HP", value: "head_marker" }] as const).map(tag => <button key={tag.value} className="tag-type" disabled={!selectedTargetId || tagging} onClick={() => selectedTargetId && void performVirtualTag(selectedTargetId, tag.value)}>{tagging ? "SENDING…" : tag.label}</button>)}</div></>}{(matchId || practiceMode) && <div className="tag-type-grid">{([{ label: "GENERAL · 5 HP", value: "general" }, { label: "LOWER · 10 HP", value: "lower" }, { label: "UPPER · 15 HP", value: "upper" }, { label: "HEAD MARKER · 25 HP", value: "head_marker" }] as const).map(tag => <button key={tag.value} className="tag-type" disabled={tagging || (matchId ? !selectedTargetId : practiceHealth === 0)} onClick={() => matchId ? (selectedTargetId && void performVirtualTag(selectedTargetId, tag.value)) : performPracticeTag(tag.value)}>{tagging ? "SENDING…" : tag.label}</button>)}</div>}{practiceMode && practiceHealth === 0 && <button className="secondary-btn" style={{ width: "100%", marginTop: 9 }} onClick={() => setPracticeHealth(100)}>RESET TRAINING TARGET</button>}<div className="modal-actions"><button className="secondary-btn" onClick={closeCamera}>CLOSE CAMERA</button>{!matchId && !practiceMode && <button className="primary-btn" style={{ margin: 0 }} onClick={() => notify("Camera preview is active. Start practice or a live match to use virtual tags.")}>CAMERA READY</button>}</div></>}
    </div></div>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </main>;
}
