// DL Sun Analysis - ten years of weather from the ERA5 record, through Open-Meteo (free for non-commercial use, CC BY 4.0,
// credit with a link required). Only the position goes out, rounded to 0.1 degrees; ERA5's own cells are 0.25 degrees wide.
// The results, at most some 120,000 numbers, are kept in this browser, so that each place is asked for once.

import { countWinds } from "../../core/js/shelter.js";
import { sunShare } from "../../core/js/energy.js";
import { keepHours } from "../../core/js/comfort.js";

async function record(name, fields, lat, lon, reduce) {                     // reduce(hourly values, hour's number -> its Date, height of the place, first year)
  const last = new Date().getUTCFullYear() - 1, first = last - 9, la = lat.toFixed(1), lo = lon.toFixed(1), key = `dl-sunanalysis.${name}|${la}|${lo}|${first}`;
  try { const kept = JSON.parse(localStorage.getItem(key)); if (kept) return kept; } catch { /* no storage: ask */ }
  const r = await fetch(`https://archive-api.open-meteo.com/v1/archive?latitude=${la}&longitude=${lo}&start_date=${first}-01-01&end_date=${last}-12-31&hourly=${fields}&wind_speed_unit=ms&models=era5`, { referrerPolicy: "no-referrer" });
  const got = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(got.reason || `it answered with ${r.status}`);
  // a value of light is that of the hour BEFORE its stamp
  const out = { ...reduce(got.hourly, (j) => new Date(Date.UTC(first, 0, 1, j - 1)), got.elevation, first), years: `${first} to ${last}` };
  try { localStorage.setItem(key, JSON.stringify(out)); } catch { /* it is asked for again next time */ }
  return out;
}

/** Means on level ground in W/m2, { direct, diffuse }, 288 numbers each [month * 24 + hour of universal time], and years. */
export const sunlight = (lat, lon) => record("era5", "direct_radiation,diffuse_radiation", lat, lon, (hourly, date) => {
  const mean = (values) => {
    const sum = new Float64Array(288), n = new Float64Array(288);
    values.forEach((v, j) => {
      if (v === null) return;
      const i = date(j).getUTCMonth() * 24 + date(j).getUTCHours();
      sum[i] += v; n[i]++;
    });
    if (n.includes(0)) throw new Error("it has no complete record for this place");
    return Array.from(sum, (s, i) => +(s / n[i]).toFixed(2));
  };
  return { direct: mean(hourly.direct_radiation), diffuse: mean(hourly.diffuse_radiation) };
});

/** The winds of ten years, counted as shelter.js wants them: { all, sun, years }. */
export const winds = (lat, lon) => record("wind", "wind_speed_10m,wind_direction_10m,direct_radiation", lat, lon, (hourly, date, height) =>
  countWinds(hourly.wind_speed_10m, hourly.wind_direction_10m, hourly.direct_radiation.map((v, j) => (v ? sunShare(v, date(j) / 1000, lat, lon, height) : v)), (j) => date(j).getUTCMonth()));

/** Every fifth day of ten years, hour by hour, as comfort.js wants it: { first, height, hours, years }. */
export const everyFifthDay = (lat, lon) => record("hours", "temperature_2m,dew_point_2m,cloud_cover,wind_speed_10m,wind_direction_10m,direct_radiation,diffuse_radiation", lat, lon, (h, _, height, first) =>
  keepHours(first, height, { air: h.temperature_2m, dew: h.dew_point_2m, cloud: h.cloud_cover, wind: h.wind_speed_10m, from: h.wind_direction_10m, direct: h.direct_radiation, diffuse: h.diffuse_radiation }));
