function toRadians(value) {
  return (value * Math.PI) / 180;
}

function distanceMeters(originLat, originLng, targetLat, targetLng) {
  const earthRadiusMeters = 6371000;
  const deltaLat = toRadians(targetLat - originLat);
  const deltaLng = toRadians(targetLng - originLng);
  const lat1 = toRadians(originLat);
  const lat2 = toRadians(targetLat);

  const haversine =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) * Math.sin(deltaLng / 2);

  return earthRadiusMeters * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function isWithinRadius(originLat, originLng, targetLat, targetLng, radiusMeters) {
  return distanceMeters(originLat, originLng, targetLat, targetLng) <= radiusMeters;
}

module.exports = {
  distanceMeters,
  isWithinRadius
};
