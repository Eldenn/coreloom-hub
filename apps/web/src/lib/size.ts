const MB = 1024 ** 2
const GB = 1024 ** 3

/** "512 MB" in English, "512 Mo" in French. */
export function formatSize(bytes: number, locale: string): string {
  const inGigabytes = bytes >= GB
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: inGigabytes ? 'gigabyte' : 'megabyte',
    maximumFractionDigits: 1,
  }).format(bytes / (inGigabytes ? GB : MB))
}
