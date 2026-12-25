export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function computeTravelMinutes(distanceKm: number): number {
  return Math.max(4, Math.round(distanceKm * 2.5));
}

export function computeDeliveryEtaMinutes(
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number,
  prepMinutes: number
): { distance_km: number; travel_minutes: number; eta_minutes: number } {
  const distanceKm = Math.round(haversineKm(userLat, userLng, restLat, restLng) * 100) / 100;
  const travelMinutes = computeTravelMinutes(distanceKm);
  return {
    distance_km: distanceKm,
    travel_minutes: travelMinutes,
    eta_minutes: prepMinutes + travelMinutes,
  };
}
