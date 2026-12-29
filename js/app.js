// Catskill 3500 Peaks seed list (IDs match D1 peaks table)
const PEAKS = [
  { id: 1, name: "Slide", elevation: 4180, lat: 41.9993, lng: -74.3863, is_winter_four: 1 },
  { id: 2, name: "Hunter", elevation: 4040, lat: 42.1782, lng: -74.2307, is_winter_four: 0 },
  { id: 3, name: "Black Dome", elevation: 3980, lat: 42.2734, lng: -74.1229, is_winter_four: 0 },
  { id: 4, name: "Blackhead", elevation: 3940, lat: 42.2695, lng: -74.1046, is_winter_four: 1 },
  { id: 5, name: "Thomas Cole", elevation: 3940, lat: 42.2706, lng: -74.1399, is_winter_four: 0 },
  { id: 6, name: "West Kill", elevation: 3880, lat: 42.1862, lng: -74.2943, is_winter_four: 0 },
  { id: 7, name: "Graham", elevation: 3868, lat: 42.0254, lng: -74.5318, is_winter_four: 0 },
  { id: 8, name: "Cornell", elevation: 3860, lat: 42.0034, lng: -74.3621, is_winter_four: 0 },
  { id: 9, name: "Table", elevation: 3847, lat: 41.9615, lng: -74.4071, is_winter_four: 0 },
  { id: 10, name: "Peekamoose", elevation: 3843, lat: 41.9548, lng: -74.3982, is_winter_four: 0 },
  { id: 11, name: "Plateau", elevation: 3840, lat: 42.1387, lng: -74.1782, is_winter_four: 0 },
  { id: 12, name: "Sugarloaf", elevation: 3800, lat: 42.1326, lng: -74.1471, is_winter_four: 0 },
  { id: 13, name: "Wittenberg", elevation: 3780, lat: 42.0056, lng: -74.3518, is_winter_four: 0 },
  { id: 14, name: "Southwest Hunter", elevation: 3740, lat: 42.1645, lng: -74.2529, is_winter_four: 0 },
  { id: 15, name: "Lone", elevation: 3721, lat: 41.9693, lng: -74.4171, is_winter_four: 0 },
  { id: 16, name: "Balsam Lake", elevation: 3723, lat: 42.0445, lng: -74.5946, is_winter_four: 0 },
  { id: 17, name: "Panther", elevation: 3720, lat: 42.0565, lng: -74.3949, is_winter_four: 1 },
  { id: 18, name: "Big Indian", elevation: 3700, lat: 42.0126, lng: -74.4557, is_winter_four: 0 },
  { id: 19, name: "Friday", elevation: 3694, lat: 41.9815, lng: -74.3618, is_winter_four: 0 },
  { id: 20, name: "Rusk", elevation: 3680, lat: 42.2015, lng: -74.2735, is_winter_four: 0 },
  { id: 21, name: "Kaaterskill High Peak", elevation: 3655, lat: 42.1618, lng: -74.0807, is_winter_four: 0 },
  { id: 22, name: "Twin", elevation: 3640, lat: 42.1268, lng: -74.1296, is_winter_four: 0 },
  { id: 23, name: "Balsam Cap", elevation: 3623, lat: 41.9762, lng: -74.3718, is_winter_four: 0 },
  { id: 24, name: "Fir", elevation: 3620, lat: 42.0195, lng: -74.4329, is_winter_four: 0 },
  { id: 25, name: "North Dome", elevation: 3610, lat: 42.1726, lng: -74.3318, is_winter_four: 0 },
  { id: 26, name: "Balsam", elevation: 3600, lat: 42.0948, lng: -74.4879, is_winter_four: 1 },
  { id: 27, name: "Bearpen", elevation: 3600, lat: 42.2615, lng: -74.4846, is_winter_four: 0 },
  { id: 28, name: "Eagle", elevation: 3600, lat: 42.0676, lng: -74.5135, is_winter_four: 0 },
  { id: 29, name: "Indian Head", elevation: 3573, lat: 42.1187, lng: -74.1135, is_winter_four: 0 },
  { id: 30, name: "Sherrill", elevation: 3540, lat: 42.1676, lng: -74.3468, is_winter_four: 0 },
  { id: 31, name: "Vly", elevation: 3529, lat: 42.2448, lng: -74.4479, is_winter_four: 0 },
  { id: 32, name: "Windham High Peak", elevation: 3524, lat: 42.3137, lng: -74.1424, is_winter_four: 0 },
  { id: 33, name: "Halcott", elevation: 3520, lat: 42.1965, lng: -74.4357, is_winter_four: 0 },
  { id: 34, name: "Rocky", elevation: 3508, lat: 41.9648, lng: -74.3968, is_winter_four: 0 },
  { id: 35, name: "Doubletop", elevation: 3860, lat: 42.0254, lng: -74.4996, is_winter_four: 0 },
];

let hikes = [];

async function initApp() {
  bindEvents();
  try {
    hikes = await window.PeaksAPI.loadHikes();
  } catch (err) {
    console.error("Failed to load hikes:", err);
    hikes = [];
  }
  renderAll();
}

function renderAll() {
  renderSummary();
  renderPeaksTable();
  renderHikesList();
  window.PeaksMap.render(PEAKS, hikes, showPeakInSidebar);
}

function renderSummary() {
  const summerDone = new Set();
  const winterDone = new Set();
  hikes.forEach((h) =>
    (h.peaks || []).forEach((hp) => {
      if (hp.status === "reached") {
        if (hp.season === "summer") summerDone.add(hp.peak_id);
        if (hp.season === "winter") winterDone.add(hp.peak_id);
      }
    })
  );
  document.getElementById("progress-summary").textContent =
    `Summer: ${summerDone.size}/${PEAKS.length} · Winter: ${winterDone.size}/${PEAKS.length} · Total Hikes: ${hikes.length}`;
}

function renderPeaksTable() {
  const tbody = document.getElementById("peaks-tbody");
  const query = document.getElementById("peak-search").value.toLowerCase();
  const seasonFilter = document.getElementById("peak-season-filter").value;
  const statusFilter = document.getElementById("peak-status-filter").value;

  const rows = [];
  PEAKS.forEach((peak) => {
    if (query && !peak.name.toLowerCase().includes(query)) return;
    if (statusFilter === "winter4" && !peak.is_winter_four) return;

    ["summer", "winter"].forEach((season) => {
      if (seasonFilter !== "all" && seasonFilter !== season) return;
      const attempts = hikes.filter((h) =>
        (h.peaks || []).some((hp) => hp.peak_id === peak.id && hp.season === season)
      );
      const completed = attempts.some((h) =>
        (h.peaks || []).some(
          (hp) => hp.peak_id === peak.id && hp.season === season && hp.status === "reached"
        )
      );
      if (statusFilter === "completed" && !completed) return;
      if (statusFilter === "remaining" && completed) return;

      rows.push({ peak, season, completed, attemptCount: attempts.length });
    });
  });

  tbody.innerHTML = rows
    .map(
      ({ peak, season, completed, attemptCount }) => `
      <tr>
        <td><strong>${peak.name}</strong> ${peak.is_winter_four ? '<span class="badge winter">W4</span>' : ""}</td>
        <td>${peak.elevation.toLocaleString()} ft</td>
        <td><span class="badge ${season}">${season}</span></td>
        <td><span class="badge ${completed ? "done" : "remaining"}">${completed ? "Completed" : "Remaining"}</span></td>
        <td>${attemptCount}</td>
        <td>
          <button class="btn small" onclick="jumpToMap(${peak.id})">Map</button>
        </td>
      </tr>`
    )
    .join("");
}

function renderHikesList() {
  const container = document.getElementById("hikes-list");
  if (hikes.length === 0) {
    container.innerHTML = `<div class="card"><p class="muted">No hikes logged yet. Click <strong>+ Log Hike</strong> to add your first trip.</p></div>`;
    return;
  }

  container.innerHTML = hikes
    .map((h) => {
      const peakBadges = (h.peaks || [])
        .map((hp) => {
          const p = PEAKS.find((pk) => pk.id === hp.peak_id);
          const name = p ? p.name : `Peak #${hp.peak_id}`;
          return `<span class="badge ${hp.status === "reached" ? "done" : "attempted"}">${name} (${hp.season}${hp.status === "attempted" && hp.reason ? ` — ${hp.reason}` : ""})</span>`;
        })
        .join(" ");

      return `
        <article class="card">
          <h3>${h.title}</h3>
          <p class="muted">${h.date}</p>
          ${h.notes ? `<p>${h.notes}</p>` : ""}
          <div style="margin: 0.5rem 0;">${peakBadges || '<span class="muted">No peaks linked</span>'}</div>
          ${h.strava_url ? `<a href="${h.strava_url}" target="_blank" rel="noopener">View on Strava ↗</a>` : ""}
        </article>`;
    })
    .join("");
}

function showPeakInSidebar(peak) {
  document.getElementById("sidebar-title").textContent = `${peak.name} (${peak.elevation.toLocaleString()} ft)`;
  const related = hikes.filter((h) => (h.peaks || []).some((hp) => hp.peak_id === peak.id));
  document.getElementById("sidebar-meta").textContent = `${related.length} linked hike(s)`;
  document.getElementById("sidebar-content").innerHTML = related
    .map((h) => `<div class="card" style="margin-bottom:0.5rem;"><strong>${h.title}</strong><div class="muted">${h.date}</div></div>`)
    .join("");
}

window.jumpToMap = function (peakId) {
  const peak = PEAKS.find((p) => p.id === peakId);
  if (!peak) return;
  switchView("map");
  window.PeaksMap.focusPeak(peak, hikes);
  showPeakInSidebar(peak);
};

function switchView(viewName) {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });
  document.querySelectorAll(".view").forEach((v) => {
    v.classList.toggle("active", v.id === `view-${viewName}`);
  });
  if (viewName === "map") window.PeaksMap.invalidate();
}

function addPeakPickerRow() {
  const container = document.getElementById("selected-peaks-container");
  const row = document.createElement("div");
  row.className = "peak-row";
  row.innerHTML = `
    <select class="pk-id">${PEAKS.map((p) => `<option value="${p.id}">${p.name}</option>`).join("")}</select>
    <select class="pk-season"><option value="summer">Summer</option><option value="winter">Winter</option></select>
    <select class="pk-status"><option value="reached">Reached</option><option value="attempted">Attempted</option></select>
    <input type="text" class="pk-reason" placeholder="Reason (if not reached)" />
    <button type="button" class="icon-btn" onclick="this.parentElement.remove()">✕</button>
  `;
  container.appendChild(row);
}

function bindEvents() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  ["peak-search", "peak-season-filter", "peak-status-filter"].forEach((id) => {
    document.getElementById(id).addEventListener("input", renderPeaksTable);
  });

  const modal = document.getElementById("log-modal");
  document.getElementById("open-log-modal").addEventListener("click", () => modal.classList.remove("hidden"));
  document.getElementById("close-log-modal").addEventListener("click", () => modal.classList.add("hidden"));
  document.getElementById("cancel-log-modal").addEventListener("click", () => modal.classList.add("hidden"));
  document.getElementById("add-peak-row").addEventListener("click", addPeakPickerRow);

  document.getElementById("log-hike-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById("submit-hike-btn");
    submitBtn.disabled = true;
    submitBtn.textContent = "Saving...";

    try {
      const gpxFile = document.getElementById("gpx-file-input").files[0];
      let gpx_r2_key = null;
      let simplified_geojson = null;
      if (gpxFile) {
        simplified_geojson = await window.PeaksAPI.parseGpxToGeoJson(gpxFile);
        gpx_r2_key = await window.PeaksAPI.uploadFile(gpxFile);
      }

      const photoFiles = document.getElementById("photo-file-input").files;
      const photos = [];
      for (const file of photoFiles) {
        const r2_key = await window.PeaksAPI.uploadFile(file);
        photos.push({ r2_key, caption: "" });
      }

      const peaks = Array.from(document.querySelectorAll("#selected-peaks-container .peak-row")).map((row) => ({
        peak_id: Number(row.querySelector(".pk-id").value),
        season: row.querySelector(".pk-season").value,
        status: row.querySelector(".pk-status").value,
        reason: row.querySelector(".pk-reason").value.trim() || null,
      }));

      await window.PeaksAPI.saveHike({
        date: document.getElementById("hike-date").value,
        title: document.getElementById("hike-title").value.trim(),
        notes: document.getElementById("hike-notes").value.trim() || null,
        strava_url: document.getElementById("hike-strava").value.trim() || null,
        gpx_r2_key,
        simplified_geojson,
        peaks,
        photos,
      });

      hikes = await window.PeaksAPI.loadHikes();
      renderAll();
      e.target.reset();
      document.getElementById("selected-peaks-container").innerHTML = "";
      modal.classList.add("hidden");
    } catch (err) {
      alert(`Error saving hike: ${err.message}`);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Save Hike";
    }
  });
}

document.addEventListener("DOMContentLoaded", initApp);