const MAX_MATCHES = 6;

// Runtimes still list these cities under their former names.
const CURRENT_NAMES: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Europe/Kiev': 'Europe/Kyiv',
};

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** IANA time zones named after a city, for example "kyiv" or "New York". */
export function findTimeZones(city: string): string[] {
  const wanted = normalize(city);
  if (wanted.length < 3) return [];

  const zones = Intl.supportedValuesOf('timeZone').map((zone) => {
    const name = CURRENT_NAMES[zone] ?? zone;
    const cities = [name, zone].map((id) => normalize(id.slice(id.lastIndexOf('/') + 1)));
    return { name, cities };
  });

  const exact = zones.filter(({ cities }) => cities.includes(wanted));
  const matches =
    exact.length > 0
      ? exact
      : zones.filter(({ cities }) => cities.some((name) => name.startsWith(wanted)));
  return matches.slice(0, MAX_MATCHES).map(({ name }) => name);
}
