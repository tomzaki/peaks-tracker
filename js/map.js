// Leaflet topographic map with peak markers and hover/click route highlighting
window.PeaksMap = (function () {
  let map = null;
  let routeLayers = {}; // hikeId -> L.GeoJSON layer
  let peakMarkers = {}; // peakId -> L.CircleMarker
  let selectedPeakId = null;

  function init() {
    if (map) return;
    map = L.map("map").setView([42.08, -74.38], 10);

    const topo = L.tileLayer(
      "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
      {
        maxZoom: 17,
        attribution: "Map data: © OpenStreetMap, SRTM | Style: © OpenTopoMap",
      }
    );
    const osm = L.tileLayer(
      "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        maxZoom: 19,
        attribution: "© OpenStreetMap contributors",
      }
    );

    topo.addTo(map);
    L.control.layers({ Topographic: topo, Street: osm }).addTo(map);
  }

  function render(peaks, hikes, onSelectPeak) {
    init();

    // Clear previous layers
    Object.values(routeLayers).forEach((l) => map.removeLayer(l));
    Object.values(peakMarkers).forEach((m) => map.removeLayer(m));
    routeLayers = {};
    peakMarkers = {};

    // Add GPX routes (dimmed by default)
    hikes.forEach((hike) => {
      if (!hike.simplified_geojson) return;
      const geo =
        typeof hike.simplified_geojson === "string"
          ? JSON.parse(hike.simplified_geojson)
          : hike.simplified_geojson;

      const layer = L.geoJSON(geo, {
        style: { color: "#64748b", weight: 2.5, opacity: 0.4 },
      }).addTo(map);
      routeLayers[hike.id] = layer;
    });

    // Add peak markers
    peaks.forEach((peak) => {
      const doneSummer = hikes.some((h) =>
        (h.peaks || []).some(
          (hp) => hp.peak_id === peak.id && hp.season === "summer" && hp.status === "reached"
        )
      );
      const doneWinter = hikes.some((h) =>
        (h.peaks || []).some(
          (hp) => hp.peak_id === peak.id && hp.season === "winter" && hp.status === "reached"
        )
      );

      let color = "#6b7280";
      if (doneSummer && doneWinter) color = "#1d4ed8";
      else if (doneSummer || doneWinter) color = "#2d6a4f";

      const marker = L.circleMarker([peak.lat, peak.lng], {
        radius: 7,
        fillColor: color,
        color: "#ffffff",
        weight: 2,
        fillOpacity: 0.9,
      }).addTo(map);

      marker.bindTooltip(`${peak.name} (${peak.elevation}')`);
      marker.on("mouseover", () => highlightRoutesForPeak(peak.id, hikes));
      marker.on("mouseout", () => {
        if (selectedPeakId) highlightRoutesForPeak(selectedPeakId, hikes);
        else resetRoutes();
      });
      marker.on("click", () => {
        selectedPeakId = peak.id;
        highlightRoutesForPeak(peak.id, hikes);
        if (onSelectPeak) onSelectPeak(peak);
      });

      peakMarkers[peak.id] = marker;
    });
  }

  function highlightRoutesForPeak(peakId, hikes) {
    const matchingIds = new Set(
      hikes
        .filter((h) => (h.peaks || []).some((hp) => hp.peak_id === peakId))
        .map((h) => h.id)
    );

    Object.entries(routeLayers).forEach(([id, layer]) => {
      if (matchingIds.has(id)) {
        layer.setStyle({ color: "#e11d48", weight: 4.5, opacity: 0.95 });
        layer.bringToFront();
      } else {
        layer.setStyle({ color: "#64748b", weight: 2, opacity: 0.15 });
      }
    });
  }

  function resetRoutes() {
    Object.values(routeLayers).forEach((layer) => {
      layer.setStyle({ color: "#64748b", weight: 2.5, opacity: 0.4 });
    });
  }

  function focusPeak(peak, hikes) {
    init();
    selectedPeakId = peak.id;
    map.setView([peak.lat, peak.lng], 12);
    highlightRoutesForPeak(peak.id, hikes);
  }

  function invalidate() {
    if (map) setTimeout(() => map.invalidateSize(), 50);
  }

  return { init, render, focusPeak, invalidate };
})();