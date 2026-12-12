# ZoneRush

ZoneRush is a mobile-first GPS arena and non-violent virtual-tagging game built with Next.js, TypeScript, MapLibre and a local SQLite database. Supabase has been removed.

## Stack

- Next.js App Router, React and TypeScript
- MapLibre GL JS with the OpenFreeMap Liberty style
- Browser Geolocation, camera and device-orientation APIs
- SQLite via `better-sqlite3`
- Local email/password authentication with bcrypt password hashing
- HttpOnly cookie sessions
- Next.js Node.js API routes for rooms, matches, GPS updates and virtual tags

## Run locally

Requirements: Node.js 20.9+ and npm.

```bash
git clone https://github.com/SanFlash/ZoneRush.git
cd ZoneRush
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. The SQLite database is created automatically at `data/zonerush.sqlite` on first server request. No database server, Supabase account, API key or cloud database is required.

## Local database

The database schema is initialized automatically by `lib/db.ts`. It stores:

- User accounts and bcrypt password hashes
- Hashed session tokens and expiry times
- Game rooms, room codes and room memberships
- Matches, teams, health and elimination state
- Player GPS coordinates and timestamps
- Virtual-tag events and damage history

To choose a different database file, set `DATABASE_PATH` in `.env.local`, for example:

```env
DATABASE_PATH=./data/zonerush.sqlite
```

Back up the SQLite file regularly. To reset a local development database, stop the server and remove `data/zonerush.sqlite`; the schema and empty database will be recreated on the next request. This permanently deletes local accounts, rooms and match history.

## Multiplayer

Room creation and joining require a local account. The host must acquire a GPS position before creating a room. Starting a match requires two complete teams: 2 players in Solo, 4 in Duo, 8 in Squad, or 10 in Team Clash.

The app polls local API routes for room and match changes. GPS positions are sent only while a match is active. Virtual tags are validated server-side for match membership, opposing teams, fresh GPS coordinates, 35-metre range and cooldown.

## Deployment and persistence

**SQLite is intended to run on a persistent local disk.** The easiest supported setup is local development or a self-hosted Node.js server / VPS with a persistent volume.

Vercel's serverless filesystem is ephemeral and function instances may not share the same local file. Therefore, the current Vercel deployment is not a supported persistent multiplayer deployment with SQLite. Do not use it for real accounts or live matches. For public production hosting while keeping SQLite, deploy this Next.js app to a persistent Node.js host and mount a durable disk at the database path. Use HTTPS because browser camera and geolocation require a secure context.

## Safety and limitations

- The camera viewfinder uses GPS bearing and device compass heading to project virtual target markers. It is not world-anchored AR and does not detect real people.
- GPS can be inaccurate or spoofed and is not a safety guarantee. Play only in permitted, controlled pedestrian areas; never play while driving or near roads, railways, restricted areas or strangers.
- OpenFreeMap is used as a no-key map style for development. Check its current service terms and capacity before a public launch.
- The current game is a functional prototype; it still needs broader device testing, abuse prevention, operational monitoring and production hardening.

## Scripts

- `npm run dev` — development server
- `npm run build` — production build
- `npm run start` — production server
- `npm run lint` — TypeScript check (`tsc --noEmit`)
