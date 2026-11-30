// Open-Meteo: free, keyless global forecast (CC BY 4.0). Uses the best regional models
// automatically (HRRR/NBM in the US, ECMWF/GFS/ICON elsewhere, incl. Mexico).
import type { DayPoint, HourPoint, Weather } from '../types';
import { fetchJson } from '../util';

const CURRENT = 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,dew_point_2m';
const HOURLY = 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,is_day,wind_gusts_10m';
const DAILY = 'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,sunrise,sunset,uv_index_max,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max';

export async function openMeteoForecast(lat: number, lon: number): Promise<Weather> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=${CURRENT}&hourly=${HOURLY}&daily=${DAILY}` +
    `&timezone=auto&forecast_days=10&timeformat=unixtime&wind_speed_unit=kmh`;
  const d = await fetchJson<any>(url);
  const offsetMs = (d.utc_offset_seconds ?? 0) * 1000;
  const now = Date.now();

  const h = d.hourly;
  const hourly: HourPoint[] = [];
  for (let i = 0; i < h.time.length; i++) {
    const t = h.time[i] * 1000;
    if (t < now - 3600_000) continue;
    hourly.push({
      t,
      tempC: h.temperature_2m[i],
      feelsC: h.apparent_temperature[i],
      pop: h.precipitation_probability[i] ?? 0,
      precipMm: h.precipitation[i] ?? 0,
      code: h.weather_code[i],
      isDay: !!h.is_day[i],
      gustKph: h.wind_gusts_10m[i],
    });
    if (hourly.length >= 168) break; // 7 days: clothesline + parts-of-day in the week view
  }

  const dd = d.daily;
  const daily: DayPoint[] = dd.time.map((ts: number, i: number) => ({
    t: ts * 1000,
    date: new Date(ts * 1000 + offsetMs).toISOString().slice(0, 10),
    code: dd.weather_code[i],
    maxC: dd.temperature_2m_max[i],
    minC: dd.temperature_2m_min[i],
    feelsMaxC: dd.apparent_temperature_max[i],
    pop: dd.precipitation_probability_max[i] ?? 0,
    precipMm: dd.precipitation_sum[i] ?? 0,
    uv: dd.uv_index_max[i],
    sunrise: dd.sunrise[i] * 1000,
    sunset: dd.sunset[i] * 1000,
    gustKph: dd.wind_gusts_10m_max[i],
  }));

  const c = d.current;
  return {
    lat,
    lon,
    tz: d.timezone,
    offsetSec: d.utc_offset_seconds ?? 0,
    current: {
      t: c.time * 1000,
      tempC: c.temperature_2m,
      feelsC: c.apparent_temperature,
      code: c.weather_code,
      isDay: !!c.is_day,
      humidity: c.relative_humidity_2m,
      windKph: c.wind_speed_10m,
      windDir: c.wind_direction_10m,
      gustKph: c.wind_gusts_10m,
      pressureHpa: c.pressure_msl,
      cloud: c.cloud_cover,
      precipMm: c.precipitation,
      dewC: c.dew_point_2m,
    },
    hourly,
    daily,
    updated: now,
  };
}
