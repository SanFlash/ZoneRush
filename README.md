# ZoneRush

A mobile-first GPS arena and AR-style virtual tagging game prototype.

## Stack
- Next.js App Router + React + TypeScript
- Tailwind CSS
- MapLibre-ready arena map (demo map currently uses a custom SVG/CSS view)
- Browser Geolocation and camera permission APIs
- Supabase-ready architecture (configure credentials before enabling multiplayer)

## Run locally
```bash
npm install
npm run dev
```

## Environment
Copy `.env.example` to `.env.local` and add your Supabase project values when backend integration is configured.

## Deployment
Import this repository into Vercel. Set the environment variables from `.env.example` and deploy.

## Current scope
The initial commit provides the responsive application shell, original branding, lobby, mode selection, practice flow and demo arena interactions. Live multiplayer, server-authoritative scoring, geofenced safety validation and persistent accounts require Supabase setup and backend implementation.
