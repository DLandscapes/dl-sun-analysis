// DL Sun Analysis - sun position. Reproduces ../python/dlsun.py; the shared vectors hold both to the same numbers.
// The equations of NOAA's solar calculator (after Meeus), with NOAA's refraction correction.
// Angles in degrees, azimuth from north clockwise, time as seconds since 1970-01-01 00:00 universal time.

const RAD = Math.PI / 180;

/** How far the top of the map is turned from true north, in degrees clockwise. All azimuths are counted from the top of the map. */
export const grid = { turn: 0 };

/** @returns {{elevation: number, azimuth: number, geometric: number}} elevation = apparent (with refraction) */
export function sunPosition(unixS, lat, lon) {
  const jc = (unixS / 86400 + 2440587.5 - 2451545) / 36525;
  const l0 = mod(280.46646 + jc * (36000.76983 + jc * 0.0003032), 360);
  const m = 357.52911 + jc * (35999.05029 - 0.0001537 * jc);
  const e = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);
  const c = Math.sin(m * RAD) * (1.914602 - jc * (0.004817 + 0.000014 * jc))
    + Math.sin(2 * m * RAD) * (0.019993 - 0.000101 * jc) + Math.sin(3 * m * RAD) * 0.000289;
  const om = (125.04 - 1934.136 * jc) * RAD;
  const lam = (l0 + c - 0.00569 - 0.00478 * Math.sin(om)) * RAD;
  const eps = (23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(om)) * RAD;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const y = Math.tan(eps / 2) ** 2;
  const eot = 4 / RAD * (y * Math.sin(2 * l0 * RAD) - 2 * e * Math.sin(m * RAD) + 4 * e * y * Math.sin(m * RAD) * Math.cos(2 * l0 * RAD)
    - 0.5 * y * y * Math.sin(4 * l0 * RAD) - 1.25 * e * e * Math.sin(2 * m * RAD));
  const ha = (mod(mod(unixS, 86400) / 60 + eot + 4 * lon, 1440) / 4 - 180) * RAD;
  const la = lat * RAD;
  const s = Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha);
  const geometric = Math.asin(Math.max(-1, Math.min(1, s))) / RAD;
  const azimuth = mod(-grid.turn + Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(la) - Math.tan(dec) * Math.cos(la)) / RAD + 180, 360);
  return { elevation: geometric + refraction(geometric), azimuth, geometric };
}

/** NOAA's correction (degrees) for standard pressure and temperature. */
export function refraction(el) {
  if (el > 85) return 0;
  const tn = Math.tan(Math.max(-89.9, Math.min(89.9, el)) * RAD);
  if (el > 5) return (58.1 / tn - 0.07 / tn ** 3 + 0.000086 / tn ** 5) / 3600;
  if (el > -0.575) return (1735 + el * (-518.2 + el * (103.4 + el * (-12.79 + el * 0.711)))) / 3600;
  return -20.772 / tn / 3600;
}

const mod = (a, n) => ((a % n) + n) % n;
