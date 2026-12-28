import streetTiles from './streetTiles';
import { mapText } from '../config';
import React, { useEffect, useMemo, useRef, useState } from 'react';

export default function RouteMap({
  origin,
  providers = [],
  stops = [],
  waypoints = [],
  matchedProviderIds = [],
  selectedProviderId,
  onSelectProvider,
  height = 360
}) {
  const mapRef = useRef(null);
  const leafletRef = useRef(null);
  const layerGroupRef = useRef(null);
  const [viewMode, setViewMode] = useState(typeof window !== 'undefined' && window.L ? 'leaflet' : 'corridor');

  // Compute SVG bounding box for all points (providers + waypoints + origin)
  const svgScene = useMemo(() => {
    const pts = [];
    const hasCoords = p => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng));
    if (hasCoords(origin)) pts.push(origin);
    waypoints.forEach(w => { if (hasCoords(w)) pts.push(w); });
    providers.forEach(p => { if (hasCoords(p)) pts.push(p); });
    stops.forEach(s => { if (hasCoords(s)) pts.push(s); });

    if (pts.length === 0) {
      return { project: () => ({ x: 250, y: 150 }) };
    }

    const lats = pts.map(p => Number(p.lat));
    const lngs = pts.map(p => Number(p.lng));
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);

    const padLat = Math.max((maxLat - minLat) * 0.18, 0.008);
    const padLng = Math.max((maxLng - minLng) * 0.18, 0.008);

    const lat0 = minLat - padLat;
    const lat1 = maxLat + padLat;
    const lng0 = minLng - padLng;
    const lng1 = maxLng + padLng;

    const W = 640;
    const H = 320;
    const project = (lat, lng) => ({
      x: ((Number(lng) - lng0) / Math.max(0.0001, lng1 - lng0)) * (W - 60) + 30,
      y: H - (((Number(lat) - lat0) / Math.max(0.0001, lat1 - lat0)) * (H - 56) + 28)
    });

    return { W, H, project };
  }, [origin, providers, stops, waypoints]);

  useEffect(() => {
    if (viewMode !== 'leaflet' || !window.L || !mapRef.current) return;

    if (!leafletRef.current) {
      const centerLat = origin?.lat || providers[0]?.lat || 12.9757;
      const centerLng = origin?.lng || providers[0]?.lng || 77.5929;
      const map = window.L.map(mapRef.current).setView([centerLat, centerLng], 12);
      const tiles = streetTiles(map);
      tiles.once('load', () => {
        if (leafletRef.current === map && !tiles.getContainer()?.querySelector('.leaflet-tile-loaded')) {
          setViewMode('corridor');
        }
      });
      leafletRef.current = map;
      layerGroupRef.current = window.L.layerGroup().addTo(map);
    }

    const map = leafletRef.current;
    const group = layerGroupRef.current;
    group.clearLayers();

    const bounds = [];

    if (waypoints.length >= 2) {
      const latlngs = waypoints.map(w => [w.lat, w.lng]);
      window.L.polyline(latlngs, {
        color: '#ff7a1a',
        weight: 5,
        opacity: 0.9,
        dashArray: '8, 6'
      }).addTo(group);
      latlngs.forEach(pt => bounds.push(pt));

      waypoints.forEach((w, idx) => {
        if (idx === 0 || idx === waypoints.length - 1) {
          const wpIcon = window.L.divIcon({
            className: 'route-wp-icon',
            html: `<div style="background:#101827;color:#fff;border:2px solid #ff7a1a;border-radius:12px;padding:2px 8px;font-size:11px;font-weight:700;white-space:nowrap;">${idx === 0 ? 'START' : 'FINISH'}</div>`
          });
          window.L.marker([w.lat, w.lng], { icon: wpIcon }).addTo(group).bindPopup(`<b>${mapText(w.name || w.label || 'Waypoint')}</b>`);
        }
      });
    }

    if (origin && Number.isFinite(origin.lat) && Number.isFinite(origin.lng)) {
      const userIcon = window.L.divIcon({
        className: 'user-pin-icon',
        html: `<div style="background:#0091ff;color:#fff;border:2px solid #fff;border-radius:50%;width:16px;height:16px;box-shadow:0 0 12px #0091ff;"></div>`
      });
      window.L.marker([origin.lat, origin.lng], { icon: userIcon })
        .addTo(group)
        .bindPopup('<b>Your Starting Location</b>');
      bounds.push([origin.lat, origin.lng]);
    }

    providers.forEach(p => {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return;
      const isMatched = matchedProviderIds.includes(p.id);
      const isSelected = selectedProviderId === p.id;
      const bg = isSelected ? '#55d89a' : isMatched ? '#ff7a1a' : '#172436';
      const border = isSelected ? '#ffffff' : isMatched ? '#55d89a' : '#556980';
      const typeStr = String(p.type || '');
      const nameStr = String(p.name || 'Hub');
      const icon = window.L.divIcon({
        className: 'provider-pin-icon',
        html: `<div style="background:${bg};color:${isSelected ? '#08111f' : '#fff'};border:2px solid ${border};border-radius:16px;padding:4px 9px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.45);">${typeStr.includes('Truck') ? '🚚' : typeStr.includes('Van') ? '🚐' : '📍'} ${mapText(nameStr.split(' ')[0])}</div>`
      });
      const marker = window.L.marker([p.lat, p.lng], { icon }).addTo(group);
      marker.bindPopup(`<b>${mapText(nameStr)}</b><br/>${mapText(p.activeStopName || '')}<br/>Status: ${mapText(p.status || '')}`);
      marker.on('click', () => onSelectProvider && onSelectProvider(p));
      bounds.push([p.lat, p.lng]);
    });

    if (bounds.length >= 2) {
      map.fitBounds(bounds, { padding: [35, 35], maxZoom: 14 });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 13);
    }
  }, [viewMode, origin, providers, waypoints, matchedProviderIds, selectedProviderId, onSelectProvider]);

  useEffect(() => {
    return () => {
      if (leafletRef.current) {
        leafletRef.current.remove();
        leafletRef.current = null;
      }
    };
  }, [viewMode]);

  const polylinePoints = waypoints
    .map(w => {
      const p = svgScene.project(w.lat, w.lng);
      return `${p.x},${p.y}`;
    })
    .join(' ');

  return (
    <div style={{ position: 'relative', isolation: 'isolate', borderRadius: 'var(--radius)', overflow: 'hidden', border: '1px solid var(--border)', background: '#0b1524' }}>
      <div style={{
        position: 'absolute',
        top: 10,
        right: 10,
        zIndex: 500,
        display: 'flex',
        gap: 6,
        background: 'rgba(16, 27, 42, 0.9)',
        padding: 4,
        borderRadius: 8,
        border: '1px solid var(--border)'
      }}>
        {window.L && (
          <button
            type="button"
            className={`btn btn-sm ${viewMode === 'leaflet' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setViewMode('leaflet')}
            style={{ padding: '4px 10px', fontSize: '0.72rem' }}
          >
            Street Map
          </button>
        )}
        <button
          type="button"
          className={`btn btn-sm ${viewMode === 'corridor' ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setViewMode('corridor')}
          style={{ padding: '4px 10px', fontSize: '0.72rem' }}
        >
          Corridor View
        </button>
      </div>

      {viewMode === 'leaflet' ? (
        <div ref={mapRef} style={{ width: '100%', height: `${height}px` }} />
      ) : (
        <svg viewBox={`0 0 ${svgScene.W || 640} ${svgScene.H || 320}`} style={{ width: '100%', height: `${height}px`, display: 'block', background: 'radial-gradient(circle at 50% 45%, #132338 0%, #08111f 100%)' }}>
          <defs>
            <pattern id="gridPattern" width="32" height="32" patternUnits="userSpaceOnUse">
              <path d="M 32 0 L 0 0 0 32" fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#gridPattern)" />

          {waypoints.length >= 2 && (
            <>
              <polyline
                fill="none"
                stroke="rgba(255, 122, 26, 0.25)"
                strokeWidth="12"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={polylinePoints}
              />
              <polyline
                fill="none"
                stroke="#ff7a1a"
                strokeWidth="3.5"
                strokeDasharray="7 5"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={polylinePoints}
              />
              {waypoints.map((w, idx) => {
                const pt = svgScene.project(w.lat, w.lng);
                const wpLabel = String(w.name || w.label || `Stop ${idx + 1}`);
                return (
                  <g key={`${mapText(wpLabel)}-${idx}`}>
                    <circle cx={pt.x} cy={pt.y} r={idx === 0 || idx === waypoints.length - 1 ? 6 : 4} fill="#08111f" stroke="#ff7a1a" strokeWidth="2.5" />
                    {(idx === 0 || idx === waypoints.length - 1) && (
                      <text x={pt.x + 9} y={pt.y + 4} fill="#c9d6e4" fontSize="10" fontFamily="Space Mono, monospace">
                        {idx === 0 ? `START: ${wpLabel.split(' ')[0]}` : `END: ${wpLabel.split(' ')[0]}`}
                      </text>
                    )}
                  </g>
                );
              })}
            </>
          )}

          {origin && Number.isFinite(origin.lat) && Number.isFinite(origin.lng) && (() => {
            const pt = svgScene.project(origin.lat, origin.lng);
            return (
              <g>
                <circle cx={pt.x} cy={pt.y} r="14" fill="rgba(0, 145, 255, 0.18)" />
                <circle cx={pt.x} cy={pt.y} r="6" fill="#0091ff" stroke="#ffffff" strokeWidth="2" />
                <text x={pt.x + 10} y={pt.y - 8} fill="#7cc4ff" fontSize="10" fontFamily="Space Mono, monospace">YOU</text>
              </g>
            );
          })()}

          {providers.map(p => {
            const pt = svgScene.project(p.lat, p.lng);
            const isMatched = matchedProviderIds.includes(p.id);
            const isSelected = selectedProviderId === p.id;
            const color = isSelected ? '#55d89a' : isMatched ? '#ff7a1a' : '#7b8ea3';
            return (
              <g key={p.id} style={{ cursor: 'pointer' }} onClick={() => onSelectProvider && onSelectProvider(p)}>
                {isMatched && <circle cx={pt.x} cy={pt.y} r="16" fill="rgba(255, 122, 26, 0.16)" />}
                <circle cx={pt.x} cy={pt.y} r="8" fill={color} stroke="#ffffff" strokeWidth="2" />
                <text x={pt.x + 11} y={pt.y + 4} fill={isMatched ? '#ffffff' : '#9eb0c4'} fontSize="10.5" fontWeight={isMatched ? 'bold' : 'normal'} fontFamily="DM Sans, sans-serif">
                  {p.name.replace('RefuelHub ', '')} {p.detourKm !== undefined ? `(${p.detourKm}km)` : p.distanceKm !== undefined ? `(${p.distanceKm}km)` : ''}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
