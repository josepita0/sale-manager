/**
 * Pending comanda (ticket) of the shift. Nothing here is persisted in
 * Postgres until the bartender registers the comanda / an account.
 * Lines are grouped by product + kind (venta/cortesía) + recipient (guest
 * name, else VIP) + the account they are being noted into, so tapping the
 * same product twice bumps the quantity instead of adding a row.
 */
export interface TicketLine {
  key: string
  productId: string
  name: string
  price: number
  /** Agreed price for this whole pending group (solo bajar); null = catalog price. */
  priceOverride?: number | null
  is_invitation: boolean
  vipCustomerId: string | null
  /** Custom recipient typed for a cortesía (no VIP needed); ventas never set it. */
  guestName?: string | null
  accountId: string | null
  qty: number
}

export type NewTicketLine = Omit<TicketLine, 'key' | 'qty'>

const TICKET_PREFIX = 'nairas-ticket-'

export function ticketStorageKey(shiftId: string): string {
  return `${TICKET_PREFIX}${shiftId}`
}

function lineKey(item: NewTicketLine): string {
  // Segment 4 is the recipient identity: a typed guest name wins over the
  // VIP (matching the courtesy_name resolution at insert), so cortesías for
  // different people never merge. Old saved tickets (no guestName) keep
  // their exact previous keys.
  return [
    item.accountId ?? 'suelta',
    item.productId,
    item.is_invitation ? 'cortesia' : 'venta',
    item.guestName ?? item.vipCustomerId ?? '',
  ].join('|')
}

export function enqueueLine(lines: TicketLine[], item: NewTicketLine): TicketLine[] {
  const key = lineKey(item)
  const existing = lines.find((line) => line.key === key)
  if (existing) {
    return lines.map((line) => (line.key === key ? { ...line, qty: line.qty + 1 } : line))
  }
  return [...lines, { ...item, key, qty: 1 }]
}

/** Money of one pending line; cortesías are worth 0 and overrides pin the price. */
export function lineAmount(line: TicketLine): number {
  if (line.is_invitation) return 0
  return (line.priceOverride ?? line.price) * line.qty
}

/**
 * Validates an edited price for a pending group: discounts only, never free
 * (free is the cortesía flow) and never at or above the catalog price.
 */
export function validatePriceOverride(
  catalogPrice: number,
  raw: string,
): { price: number; error: null } | { price: null; error: string } {
  const cleaned = raw.trim().replace(',', '.')
  if (!cleaned) return { price: null, error: 'Ingresá el nuevo precio.' }
  const price = Number(cleaned)
  if (!Number.isFinite(price)) return { price: null, error: 'El precio no es válido.' }
  if (price <= 0) return { price: null, error: 'El precio debe ser mayor a 0: regalar es cortesía.' }
  if (price >= catalogPrice) {
    return { price: null, error: `Solo se puede bajar del precio de carta (${catalogPrice}).` }
  }
  return { price, error: null }
}

/**
 * Resolved cortesía recipient for the sales insert: only cortesías carry a
 * recipient (the typed guest name wins over the VIP's current name; null =
 * unidentified), and a name that would violate the DB CHECK (80 chars) is
 * dropped instead of failing the whole cortesía insert.
 */
export function resolvedCourtesyName(
  isInvitation: boolean,
  guestName: string | null | undefined,
  vipName: string | null | undefined,
): string | null {
  if (!isInvitation) return null
  const custom = guestName?.trim()
  if (custom) return custom.length <= 80 ? custom : null
  const vip = vipName?.trim()
  if (vip) return vip.length <= 80 ? vip : null
  return null
}

/** Sets (or clears with null) the price override of one pending group. */
export function editLinePrice(lines: TicketLine[], key: string, priceOverride: number | null): TicketLine[] {
  return lines.map((line) => (line.key === key ? { ...line, priceOverride } : line))
}

export function linesTotal(lines: TicketLine[]): number {
  return lines.reduce((acc, line) => acc + lineAmount(line), 0)
}

export function looseLines(lines: TicketLine[]): TicketLine[] {
  return lines.filter((line) => line.accountId === null)
}

export function linesForAccount(lines: TicketLine[], accountId: string): TicketLine[] {
  return lines.filter((line) => line.accountId === accountId)
}

/** DB mirror row for one pending line of an open account (account_items). */
export interface AccountItemInsert {
  shift_id: string
  account_id: string
  product_id: string
  quantity: number
  unit_price: number
  price_override: number | null
  is_invitation: boolean
  vip_customer_id: string | null
  courtesy_name: string | null
}

/** Maps the pending lines of one open account to account_items rows: the DB
 *  mirror the Panel reads. Open accounts never hold sales rows — the real
 *  sales insert happens when the account is registered and closed — so this
 *  mirror is what makes the pending amount visible from any device. */
export function accountItemRows(
  shiftId: string,
  accountId: string,
  lines: TicketLine[],
  vipNameOf: (vipId: string | null) => string | null,
): AccountItemInsert[] {
  return lines.map((line) => ({
    shift_id: shiftId,
    account_id: accountId,
    product_id: line.productId,
    quantity: line.qty,
    unit_price: line.price,
    price_override: line.priceOverride ?? null,
    is_invitation: line.is_invitation,
    vip_customer_id: line.vipCustomerId,
    courtesy_name: resolvedCourtesyName(
      line.is_invitation,
      line.guestName,
      vipNameOf(line.vipCustomerId),
    ),
  }))
}

/** Content signature of pending lines, order-insensitive: lets commitLines
 *  detect which accounts' mirrors changed without deep compares. */
export function linesSignature(lines: TicketLine[]): string {
  return lines
    .map((line) => `${line.key}:${line.qty}:${line.priceOverride ?? ''}`)
    .sort()
    .join('|')
}

export function pendingCount(lines: TicketLine[]): number {
  return lines.reduce((acc, line) => acc + line.qty, 0)
}

function isTicketLine(value: unknown): value is TicketLine {
  if (typeof value !== 'object' || value === null) return false
  const line = value as Record<string, unknown>
  return (
    typeof line.key === 'string' &&
    typeof line.productId === 'string' &&
    typeof line.name === 'string' &&
    typeof line.price === 'number' &&
    (line.priceOverride === undefined || line.priceOverride === null || typeof line.priceOverride === 'number') &&
    typeof line.is_invitation === 'boolean' &&
    (typeof line.vipCustomerId === 'string' || line.vipCustomerId === null) &&
    (typeof line.accountId === 'string' || line.accountId === null) &&
    typeof line.qty === 'number' &&
    line.qty > 0
  )
}

export function serializeTicket(lines: TicketLine[]): string {
  return JSON.stringify(lines)
}

/** Tolerant reader: a corrupted or older ticket degrades to an empty comanda. */
export function parseTicket(raw: string | null): TicketLine[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(isTicketLine)
      .map((line) => ({ ...line, priceOverride: line.priceOverride ?? null }))
  } catch {
    return []
  }
}

export function readTicket(storage: Storage, shiftId: string): TicketLine[] {
  return parseTicket(storage.getItem(ticketStorageKey(shiftId)))
}

/** Persists the comanda; an empty comanda clears the key. */
export function writeTicket(storage: Storage, shiftId: string, lines: TicketLine[]): void {
  const key = ticketStorageKey(shiftId)
  if (lines.length === 0) storage.removeItem(key)
  else storage.setItem(key, serializeTicket(lines))
}

/**
 * Sales that count for "recaudado en el turno": those not attached to an
 * account that is still open (loose sales and already-closed accounts do
 * count).
 */
export function visibleSales<T extends { account_id: string | null }>(
  sales: T[],
  openAccountIds: Set<string>,
): T[] {
  return sales.filter((sale) => sale.account_id === null || !openAccountIds.has(sale.account_id))
}
