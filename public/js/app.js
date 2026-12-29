let PEAKS = [];
let hikes = [];
let activeStatus = "all";
let activeSeason = "all";

async function initApp() {
  bindEvents();
  try {
    [PEAKS, hikes] = await Promise.all([
      window.PeaksAPI.loadPeaks(),
      window.PeaksAPI.loadHikes(),
    ]);
  } catch (err) {
    console.error("Failed to load data:", err);
    PEAKS = [];
    hikes = [];
  }
  renderAll();
}

function renderAll() {
  renderStats();
  renderPeaksTable();
  renderHikesList();
  window.PeaksMap.render(PEAKS, hikes, showPeakInSidebar);
}

function renderStats() {
  const totalPeaks = PEAKS.length;
  const totalCombined = totalPeaks * 2;
  const winterFourIds = new Set(PEAKS.filter((p) => p.is_winter_four).map((p) => p.id));
  const winterFourTotal = winterFourIds.size;

  const summerDone = new Set();
  const winterDone = new Set();
  const w4Done = new Set();

  hikes.forEach((h) => {
    (h.peaks || []).forEach((hp) => {
      if (hp.status !== "reached") return;
      if (hp.season === "summer") summerDone.add(hp.peak_id);
      if (hp.season === "winter") {
        winterDone.add(hp.peak_id);
        if (winterFourIds.has(hp.peak_id)) w4Done.add(hp.peak_id);
      }
    });
  });

  const sPct = totalPeaks ? Math.round((summerDone.size / totalPeaks) * 100) : 0;
  const wPct = totalPeaks ? Math.round((winterDone.size / totalPeaks) * 100) : 0;
  const w4Pct = winterFourTotal ? (w4Done.size / winterFourTotal) * 100 : 0;
  const combined = summerDone.size + winterDone.size;
  const combinedPct = totalCombined ? (combined / totalCombined) * 100 : 0;

  document.getElementById("hpill-summer").textContent = `Peaks: ${summerDone.size} / ${totalPeaks}`;
  document.getElementById("hpill-winter").innerHTML = `Winter: ${winterDone.size} / ${totalPeaks} <span class="hpill-muted">(Req ${winterFourTotal}: ${w4Done.size}/${winterFourTotal})</span>`;
  document.getElementById("hpill-hikes").textContent = `Hikes: ${hikes.length}`;

  document.getElementById("stat-summer-pct").textContent = `${sPct}%`;
  document.getElementById("stat-summer-sub").textContent = `${summerDone.size} / ${totalPeaks} Summer`;
  document.getElementById("bar-summer").style.width = `${sPct}%`;

  document.getElementById("stat-winter-pct").textContent = `${wPct}%`;
  document.getElementById("stat-winter-sub").textContent = `${winterDone.size} / ${totalPeaks} Winter`;
  document.getElementById("bar-winter").style.width = `${wPct}%`;

  document.getElementById("stat-w4-val").textContent = `${w4Done.size} / ${winterFourTotal}`;
  document.getElementById("bar-w4").style.width = `${w4Pct}%`;

  document.getElementById("stat-combined-val").textContent = `${combined} / ${totalCombined}`;
  document.getElementById("bar-combined").style.width = `${combinedPct}%`;
}

function renderPeaksTable() {
  const tbody = document.getElementById("peaks-tbody");
  const query = document.getElementById("peak-search").value.toLowerCase();

  const rows = [];
  PEAKS.forEach((peak) => {
    const rangeLabel = peak.range || "Catskills";
    if (query && !`${peak.name} ${rangeLabel}`.toLowerCase().includes(query)) return;
    if (activeStatus === "winter4" && !peak.is_winter_four) return;

    ["summer", "winter"].forEach((season) => {
      if (activeSeason !== "all" && activeSeason !== season) return;

      const matchingHikes = hikes.filter((h) =>
        (h.peaks || []).some((hp) => hp.peak_id === peak.id && hp.season === season)
      );
      const completedHikes = matchingHikes
        .filter((h) =>
          (h.peaks || []).some(
            (hp) => hp.peak_id === peak.id && hp.season === season && hp.status === "reached"
          )
        )
        .sort((a, b) => a.date.localeCompare(b.date));

      const completed = completedHikes.length > 0;
      if (activeStatus === "completed" && !completed) return;
      if (activeStatus === "remaining" && completed) return;

      rows.push({
        peak,
        rangeLabel,
        season,
        completed,
        dateCompleted: completed ? completedHikes[0].date : "—",
        attemptCount: matchingHikes.length,
      });
    });
  });

  tbody.innerHTML = rows
    .map(
      ({ peak, rangeLabel, season, completed, dateCompleted, attemptCount }) => `
      <tr>
        <td>
          <strong>${peak.name}</strong>
          <span class="muted">(${season === "summer" ? "Summer" : "Winter"})</span>
          ${season === "winter" && peak.is_winter_four ? '<span class="badge w4">REQ W4</span>' : ""}
        </td>
        <td><span class="badge ${season}">${season === "summer" ? "☀ Summer" : "❄ Winter"}</span></td>
        <td>${peak.elevation.toLocaleString()} ft</td>
        <td class="muted">${rangeLabel}</td>
        <td><span class="badge ${completed ? "done" : "remaining"}">${completed ? "✓ Completed" : "Remaining"}</span></td>
        <td>${dateCompleted}</td>
        <td><span class="count-pill">${attemptCount}</span></td>
        <td>
          <button class="btn link" onclick="jumpToMap(${peak.id})">View on Map</button>
          <button class="btn small" onclick="openLogForPeak(${peak.id}, '${season}')">Log</button>
        </td>
      </tr>`
    )
    .join("");
}

function renderHikesList() {
  const container = document.getElementById("hikes-list");
  if (hikes.length === 0) {
    container.innerHTML = `<div class="card"><p class="muted">No hikes logged yet. Click <strong>+ Log Hike / Attempt</strong> to add your first trip.</p></div>`;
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
          <div style="margin: 0.5rem 0; display:flex; flex-wrap:wrap; gap:0.35rem;">${peakBadges || '<span class="muted">No peaks linked</span>'}</div>
          ${h.strava_url ? `<a href="${h.strava_url}" target="_blank" rel="noopener">View on Strava ↗</a>` : ""}
        </article>`;
    })
    .join("");
}

function showPeakInSidebar(peak) {
  document.getElementById("sidebar-title").textContent = `${peak.name} (${peak.elevation.toLocaleString()} ft)`;
  const related = hikes.filter((h) => (h.peaks || []).some((hp) => hp.peak_id === peak.id));
  document.getElementById("sidebar-meta").textContent = `${peak.range || "Catskills"} · ${related.length} linked hike(s)`;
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

window.openLogForPeak = function (peakId, season) {
  const modal = document.getElementById("log-modal");
  document.getElementById("selected-peaks-container").innerHTML = "";
  addPeakPickerRow(peakId, season);
  modal.classList.remove("hidden");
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

function addPeakPickerRow(defaultPeakId = PEAKS[0]?.id ?? 1, defaultSeason = "summer") {
  const container = document.getElementById("selected-peaks-container");
  const row = document.createElement("div");
  row.className = "peak-row";
  row.innerHTML = `
    <select class="pk-id">${PEAKS.map((p) => `<option value="${p.id}" ${p.id === defaultPeakId ? "selected" : ""}>${p.name}</option>`).join("")}</select>
    <select class="pk-season">
      <option value="summer" ${defaultSeason === "summer" ? "selected" : ""}>Summer</option>
      <option value="winter" ${defaultSeason === "winter" ? "selected" : ""}>Winter</option>
    </select>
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

  document.getElementById("peak-search").addEventListener("input", renderPeaksTable);

  document.querySelectorAll("#status-seg .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#status-seg .seg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeStatus = btn.dataset.status;
      renderPeaksTable();
    });
  });

  document.querySelectorAll("#season-seg .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#season-seg .seg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeSeason = btn.dataset.season;
      renderPeaksTable();
    });
  });

  const modal = document.getElementById("log-modal");
  document.getElementById("open-log-modal").addEventListener("click", () => modal.classList.remove("hidden"));
  document.getElementById("close-log-modal").addEventListener("click", () => modal.classList.add("hidden"));
  document.getElementById("cancel-log-modal").addEventListener("click", () => modal.classList.add("hidden"));
  document.getElementById("add-peak-row").addEventListener("click", () => addPeakPickerRow());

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