import { mapText } from '../config';
import React, { useEffect, useRef } from 'react';

export default function AthleteMap({
  athleteOrigin,
  providers = [],
  waypoints = [],
  selectedProviderId,
  onSelectProvider
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current || !window.L) return;

    if (!mapRef.current) {
      const center = athleteOrigin
        ? [athleteOrigin.lat, athleteOrigin.lng]
        : waypoints[0]
          ? [waypoints[0].lat, waypoints[0].lng]
          : [12.9757, 77.5929];

      mapRef.current = window.L.map(containerRef.current).setView(center, 13);
      window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(mapRef.current);
      layerGroupRef.current = window.L.layerGroup().addTo(mapRef.current);
    }

    const map = mapRef.current;
    const layers = layerGroupRef.current;
    layers.clearLayers();

    const bounds = [];

    if (Array.isArray(waypoints) && waypoints.length >= 2) {
      const latLngs = waypoints.map(wp => [wp.lat, wp.lng]);
      window.L.polyline(latLngs, {
        color: '#ff7a1a',
        weight: 5,
        opacity: 0.9,
        dashArray: '8, 6'
      }).addTo(layers);

      waypoints.forEach((wp, index) => {
        bounds.push([wp.lat, wp.lng]);
        const isEndpoint = index === 0 || index === waypoints.length - 1;
        const icon = window.L.divIcon({
          className: 'athlete-route-wp',
          html: `<div style="background:${index === 0 ? '#55d89a' : isEndpoint ? '#ff1744' : '#172436'};color:#fff;border:2px solid #fff;border-radius:12px;padding:2px 7px;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.45)">${index === 0 ? 'START' : index === waypoints.length - 1 ? 'FINISH' : `WP ${index}`}</div>`
        });
        window.L.marker([wp.lat, wp.lng], { icon })
          .addTo(layers)
          .bindPopup(`<b>${mapText(wp.label) || `Waypoint ${index + 1}`}</b>`);
      });
    } else if (athleteOrigin && Number.isFinite(athleteOrigin.lat) && Number.isFinite(athleteOrigin.lng)) {
      bounds.push([athleteOrigin.lat, athleteOrigin.lng]);
      const athleteIcon = window.L.divIcon({
        className: 'athlete-origin-pin',
        html: `<div style="background:#0091ff;color:#fff;border:2px solid #fff;border-radius:999px;padding:4px 10px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 2px 10px rgba(0,145,255,0.55)">🏃 YOU</div>`
      });
      window.L.marker([athleteOrigin.lat, athleteOrigin.lng], { icon: athleteIcon })
        .addTo(layers)
        .bindPopup('<b>Your Starting Location</b>');
    }

    providers.forEach(provider => {
      if (!Number.isFinite(provider.lat) || !Number.isFinite(provider.lng)) return;
      bounds.push([provider.lat, provider.lng]);
      const isSelected = provider.id === selectedProviderId;
      const badgeColor = provider.isMobile ? '#ff7a1a' : provider.openNow !== false ? '#55d89a' : '#888';
      const icon = window.L.divIcon({
        className: 'provider-map-pin',
        html: `<div style="background:${isSelected ? '#ff7a1a' : '#101b2a'};color:#fff;border:2px solid ${isSelected ? '#fff' : badgeColor};border-radius:16px;padding:4px 9px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.5)">${provider.isMobile ? '🚚' : '🥤'} ${mapText(provider.name.split(' ')[0])}</div>`
      });
      const marker = window.L.marker([provider.lat, provider.lng], { icon }).addTo(layers);
      const metricText = provider.detourMeters !== undefined
        ? `${provider.detourMeters}m detour • ${provider.routeProgressPct}% along route`
        : `${provider.distanceKm ?? ''} km away`;
      marker.bindPopup(`<b>${mapText(provider.name)}</b><br/>${mapText(provider.status)}<br/>${mapText(metricText)}`);
      if (onSelectProvider) {
        marker.on('click', () => onSelectProvider(provider));
      }
    });

    if (bounds.length === 1) {
      map.setView(bounds[0], 14);
    } else if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    }
  }, [athleteOrigin, providers, waypoints, selectedProviderId, onSelectProvider]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  if (!window.L) {
    return (
      <div className="athlete-map-fallback">
        <div>
          <strong>Interactive Map Preview</strong>
          <p>Showing {providers.length} providers{waypoints.length >= 2 ? ` across ${waypoints.length} route waypoints` : ''}.</p>
        </div>
      </div>
    );
  }

  return <div ref={containerRef} className="athlete-map-canvas" />;
}
