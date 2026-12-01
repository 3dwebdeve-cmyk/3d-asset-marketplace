/** Sale times are picked in India time (IST, UTC+05:30, no daylight saving) and sent as ISO
 * strings with that offset; the server stores UTC. */

const IST_OFFSET_MINUTES = 330
const IST_SUFFIX = '+05:30'

/** "2026-12-20T00:00" from a datetime-local box -> "2026-12-20T00:00:00+05:30". */
export function istInputToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null
  return `${value}:00${IST_SUFFIX}`
}

/** An ISO time -> the datetime-local value it shows as in IST ("2026-12-20T00:00"). */
export function isoToIstInput(iso: string): string {
  const shifted = new Date(new Date(iso).getTime() + IST_OFFSET_MINUTES * 60_000)
  return shifted.toISOString().slice(0, 16)
}

/** "20 Dec 2026, 00:00 IST". */
export function formatIst(iso: string): string {
  const text = new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
  return `${text} IST`
}

/** The sale price of a whole-dollar price at `percent` off (whole dollars, half up), or null
 * when it rounds to no discount. Mirrors products.sales.sale_price. */
export function wholeDollarSalePrice(price: number, percent: number): number | null {
  const cents = Math.round(price * 100)
  // round(price x (100 - p) / 100) in whole dollars, half up, with integer maths:
  // cents x (100 - p) is the sale price in 1/10000 dollars.
  const value = Math.floor((cents * (100 - percent) + 5_000) / 10_000)
  if (value < 1 || value * 100 >= cents) return null
  return value
}
