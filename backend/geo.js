const EARTH_RADIUS_KM = 6371;

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((EARTH_RADIUS_KM * c).toFixed(3));
}

function pointToSegmentDistanceKm(point, segStart, segEnd) {
  const refLat = (segStart.lat + segEnd.lat) / 2;
  const kx = 111.32 * Math.cos(toRadians(refLat));
  const ky = 110.574;

  const ax = segStart.lng * kx;
  const ay = segStart.lat * ky;
  const bx = segEnd.lng * kx;
  const by = segEnd.lat * ky;
  const px = point.lng * kx;
  const py = point.lat * ky;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  let t = 0;
  if (lenSq > 0) {
    t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  }

  const projX = ax + t * dx;
  const projY = ay + t * dy;
  const projLat = projY / ky;
  const projLng = projX / kx;
  const distanceKm = haversineKm(point.lat, point.lng, projLat, projLng);

  return {
    distanceKm,
    t,
    closestPoint: { lat: Number(projLat.toFixed(6)), lng: Number(projLng.toFixed(6)) }
  };
}

function computeRouteLengthKm(waypoints) {
  if (!Array.isArray(waypoints) || waypoints.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    total += haversineKm(waypoints[i].lat, waypoints[i].lng, waypoints[i + 1].lat, waypoints[i + 1].lng);
  }
  return Number(total.toFixed(2));
}

function addMinutesToTimeLabel(timeLabel, minutesToAdd) {
  const match = String(timeLabel || '06:00 AM').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return timeLabel || '06:30 AM';
  let hours = Number(match[1]);
  const mins = Number(match[2]);
  const period = match[3] ? match[3].toUpperCase() : null;
  if (period === 'PM' && hours !== 12) hours += 12;
  if (period === 'AM' && hours === 12) hours = 0;

  const totalMinutes = (hours * 60 + mins + Math.round(minutesToAdd)) % (24 * 60);
  const outHours24 = Math.floor(totalMinutes / 60);
  const outMins = totalMinutes % 60;
  const outPeriod = outHours24 >= 12 ? 'PM' : 'AM';
  const outHours12 = outHours24 % 12 === 0 ? 12 : outHours24 % 12;
  return `${String(outHours12).padStart(2, '0')}:${String(outMins).padStart(2, '0')} ${outPeriod}`;
}

function isProviderOpen(provider) {
  return ['Serving', 'Open', 'In Transit'].includes(provider?.status);
}

function findNearbyProviders(providers, menuItems, { lat, lng, radiusKm = 10, category = '', onlyOpen = false }) {
  const originLat = Number(lat);
  const originLng = Number(lng);
  if (!Number.isFinite(originLat) || !Number.isFinite(originLng)) {
    throw new Error('Valid latitude and longitude are required');
  }

  const enriched = (providers || []).map(provider => {
    const distanceKm = Number(haversineKm(originLat, originLng, provider.lat, provider.lng).toFixed(2));
    const providerMenu = (menuItems || []).filter(
      item => item.available !== false && (item.stock === undefined || item.stock > 0) &&
        (!Array.isArray(item.providerIds) || item.providerIds.includes(provider.id))
    );
    const matchingCategoryCount = category
      ? providerMenu.filter(item => item.nutritionCategory === category || item.category === category).length
      : providerMenu.length;

    return {
      ...provider,
      distanceKm,
      distanceMeters: Math.round(distanceKm * 1000),
      walkEtaMin: Math.max(1, Math.round(distanceKm * 12)),
      runEtaMin: Math.max(1, Math.round(distanceKm * 5.5)),
      openNow: isProviderOpen(provider),
      availableItemsCount: providerMenu.length,
      matchingCategoryCount,
      sampleItems: providerMenu.slice(0, 3).map(item => ({
        id: item.id,
        name: item.name,
        price: item.price,
        protein: item.protein,
        nutritionCategory: item.nutritionCategory
      }))
    };
  });

  return enriched
    .filter(p => p.distanceKm <= radiusKm)
    .filter(p => (onlyOpen ? p.openNow : true))
    .filter(p => (category ? p.matchingCategoryCount > 0 : true))
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

function matchProvidersAlongRoute(providers, menuItems, options = {}) {
  const waypoints = Array.isArray(options.waypoints) ? options.waypoints : [];
  if (waypoints.length < 2) {
    throw new Error('At least 2 route waypoints are required for route matching');
  }

  const maxDetourKm = Number.isFinite(Number(options.maxDetourKm)) ? Number(options.maxDetourKm) : 2.0;
  const paceMinPerKm = Number.isFinite(Number(options.paceMinPerKm)) ? Number(options.paceMinPerKm) : 5.5;
  const startTime = options.startTime || '06:00 AM';
  const nutritionGoal = String(options.nutritionGoal || '').trim();

  const segmentLengths = [];
  let totalRouteKm = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const segLen = haversineKm(waypoints[i].lat, waypoints[i].lng, waypoints[i + 1].lat, waypoints[i + 1].lng);
    segmentLengths.push(segLen);
    totalRouteKm += segLen;
  }
  totalRouteKm = Number(Math.max(0.1, totalRouteKm).toFixed(2));

  const evaluated = (providers || []).map(provider => {
    let best = { distanceKm: Infinity, t: 0, segmentIndex: 0, closestPoint: null };
    let cumulativeBefore = 0;
    let bestCumulativeKm = 0;

    for (let i = 0; i < waypoints.length - 1; i++) {
      const projection = pointToSegmentDistanceKm(provider, waypoints[i], waypoints[i + 1]);
      if (projection.distanceKm < best.distanceKm) {
        best = { ...projection, segmentIndex: i };
        bestCumulativeKm = cumulativeBefore + projection.t * segmentLengths[i];
      }
      cumulativeBefore += segmentLengths[i];
    }

    const detourKm = Number(best.distanceKm.toFixed(2));
    const detourMeters = Math.round(best.distanceKm * 1000);
    const routeProgressPct = Math.min(100, Math.max(0, Math.round((bestCumulativeKm / totalRouteKm) * 100)));
    const distanceAlongRouteKm = Number(bestCumulativeKm.toFixed(2));
    const arrivalMinutes = bestCumulativeKm * paceMinPerKm;
    const estimatedArrivalTime = addMinutesToTimeLabel(startTime, arrivalMinutes);

    const providerMenu = (menuItems || []).filter(
      item => item.available !== false && (item.stock === undefined || item.stock > 0) &&
        (!Array.isArray(item.providerIds) || item.providerIds.includes(provider.id))
    );

    const recommendedItems = nutritionGoal
      ? providerMenu.filter(item => item.nutritionCategory === nutritionGoal)
      : providerMenu;

    const withinCorridor = detourKm <= maxDetourKm;
    const openBonus = isProviderOpen(provider) ? 20 : -25;
    const goalBonus = nutritionGoal && recommendedItems.length > 0 ? 15 : 0;
    const detourPenalty = Math.min(60, detourKm * 22);
    const matchScore = Math.max(10, Math.min(99, Math.round(75 + openBonus + goalBonus - detourPenalty)));

    return {
      ...provider,
      detourKm,
      detourMeters,
      withinCorridor,
      routeProgressPct,
      distanceAlongRouteKm,
      estimatedArrivalTime,
      closestPointOnRoute: best.closestPoint,
      openNow: isProviderOpen(provider),
      matchScore,
      availableItemsCount: providerMenu.length,
      recommendedItems: (recommendedItems.length > 0 ? recommendedItems : providerMenu).slice(0, 3)
    };
  });

  const matched = evaluated
    .filter(p => p.withinCorridor)
    .sort((a, b) => {
      if (b.openNow !== a.openNow) return b.openNow ? 1 : -1;
      if (Math.abs(a.detourKm - b.detourKm) > 0.25) return a.detourKm - b.detourKm;
      return b.matchScore - a.matchScore;
    });

  const fallbackAlternatives = evaluated
    .filter(p => !p.withinCorridor)
    .sort((a, b) => a.detourKm - b.detourKm)
    .slice(0, 2);

  return {
    totalRouteKm,
    estimatedDurationMin: Math.round(totalRouteKm * paceMinPerKm),
    maxDetourKm,
    waypoints,
    matchedProviders: matched,
    alternativeProviders: fallbackAlternatives
  };
}

module.exports = {
  haversineKm,
  pointToSegmentDistanceKm,
  computeRouteLengthKm,
  findNearbyProviders,
  matchProvidersAlongRoute,
  addMinutesToTimeLabel
};
