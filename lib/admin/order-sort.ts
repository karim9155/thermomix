type Sortable = { reference: string; createdAt: string }

/**
 * The number in 'INO-260239': two digits of year, then a sequence of four
 * digits or more (migration 0040). Null for a drawn code like 'INO-CKESFO'.
 */
function orderNumber(reference: string): number | null {
  const match = /^INO-(\d{2})(\d{4,})$/.exec(reference)
  return match ? Number(match[1]) * 1e9 + Number(match[2]) : null
}

/**
 * Highest order number first. Orders whose reference is a drawn code have
 * no number to compare: they keep their place by date, slotted in among
 * the numbered ones without ever disturbing the sequence.
 */
export function sortByOrderNumber<T extends Sortable>(orders: readonly T[]): T[] {
  const time = (order: T) => Date.parse(order.createdAt)
  const numbered = orders
    .filter((order) => orderNumber(order.reference) !== null)
    .sort((a, b) => orderNumber(b.reference)! - orderNumber(a.reference)!)
  const coded = orders
    .filter((order) => orderNumber(order.reference) === null)
    .sort((a, b) => time(b) - time(a))

  const sorted: T[] = []
  let next = 0
  for (const order of numbered) {
    while (next < coded.length && time(coded[next]) >= time(order)) sorted.push(coded[next++])
    sorted.push(order)
  }
  return [...sorted, ...coded.slice(next)]
}
