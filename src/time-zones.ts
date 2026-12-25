import { minuteOfDayAt } from './local-time.ts';

const HOUR = 60;
const DAY = 24 * HOUR;

// Offsets of time zones are whole quarters of an hour, so a clock that is a
// few minutes off still points to a single offset.
const TOLERANCE = 7;

export interface Place {
  timeZone: string;
  /** Hours ahead of UTC when there is no summer time. */
  standardOffset: number;
  /** Places that change their clocks on the same dates share a line. */
  name: string;
}

const PLACES: Place[] = (
  [
    ['Pacific/Pago_Pago', -11, 'Pago Pago, Midway'],
    ['Pacific/Honolulu', -10, 'Honolulu, Tahiti'],
    ['America/Adak', -10, 'Adak'],
    ['Pacific/Marquesas', -9.5, 'Marquesas Islands'],
    ['America/Anchorage', -9, 'Anchorage, Juneau'],
    ['Pacific/Gambier', -9, 'Gambier Islands'],
    ['America/Los_Angeles', -8, 'Los Angeles, Seattle'],
    ['Pacific/Pitcairn', -8, 'Pitcairn Islands'],
    ['America/Denver', -7, 'Denver, Salt Lake City'],
    ['America/Phoenix', -7, 'Phoenix, Vancouver'],
    ['America/Chicago', -6, 'Chicago, Dallas, Houston'],
    ['America/Mexico_City', -6, 'Mexico City, Edmonton'],
    ['Pacific/Easter', -6, 'Easter Island'],
    ['America/New_York', -5, 'New York, Toronto, Miami'],
    ['America/Bogota', -5, 'Bogotá, Lima, Winnipeg'],
    ['America/Halifax', -4, 'Halifax, Bermuda'],
    ['America/Caracas', -4, 'Caracas, La Paz, Manaus'],
    ['America/Santiago', -4, 'Santiago'],
    ['America/St_Johns', -3.5, 'St. John’s'],
    ['America/Sao_Paulo', -3, 'São Paulo, Buenos Aires'],
    ['America/Miquelon', -3, 'Saint-Pierre'],
    ['America/Noronha', -2, 'Fernando de Noronha'],
    ['America/Nuuk', -2, 'Nuuk'],
    ['Atlantic/Azores', -1, 'Azores'],
    ['Atlantic/Cape_Verde', -1, 'Cape Verde'],
    ['Europe/London', 0, 'London, Dublin, Lisbon'],
    ['Africa/Accra', 0, 'Accra, Dakar, Reykjavik'],
    ['Europe/Berlin', 1, 'Berlin, Paris, Madrid, Warsaw'],
    ['Africa/Lagos', 1, 'Lagos, Algiers, Tunis'],
    ['Europe/Kyiv', 2, 'Kyiv, Athens, Helsinki'],
    ['Africa/Cairo', 2, 'Cairo'],
    ['Asia/Beirut', 2, 'Beirut'],
    ['Asia/Gaza', 2, 'Gaza, Hebron'],
    ['Asia/Jerusalem', 2, 'Jerusalem, Tel Aviv'],
    ['Africa/Johannesburg', 2, 'Johannesburg, Harare, Tripoli'],
    ['Europe/Istanbul', 3, 'Istanbul, Riyadh, Nairobi'],
    ['Asia/Tehran', 3.5, 'Tehran'],
    ['Asia/Dubai', 4, 'Dubai, Baku, Tbilisi'],
    ['Asia/Kabul', 4.5, 'Kabul'],
    ['Asia/Karachi', 5, 'Karachi, Tashkent, Almaty'],
    ['Asia/Kolkata', 5.5, 'Delhi, Mumbai, Colombo'],
    ['Asia/Kathmandu', 5.75, 'Kathmandu'],
    ['Asia/Dhaka', 6, 'Dhaka, Bishkek'],
    ['Asia/Yangon', 6.5, 'Yangon'],
    ['Asia/Bangkok', 7, 'Bangkok, Jakarta, Hanoi'],
    ['Asia/Singapore', 8, 'Singapore, Beijing, Manila, Perth'],
    ['Australia/Eucla', 8.75, 'Eucla'],
    ['Asia/Tokyo', 9, 'Tokyo, Seoul'],
    ['Australia/Darwin', 9.5, 'Darwin'],
    ['Australia/Adelaide', 9.5, 'Adelaide'],
    ['Australia/Brisbane', 10, 'Brisbane, Port Moresby'],
    ['Australia/Sydney', 10, 'Sydney, Melbourne'],
    ['Australia/Lord_Howe', 10.5, 'Lord Howe Island'],
    ['Pacific/Noumea', 11, 'Nouméa, Honiara'],
    ['Pacific/Norfolk', 11, 'Norfolk Island'],
    ['Pacific/Auckland', 12, 'Auckland, Wellington'],
    ['Pacific/Fiji', 12, 'Fiji, Tuvalu, Nauru'],
    ['Pacific/Chatham', 12.75, 'Chatham Islands'],
    ['Pacific/Tongatapu', 13, 'Tonga, Samoa'],
    ['Pacific/Kiritimati', 14, 'Kiritimati'],
  ] as const
).map(([timeZone, standardOffset, name]) => ({ timeZone, standardOffset, name }));

/** How far one clock is ahead of another, from -12 to 12 hours. */
function clockDifference(minuteOfDay: number, other: number): number {
  const difference = (((minuteOfDay - other) % DAY) + DAY) % DAY;
  return difference > DAY / 2 ? difference - DAY : difference;
}

/** Places where a clock shows the given time at the given moment. */
export function placesWhere(minuteOfDay: number, moment: Date): Place[] {
  const utc = moment.getUTCHours() * HOUR + moment.getUTCMinutes();

  return PLACES.filter(({ timeZone, standardOffset }) => {
    // Asking for the exact time of all these zones at once takes more CPU
    // time than a run may use, so first come the zones that can match at all.
    const ahead = clockDifference(minuteOfDay, utc + standardOffset * HOUR);
    if (ahead < -TOLERANCE || ahead > HOUR + TOLERANCE) return false;

    return Math.abs(clockDifference(minuteOfDay, minuteOfDayAt(moment, timeZone))) <= TOLERANCE;
  });
}

/** For example "Berlin" for Europe/Berlin. */
export function mainCityOf(timeZone: string): string {
  return PLACES.find((place) => place.timeZone === timeZone)?.name.split(',')[0] ?? timeZone;
}
