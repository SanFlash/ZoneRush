"use client";

import { useEffect, useRef } from "react";
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap } from "maplibre-gl";

type Coordinates = { lat: number; lng: number } | null;
type MapOpponent = { user_id: string; latitude: number; longitude: number; health: number };
type Props = { center: Coordinates; arenaCenter?: Coordinates; radius: number; safeRadius?: number; opponents?: MapOpponent[]; onSelectCenter?: (point: { lat: number; lng: number }) => void };

function circleFeature(lng: number, lat: number, radiusMeters: number) {
  const points: [number, number][] = [];
  const earthRadius = 6371008.8;
  const angularDistance = radiusMeters / earthRadius;
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lng * Math.PI) / 180;

  for (let bearing = 0; bearing <= 360; bearing += 5) {
    const brng = (bearing * Math.PI) / 180;
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(angularDistance) +
      Math.cos(lat1) * Math.sin(angularDistance) * Math.cos(brng)
    );
    const lon2 = lon1 + Math.atan2(
      Math.sin(brng) * Math.sin(angularDistance) * Math.cos(lat1),
      Math.cos(angularDistance) - Math.sin(lat1) * Math.sin(lat2)
    );
    points.push([(lon2 * 180) / Math.PI, (lat2 * 180) / Math.PI]);
  }

  return {
    type: "Feature" as const,
    properties: {},
    geometry: { type: "Polygon" as const, coordinates: [points] }
  };
}

export default function MapView({ center, arenaCenter, radius, safeRadius, opponents = [], onSelectCenter }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const hasCenteredOnUser = useRef(false);
  const centerRef = useRef(center);
  const arenaCenterRef = useRef(arenaCenter);
  const radiusRef = useRef(radius);
  const safeRadiusRef = useRef(safeRadius);
  const opponentsRef = useRef(opponents);
  const onSelectCenterRef = useRef(onSelectCenter);
  centerRef.current = center;
  arenaCenterRef.current = arenaCenter;
  radiusRef.current = radius;
  safeRadiusRef.current = safeRadius;
  opponentsRef.current = opponents;
  onSelectCenterRef.current = onSelectCenter;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [(center ?? arenaCenter)?.lng ?? 78.9629, (center ?? arenaCenter)?.lat ?? 20.5937],
      zoom: (center ?? arenaCenter) ? 15 : 4,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");
    map.on("click", event => {
      onSelectCenterRef.current?.({ lat: event.lngLat.lat, lng: event.lngLat.lng });
    });
    map.on("load", () => {
      const currentCenter = centerRef.current;
      const currentArenaCenter = arenaCenterRef.current;
      const currentRadius = radiusRef.current;
      const currentSafeRadius = safeRadiusRef.current;
      const zoneCenter = currentArenaCenter ?? currentCenter;
      const lng = zoneCenter?.lng ?? 78.9629;
      const lat = zoneCenter?.lat ?? 20.5937;
      map.addSource("arena-area", {
        type: "geojson",
        data: circleFeature(lng, lat, currentRadius)
      });
      map.addLayer({
        id: "arena-fill",
        type: "fill",
        source: "arena-area",
        paint: { "fill-color": "#73f7d4", "fill-opacity": 0.08 }
      });
      map.addLayer({
        id: "arena-outline",
        type: "line",
        source: "arena-area",
        paint: { "line-color": "#73f7d4", "line-width": 2, "line-dasharray": [2, 2] }
      });

      map.addSource("safe-area", {
        type: "geojson",
        data: circleFeature(lng, lat, currentSafeRadius ?? currentRadius * 0.58)
      });
      map.addLayer({
        id: "safe-fill",
        type: "fill",
        source: "safe-area",
        paint: { "fill-color": "#73f7d4", "fill-opacity": 0.13 }
      });
      map.addLayer({
        id: "safe-outline",
        type: "line",
        source: "safe-area",
        paint: { "line-color": "#b2ffe9", "line-width": 2.5 }
      });

      map.addSource("player-position", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: currentCenter ? [{
            type: "Feature",
            properties: { label: "YOU" },
            geometry: { type: "Point", coordinates: [currentCenter.lng, currentCenter.lat] }
          }] : []
        }
      });
      map.addSource("arena-center-point", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: currentArenaCenter ? [{
            type: "Feature" as const,
            properties: { label: "ARENA CENTRE" },
            geometry: { type: "Point" as const, coordinates: [currentArenaCenter.lng, currentArenaCenter.lat] }
          }] : []
        }
      });
      map.addLayer({
        id: "arena-center-dot",
        type: "circle",
        source: "arena-center-point",
        paint: {
          "circle-radius": 5,
          "circle-color": "#f7c66b",
          "circle-stroke-color": "#fff2d2",
          "circle-stroke-width": 1.5
        }
      });
      map.addSource("opponent-positions", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: opponentsRef.current.map(opponent => ({
            type: "Feature" as const,
            properties: { user_id: opponent.user_id, health: opponent.health },
            geometry: { type: "Point" as const, coordinates: [opponent.longitude, opponent.latitude] }
          }))
        }
      });
      map.addLayer({
        id: "opponent-dots",
        type: "circle",
        source: "opponent-positions",
        paint: {
          "circle-radius": 6,
          "circle-color": "#9a8cff",
          "circle-stroke-color": "#f0edff",
          "circle-stroke-width": 1.5
        }
      });
      map.addLayer({
        id: "player-dot",
        type: "circle",
        source: "player-position",
        paint: {
          "circle-radius": 8,
          "circle-color": "#73f7d4",
          "circle-stroke-color": "#e7fff8",
          "circle-stroke-width": 2,
          "circle-blur": 0.12
        }
      });
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // Map instance is intentionally created once; later changes update its GeoJSON sources.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const zoneCenter = arenaCenter ?? center;
    const lng = zoneCenter?.lng ?? 78.9629;
    const lat = zoneCenter?.lat ?? 20.5937;
    const arena = map.getSource("arena-area") as GeoJSONSource | undefined;
    const safe = map.getSource("safe-area") as GeoJSONSource | undefined;
    const player = map.getSource("player-position") as GeoJSONSource | undefined;
    const opponentSource = map.getSource("opponent-positions") as GeoJSONSource | undefined;
    const arenaCenterSource = map.getSource("arena-center-point") as GeoJSONSource | undefined;
    arena?.setData(circleFeature(lng, lat, radius));
    safe?.setData(circleFeature(lng, lat, safeRadius ?? radius * 0.58));
    arenaCenterSource?.setData({
      type: "FeatureCollection",
      features: arenaCenter ? [{
        type: "Feature" as const,
        properties: { label: "ARENA CENTRE" },
        geometry: { type: "Point" as const, coordinates: [arenaCenter.lng, arenaCenter.lat] }
      }] : []
    });
    opponentSource?.setData({
      type: "FeatureCollection",
      features: opponents.map(opponent => ({
        type: "Feature" as const,
        properties: { user_id: opponent.user_id, health: opponent.health },
        geometry: { type: "Point" as const, coordinates: [opponent.longitude, opponent.latitude] }
      }))
    });
    player?.setData({
      type: "FeatureCollection",
      features: center ? [{
        type: "Feature",
        properties: { label: "YOU" },
        geometry: { type: "Point", coordinates: [center.lng, center.lat] }
      }] : []
    });
    if (center && !hasCenteredOnUser.current) {
      map.flyTo({ center: [center.lng, center.lat], zoom: 15, duration: 1200 });
      hasCenteredOnUser.current = true;
    } else if (center) {
      map.easeTo({ center: [center.lng, center.lat], duration: 500 });
    }
  }, [center, arenaCenter, radius, safeRadius, opponents]);

  return (
    <div className="maplibre-frame">
      <div ref={containerRef} className="maplibre-canvas" aria-label="Interactive ZoneRush arena map" />
      <div className="map-hint">{onSelectCenter ? (center ? "TAP MAP TO MOVE ARENA CENTRE · GPS MARKER = YOU" : "SET GPS LOCATION TO PLACE YOUR ARENA") : "MATCH LIVE · ARENA CENTRE LOCKED"}</div>
      <div className="map-legend">
        <span><i className="legend-dot you" /> YOU</span>
        <span><i className="legend-dot safe" /> SAFE ZONE</span>
        <span><i className="legend-line" /> ARENA LIMIT</span>
      </div>
    </div>
  );
}
