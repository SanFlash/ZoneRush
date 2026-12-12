# ZoneRush

ZoneRush is a mobile-first GPS arena and non-violent AR-style virtual tagging game. This repository currently contains the responsive web app, MapLibre arena map, Supabase room/auth flows, and the initial database migration.

## Stack
- Next.js App Router, React and TypeScript
- Tailwind CSS and custom responsive UI
- MapLibre GL JS with the OpenFreeMap Liberty style
- Browser Geolocation and camera permission APIs
- Supabase Auth, PostgreSQL, RLS and Realtime
- Vercel frontend deployment

## Run locally

```bash
git clone https://github.com/SanFlash/ZoneRush.git
cd ZoneRush
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000.

## Configure Supabase

1. Create a Supabase project.
2. In Project Settings → API, copy the Project URL and publishable/anon key into `.env.local`.
3. In Supabase Authentication → Providers, enable Email authentication.
4. Apply `supabase/migrations/0001_zone_rush.sql` in the Supabase SQL Editor, or use the Supabase CLI:
   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push
   ```
5. Restart the Next.js dev server after editing environment variables.

Room creation and joining require a signed-in user. The host must acquire a GPS position before creating a room. Starting a match requires two complete teams: 2 players in Solo, 4 in Duo, 8 in Squad, or 10 in Team Clash.

## Implemented in this milestone

- Interactive MapLibre map with arena boundary and safe-zone overlays.
- Device location permission and map centering.
- Arena radius selector.
- Supabase email sign-up/sign-in.
- Private room creation and joining by room code.
- Room member count updates through Supabase Realtime.
- Host-only match start RPC.
- Server-clock-based zone radius progression (3-minute stages).
- GPS location updates only while a match is active; the arena centre stays fixed while the player's map marker follows their device.
- Server-side virtual tag RPC with membership, freshness, distance and cooldown checks.

## Important limitations

- The map's safe zone is currently a concentric preview; production gameplay needs safe-zone centre randomization and safe-area validation.
- The camera screen is a local viewfinder with virtual target markers projected from GPS bearing and device compass heading. It does not yet perform world-anchored AR avatar tracking or automatic hit-testing; no real-person body detection is used. If compass access is unavailable, users can still select targets from the list. Practice mode uses a local simulated target; it does not require multiplayer.
- Match location updates are stored in the database, but the UI does not yet render live opponent avatars or provide a complete tag interaction screen.
- GPS is not a safety guarantee and can be inaccurate or spoofed. Keep matches in permitted, controlled pedestrian areas; never play while driving or near roads, railways, restricted areas or strangers.
- OpenFreeMap is used as a no-key map style for development. Check its current service terms and capacity before a public production launch.
- Email confirmation settings depend on your Supabase project configuration.

## Deploy to Vercel

1. Push the repository to GitHub.
2. In Vercel, choose **Add New → Project** and import `SanFlash/ZoneRush`.
3. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to the Vercel project environment variables.
4. Deploy. Camera and Geolocation require HTTPS, which Vercel provides on its deployment domains.

## Scripts

- `npm run dev` — development server
- `npm run build` — production build
- `npm run start` — production server
- `npm run lint` — TypeScript check (`tsc --noEmit`)
