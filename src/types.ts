export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_JWK: string; // secret
  VAPID_SUBJECT: string; // https URL or mailto: identifying the sender (required by Apple/Google)
  DEV_MODE?: string; // "1" only in local .dev.vars
  CONTACT?: string; // optional contact string appended to the User-Agent sent to api.weather.gov
}

/** A place the user cares about. `us` decides which data provider answers. */
export interface Place {
  lat: number;
  lon: number;
  name?: string;
  cc?: string; // ISO country code, e.g. "US", "MX"
  us?: boolean; // covered by the US National Weather Service
  tz?: string;
}

export type Category = 'freeze' | 'winter' | 'severe' | 'flood' | 'heat' | 'wind' | 'tropical' | 'other';

export interface Prefs {
  unit: 'F' | 'C';
  notify: Record<Category, boolean>;
  freezeF: number; // alert when forecast low is at or below this (°F)
  freezeForecast: boolean; // send our own "freeze tonight" heads-up from the forecast
  quiet: { enabled: boolean; start: number; end: number }; // local hours; warnings still break through
}

export const DEFAULT_PREFS: Prefs = {
  unit: 'F',
  notify: { freeze: true, winter: true, severe: true, flood: true, heat: true, wind: false, tropical: true, other: true },
  freezeF: 32,
  freezeForecast: true,
  quiet: { enabled: false, start: 22, end: 7 },
};

export type Severity = 'extreme' | 'severe' | 'moderate' | 'minor';

/** Provider-neutral alert. The UI and notifications never see which service produced it. */
export interface Alert {
  id: string; // stable dedupe key
  refs?: string[]; // ids this message updates (NWS)
  update?: boolean;
  event: string; // e.g. "Freeze Warning", "Freeze tonight"
  category: Category;
  severity: Severity;
  warning: boolean; // urgent enough to break through quiet hours
  headline: string;
  summary: string; // short notification body
  description?: string;
  instruction?: string;
  onset?: number; // epoch ms
  ends?: number;
  source: 'official' | 'forecast';
  tz?: string; // set when the alert needs local-time rendering per unit
  data?: Record<string, number>; // raw values (°C, mm, km/h) for unit-aware text
}

export interface HourPoint {
  t: number; // epoch ms
  tempC: number;
  feelsC?: number;
  pop: number; // precipitation probability 0..100
  precipMm?: number;
  code: number; // WMO weather code
  isDay: boolean;
  gustKph?: number;
}

export interface DayPoint {
  date: string; // YYYY-MM-DD (local)
  t: number; // local midnight, epoch ms
  code: number;
  maxC: number;
  minC: number;
  feelsMaxC?: number;
  pop: number;
  precipMm: number;
  uv?: number;
  sunrise?: number;
  sunset?: number;
  gustKph?: number;
  text?: string;
}

export interface Weather {
  lat: number;
  lon: number;
  tz: string;
  offsetSec: number;
  current: {
    t: number;
    tempC: number;
    feelsC: number;
    code: number;
    isDay: boolean;
    humidity: number;
    windKph: number;
    windDir: number;
    gustKph: number;
    pressureHpa: number;
    cloud: number;
    precipMm: number;
    dewC?: number;
    label?: string;
  };
  hourly: HourPoint[];
  daily: DayPoint[];
  updated: number;
}
