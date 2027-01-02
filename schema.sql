PRAGMA defer_foreign_keys=TRUE;
CREATE TABLE peaks (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  elevation INTEGER NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  is_winter_four INTEGER DEFAULT 0 -- 1 for Slide, Blackhead, Balsam, Panther
, range TEXT, is_accessible INTEGER DEFAULT 1);
CREATE TABLE hikes (
  id TEXT PRIMARY KEY,             -- UUID generated on insert
  date TEXT NOT NULL,              -- YYYY-MM-DD
  title TEXT NOT NULL,
  notes TEXT,
  strava_url TEXT,
  gpx_r2_key TEXT,                 -- Path to raw .gpx file in R2
  simplified_geojson TEXT,         -- Lightweight JSON string for Leaflet
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
, distance_mi REAL, elevation_gain_ft INTEGER);
CREATE TABLE hikers (
  id TEXT PRIMARY KEY,             -- UUID generated on insert
  firstname TEXT NOT NULL,
  lastname TEXT NOT NULL
);
CREATE TABLE hike_hikers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hike_id TEXT NOT NULL,
  hiker_id TEXT NOT NULL,
  FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE,
  FOREIGN KEY (hiker_id) REFERENCES hikers(id)
);
CREATE TABLE hike_peaks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hike_id TEXT NOT NULL,
  peak_id INTEGER NOT NULL,
  season TEXT NOT NULL CHECK (season IN ('summer', 'winter')),
  status TEXT NOT NULL CHECK (status IN ('reached', 'attempted')),
  reason TEXT,                     -- e.g., 'Weather', 'Time', 'Injury'
  FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE,
  FOREIGN KEY (peak_id) REFERENCES peaks(id)
);
CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  hike_id TEXT NOT NULL,
  r2_key TEXT NOT NULL,            -- Path to image in R2
  caption TEXT, lat REAL, lng REAL,
  FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE
);
CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
DELETE FROM sqlite_sequence;
