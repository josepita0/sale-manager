import { buildAccountReport, buildShiftReport, buildShiftSummary } from './report'
import type { Account, SaleWithProduct, ShiftWithDetails } from './types'

/** Open account as fetched by the panel query: basic row + optional VIP embed. */
export type PanelAccountRef = Pick<Account, 'id' | 'name' | 'created_at'> & {
  vip_customers?: { name: string } | null
}

export interface PanelOpenAccount {
  accountId: string
  /** VIP name when the account belongs to a VIP customer, else the free name. */
  name: string
  isVip: boolean
  openedAt: string
  /** Units SOLD into the account (cortesías excluded). */
  itemCount: number
  courtesyCount: number
  courtesyGifted: number
  /** Money to collect at effective prices; cortesías excluded. */
  subtotal: number
}

export interface PanelShiftRow {
  shiftId: string
  bartenderName: string
  startedAt: string
  endedAt: string | null
  /** Money collected at effective prices, cortesías excluded. */
  collected: number
  courtesyCount: number
  courtesyGifted: number
}

export interface PanelToday {
  /** collectedLoose + collectedAccounts: all money of the day, cortesías excluded. */
  collected: number
  loose: number
  accounts: number
  courtesyCount: number
  courtesyGifted: number
  /** Money given away in price overrides (always ≥ 0). */
  discountTotal: number
  /** Units sold at an agreed price (sum of the adjusted lines' quantities). */
  discountUnits: number
}

export interface PanelData {
  /** Sum of every open account's collectable subtotal: the money at risk. */
  porCobrar: number
  /** Biggest subtotal first. */
  openAccounts: PanelOpenAccount[]
  activeShift: {
    shiftId: string
    bartenderName: string
    startedAt: string
    collected: number
    courtesyCount: number
  } | null
  today: PanelToday
  /** Closed shifts, newest first, each with its own totals. */
  recentShifts: PanelShiftRow[]
  /** Today's top products by money, capped at three. */
  topProducts: {
    productId: string
    name: string
    soldQty: number
    soldMoney: number
    courtesyQty: number
    courtesyGifted: number
  }[]
}

export interface PanelInput {
  openAccounts: PanelAccountRef[]
  /** Sales of those open accounts (any shift). */
  accountSales: SaleWithProduct[]
  /** The live shift with its sales embedded, or null when the bar is closed. */
  activeShift: ShiftWithDetails | null
  recentShifts: ShiftWithDetails[]
  /** Sales created today (local midnight onwards). */
  todaySales: SaleWithProduct[]
}

/**
 * Aggregates everything the Panel tab shows from rows already fetched by the
 * screen. Pure composition of the report builders, so the panel shares the
 * exact semantics of the closing report: sold money at effective prices
 * (price_override respected), cortesías valued at list price and never mixed
 * into collectable money, and an open account's "debt" being simply its
 * collectable subtotal (accounts carry no balance column).
 */
export function buildPanelData(input: PanelInput): PanelData {
  const { openAccounts, accountSales, activeShift, recentShifts, todaySales } = input

  const reports = buildAccountReport(accountSales, openAccounts)
  const reportById = new Map(reports.map((r) => [r.accountId, r]))
  const tickets = openAccounts
    .map((account) => {
      const report = reportById.get(account.id)
      return {
        accountId: account.id,
        name: account.vip_customers?.name ?? account.name,
        isVip: account.vip_customers != null,
        openedAt: account.created_at,
        itemCount:
          report?.lines.reduce((acc, line) => acc + line.quantity, 0) ?? 0,
        courtesyCount: report?.courtesyCount ?? 0,
        courtesyGifted: report?.courtesyGifted ?? 0,
        subtotal: report?.subtotal ?? 0,
      }
    })
    .sort((a, b) => b.subtotal - a.subtotal)
  const porCobrar = tickets.reduce((acc, ticket) => acc + ticket.subtotal, 0)

  const activeReport = activeShift ? buildShiftReport(activeShift.sales) : null
  const activeShiftRow =
    activeShift && activeReport
      ? {
          shiftId: activeShift.id,
          bartenderName: activeShift.profiles?.full_name || 'Bartender',
          startedAt: activeShift.started_at,
          collected: activeReport.soldTotal,
          courtesyCount: activeReport.invitationsCount,
        }
      : null

  const todaySummary = buildShiftSummary(todaySales)
  const todayReport = buildShiftReport(todaySales)

  const recentShiftRows = recentShifts.map((shiftRow) => {
    const report = buildShiftReport(shiftRow.sales)
    return {
      shiftId: shiftRow.id,
      bartenderName: shiftRow.profiles?.full_name || 'Bartender',
      startedAt: shiftRow.started_at,
      endedAt: shiftRow.ended_at,
      collected: report.soldTotal,
      courtesyCount: report.invitationsCount,
      courtesyGifted: report.giftedValue,
    }
  })

  const topProducts = todaySummary.lines.slice(0, 3).map((line) => ({
    productId: line.productId,
    name: line.name,
    soldQty: line.soldQty,
    soldMoney: line.soldMoney,
    courtesyQty: line.courtesyQty,
    courtesyGifted: line.courtesyGifted,
  }))

  return {
    porCobrar,
    openAccounts: tickets,
    activeShift: activeShiftRow,
    today: {
      collected: todaySummary.collectedTotal,
      loose: todaySummary.collectedLoose,
      accounts: todaySummary.collectedAccounts,
      courtesyCount: todaySummary.courtesyCount,
      courtesyGifted: todaySummary.courtesyGifted,
      discountTotal: todayReport.discountTotal,
      discountUnits: todayReport.adjusted.reduce((acc, line) => acc + line.quantity, 0),
    },
    recentShifts: recentShiftRows,
    topProducts,
  }
}
