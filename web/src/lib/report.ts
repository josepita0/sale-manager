import type { Account, SaleWithProduct } from './types'

export interface ReportLine {
  productId: string
  name: string
  quantity: number
  unitPrice: number
  subtotal: number
  /** Catalog price when this line was sold below catalog (price override). */
  catalogUnitPrice?: number
  /** Cortesías only: resolved recipient (custom name, else VIP name); null = unidentified. */
  recipient?: string | null
}

export interface ShiftReportData {
  /** Products sold during the shift, biggest subtotal first (effective prices).
   *  ALL non-courtesy sales: loose comanda and account sales together. The live
   *  shift screen and the history cards use these whole-shift totals. */
  sold: ReportLine[]
  /** Money collected at effective prices, cortesías excluded. */
  soldTotal: number
  /** ALL cortesías (gifted) lines per (product, recipient), biggest quantity first. */
  invitations: ReportLine[]
  /** Total cortesías given away. */
  invitationsCount: number
  /** List value of the cortesías (price x quantity). */
  giftedValue: number
  /** Per-product price discounts: agreed price below the catalog snapshot. */
  adjusted: AdjustedLine[]
  /** Net money given away in price discounts (always ≥ 0). */
  discountTotal: number
  /** Closed-report partition: non-courtesy sales OUTSIDE accounts, per product.
   *  The closing report's "ventas" table renders these; account sales live in
   *  their account's table (buildAccountReport). */
  soldLoose: ReportLine[]
  /** Closed-report partition: cortesías OUTSIDE accounts per (product, recipient).
   *  Cortesías registered inside an account are shown inside that account's table,
   *  never here and in the account table (each sale row appears exactly once). */
  invitationsLoose: ReportLine[]
}

/** One product sold below catalog price: the audit trail of a price override. */
export interface AdjustedLine {
  productId: string
  name: string
  quantity: number
  catalogUnitPrice: number
  effectiveUnitPrice: number
  /** (catalogUnitPrice - effectiveUnitPrice) x quantity, always > 0. */
  discount: number
}

/** One account's sales in the shift: the per-person report breakdown.
 *  Partitioned by modality so the collectable subtotal never mixes money with
 *  gifts: `lines`/`subtotal` are sold and render as "Subtotal cuenta", while
 *  `courtesyLines` render inside the account as a separate gift note. */
export interface AccountReport {
  accountId: string
  accountName: string
  /** Product lines SOLD into the account, biggest subtotal first. */
  lines: ReportLine[]
  /** Money to collect at effective prices; cortesías excluded. */
  subtotal: number
  /** Cortesías registered inside this account, per (product, recipient). */
  courtesyLines: ReportLine[]
  /** Units given away inside this account. */
  courtesyCount: number
  /** List value of those cortesías (override ignored). */
  courtesyGifted: number
}

/**
 * Per-account breakdown of a shift's sales: which person was sold
 * which specific products. Loose comanda sales (account_id null) and
 * accounts without sales never appear. Cortesías keep their list price;
 * a sold line's override pins its price and keeps the catalog snapshot
 * for the strikethrough, matching the shift report's semantics.
 */
export function buildAccountReport(
  sales: SaleWithProduct[],
  accounts: Pick<Account, 'id' | 'name'>[],
): AccountReport[] {
  const names = new Map(accounts.map((a) => [a.id, a.name]))
  const byAccount = new Map<string, Map<string, ReportLine>>()
  const courtesiesByAccount = new Map<string, Map<string, ReportLine>>()

  for (const sale of sales) {
    if (sale.account_id === null) continue
    const target = sale.is_invitation
      ? getLineMap(courtesiesByAccount, sale.account_id)
      : getLineMap(byAccount, sale.account_id)
    // Sold lines group by product; cortesías also split by recipient, mirroring
    // the cortesías table so a gift row always names who received it.
    const recipient = sale.is_invitation
      ? (sale.courtesy_name ?? sale.vip_customers?.name ?? null)
      : null
    const groupKey = sale.is_invitation ? `${sale.product_id}|${recipient ?? ''}` : sale.product_id
    // Sold lines take the pinned override; cortesías keep list price: gifts are
    // never discounted by a price agreement.
    const effective = sale.is_invitation ? sale.unit_price : (sale.price_override ?? sale.unit_price)
    const line = getLine(target, groupKey, sale)
    line.quantity += sale.quantity
    line.subtotal += sale.quantity * effective
    line.unitPrice = effective
    if (!sale.is_invitation && sale.price_override !== null) {
      line.catalogUnitPrice = sale.unit_price
    }
    if (sale.is_invitation) line.recipient = recipient
    target.set(groupKey, line)
  }

  return [...new Set([...byAccount.keys(), ...courtesiesByAccount.keys()])]
    .map((accountId) => {
      const lines = [...(byAccount.get(accountId) ?? new Map<string, ReportLine>()).values()].sort(
        (a, b) => b.subtotal - a.subtotal,
      )
      const courtesyLines = [...(courtesiesByAccount.get(accountId) ?? new Map<string, ReportLine>()).values()].sort(
        (a, b) => b.subtotal - a.subtotal,
      )
      return {
        accountId,
        accountName: names.get(accountId) ?? 'Cuenta',
        lines,
        subtotal: lines.reduce((acc, l) => acc + l.subtotal, 0),
        courtesyLines,
        courtesyCount: courtesyLines.reduce((acc, l) => acc + l.quantity, 0),
        courtesyGifted: courtesyLines.reduce((acc, l) => acc + l.subtotal, 0),
      }
    })
    .sort((a, b) => b.subtotal - a.subtotal)
}

function getLineMap(
  container: Map<string, Map<string, ReportLine>>,
  accountId: string,
): Map<string, ReportLine> {
  let lines = container.get(accountId)
  if (!lines) {
    lines = new Map()
    container.set(accountId, lines)
  }
  return lines
}

function getLine(
  map: Map<string, ReportLine>,
  groupKey: string,
  sale: SaleWithProduct,
): ReportLine {
  return (
    map.get(groupKey) ?? {
      productId: sale.product_id,
      name: sale.products.name,
      quantity: 0,
      unitPrice: sale.unit_price,
      subtotal: 0,
    }
  )
}

/**
 * Per-product totals of the whole shift, destination-agnostic: how many units
 * of each product were sold (loose comanda + accounts) and how many were
 * gifted, plus the collected-money recap. The closing report renders this as
 * the final "Resumen del turno" section: each sale row is counted exactly
 * once because it is classified by its own snapshot (is_invitation) and
 * destination (account_id), never by which table displays it.
 */
export interface SummaryProductLine {
  productId: string
  name: string
  /** Units sold in the whole shift (loose + accounts), cortesías excluded. */
  soldQty: number
  /** Money collected for those units at effective prices (overrides respected). */
  soldMoney: number
  /** Units gifted in the whole shift (loose + accounts). */
  courtesyQty: number
  /** List value of those cortesías (override ignored). */
  courtesyGifted: number
}

export interface ShiftSummary {
  /** Per-product lines, biggest outflow (soldMoney + courtesyGifted) first. */
  lines: SummaryProductLine[]
  /** Money collected outside accounts at effective prices. */
  collectedLoose: number
  /** Units sold outside accounts (cortesías excluded). */
  looseUnits: number
  /** Money collected inside accounts at effective prices (cortesías excluded). */
  collectedAccounts: number
  /** Units sold inside accounts (cortesías excluded). */
  accountUnits: number
  /** collectedLoose + collectedAccounts. */
  collectedTotal: number
  /** Units gifted in the whole shift (loose + accounts). */
  courtesyCount: number
  /** List value of all cortesías in the shift (override ignored). */
  courtesyGifted: number
}

export function buildShiftSummary(sales: SaleWithProduct[]): ShiftSummary {
  const byProduct = new Map<string, SummaryProductLine>()
  let collectedLoose = 0
  let looseUnits = 0
  let collectedAccounts = 0
  let accountUnits = 0

  for (const sale of sales) {
    const line = byProduct.get(sale.product_id) ?? {
      productId: sale.product_id,
      name: sale.products.name,
      soldQty: 0,
      soldMoney: 0,
      courtesyQty: 0,
      courtesyGifted: 0,
    }
    if (sale.is_invitation) {
      // Courtesies are gifts at list price wherever they were served.
      line.courtesyQty += sale.quantity
      line.courtesyGifted += sale.quantity * sale.unit_price
    } else {
      const effective = sale.price_override ?? sale.unit_price
      line.soldQty += sale.quantity
      line.soldMoney += sale.quantity * effective
      if (sale.account_id === null) {
        collectedLoose += sale.quantity * effective
        looseUnits += sale.quantity
      } else {
        collectedAccounts += sale.quantity * effective
        accountUnits += sale.quantity
      }
    }
    byProduct.set(sale.product_id, line)
  }

  const lines = [...byProduct.values()].sort(
    (a, b) =>
      b.soldMoney + b.courtesyGifted - (a.soldMoney + a.courtesyGifted) ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  )
  const courtesyCount = lines.reduce((acc, l) => acc + l.courtesyQty, 0)
  const courtesyGifted = lines.reduce((acc, l) => acc + l.courtesyGifted, 0)
  return {
    lines,
    collectedLoose,
    looseUnits,
    collectedAccounts,
    accountUnits,
    collectedTotal: collectedLoose + collectedAccounts,
    courtesyCount,
    courtesyGifted,
  }
}

/**
 * Aggregates the raw sale rows of one shift into report lines.
 * Whole-shift totals (`sold`, `soldTotal`, `invitations`...) cover every
 * destination: the live shift screen and the history cards rely on them.
 * The closing report additionally reads the destination partitions
 * (`soldLoose`, `invitationsLoose`) and the per-account breakdown from
 * buildAccountReport, so the detail shows each sale row exactly once.
 * Cortesías are classified from the sale-level snapshot
 * (sale.is_invitation, taken at insert time), so later edits to the
 * product catalog never retroactively reclassify past sales, and they
 * are grouped per (product, recipient): the recipient is the
 * courtesy_name snapshot, falling back to the VIP embed for rows
 * recorded before the snapshot existed, and null shows as "Sin
 * identificar". Each sale keeps its own unit_price snapshot, so price
 * changes mid-shift are respected row by row. Cortesías are always
 * valued at list price: a price override never discounts a gift.
 */
export function buildShiftReport(sales: SaleWithProduct[]): ShiftReportData {
  const soldMap = new Map<string, ReportLine>()
  const invitationMap = new Map<string, ReportLine>()
  const soldLooseMap = new Map<string, ReportLine>()
  const invitationsLooseMap = new Map<string, ReportLine>()
  const adjustedMap = new Map<string, AdjustedLine>()

  for (const sale of sales) {
    // Sold lines group by product only; cortesías also split by recipient
    // (custom name, else VIP name, else null = unidentified).
    const recipient = sale.is_invitation
      ? (sale.courtesy_name ?? sale.vip_customers?.name ?? null)
      : null
    const groupKey = sale.is_invitation ? `${sale.product_id}|${recipient ?? ''}` : sale.product_id
    const effective = sale.is_invitation
      ? sale.unit_price
      : (sale.price_override ?? sale.unit_price)
    const target = sale.is_invitation ? invitationMap : soldMap
    const line = getLine(target, groupKey, sale)
    if (sale.is_invitation) line.recipient = recipient
    line.quantity += sale.quantity
    line.subtotal += sale.quantity * effective
    line.unitPrice = effective
    if (!sale.is_invitation && sale.price_override !== null) {
      line.catalogUnitPrice = sale.unit_price
    }
    target.set(groupKey, line)

    // Closing-report partitions: the loose comanda (account_id null) feeds its
    // own tables; account rows live only in the account breakdown.
    if (sale.account_id === null) {
      const looseMap = sale.is_invitation ? invitationsLooseMap : soldLooseMap
      const looseLine = getLine(looseMap, groupKey, sale)
      if (sale.is_invitation) looseLine.recipient = recipient
      looseLine.quantity += sale.quantity
      looseLine.subtotal += sale.quantity * effective
      looseLine.unitPrice = effective
      if (!sale.is_invitation && sale.price_override !== null) {
        looseLine.catalogUnitPrice = sale.unit_price
      }
      looseMap.set(groupKey, looseLine)
    }

    if (!sale.is_invitation && sale.price_override !== null && sale.price_override < sale.unit_price) {
      // One row per distinct (product, catalog price, agreed price): a row must
      // always reconcile quantity x prices with its stated discount.
      const adjustedKey = `${sale.product_id}|${sale.unit_price}|${sale.price_override}`
      const adjusted = adjustedMap.get(adjustedKey) ?? {
        productId: sale.product_id,
        name: sale.products.name,
        quantity: 0,
        catalogUnitPrice: sale.unit_price,
        effectiveUnitPrice: sale.price_override,
        discount: 0,
      }
      adjusted.quantity += sale.quantity
      adjusted.discount += sale.quantity * (sale.unit_price - sale.price_override)
      adjustedMap.set(adjustedKey, adjusted)
    }
  }

  const sold = [...soldMap.values()].sort((a, b) => b.subtotal - a.subtotal)
  const invitations = [...invitationMap.values()].sort((a, b) => b.quantity - a.quantity)
  const soldLoose = [...soldLooseMap.values()].sort((a, b) => b.subtotal - a.subtotal)
  const invitationsLoose = [...invitationsLooseMap.values()].sort((a, b) => b.subtotal - a.subtotal)
  const adjusted = [...adjustedMap.values()].sort((a, b) => b.discount - a.discount)

  return {
    sold,
    soldTotal: sold.reduce((acc, l) => acc + l.subtotal, 0),
    invitations,
    invitationsCount: invitations.reduce((acc, l) => acc + l.quantity, 0),
    giftedValue: invitations.reduce((acc, l) => acc + l.subtotal, 0),
    adjusted,
    discountTotal: adjusted.reduce((acc, l) => acc + l.discount, 0),
    soldLoose,
    invitationsLoose,
  }
}
