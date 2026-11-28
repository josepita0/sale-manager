import { describe, expect, it } from 'vitest'
import { buildAccountReport, buildShiftReport, buildShiftSummary } from './report'
import type { Account, SaleWithProduct } from './types'

const account = (id: string, name: string): Account => ({
  id,
  shift_id: 'shift-1',
  name,
  vip_customer_id: null,
  status: 'open',
  created_at: '',
})

function sale(overrides: Partial<SaleWithProduct> & { id: string; product_id: string }): SaleWithProduct {
  const base: SaleWithProduct = {
    shift_id: 'shift-1',
    quantity: 1,
    unit_price: 1000,
    is_invitation: false,
    vip_customer_id: null,
    courtesy_name: null,
    price_override: null,
    account_id: null,
    created_at: '',
    products: { name: 'Producto', price: 1000 },
    ...overrides,
  }
  return base
}

const accounts = [account('a1', 'Mesa 3')]

describe('S27 reconciliation across the three report APIs', () => {
  it('2 aguas sueltas + 3 aguas en cuenta: cada fila aparece una sola vez y todo suma', () => {
    const sales = [
      sale({ id: 's1', product_id: 'agua', products: { name: 'Agua', price: 1000 } }),
      sale({ id: 's2', product_id: 'agua', quantity: 2, products: { name: 'Agua', price: 1000 } }),
      sale({ id: 's3', product_id: 'agua', quantity: 3, account_id: 'a1', products: { name: 'Agua', price: 1000 } }),
    ]
    const detail = buildShiftReport(sales)
    const accs = buildAccountReport(sales, accounts)
    const summary = buildShiftSummary(sales)

    // Detail partitions: only the loose units in soldLoose...
    expect(detail.soldLoose).toEqual([
      { productId: 'agua', name: 'Agua', quantity: 3, unitPrice: 1000, subtotal: 3000 },
    ])
    // ...only the account units in the account breakdown...
    expect(accs).toHaveLength(1)
    expect(accs[0].lines).toEqual([
      { productId: 'agua', name: 'Agua', quantity: 3, unitPrice: 1000, subtotal: 3000 },
    ])
    expect(accs[0].subtotal).toBe(3000)
    // ...and the whole shift exactly once in the summary totals.
    expect(summary.lines).toEqual([
      { productId: 'agua', name: 'Agua', soldQty: 6, soldMoney: 6000, courtesyQty: 0, courtesyGifted: 0 },
    ])
    // Cross-API invariant: partitions tile the whole-shift totals.
    expect(detail.soldLoose[0].subtotal + accs[0].subtotal).toBe(detail.soldTotal)
    expect(detail.soldLoose[0].subtotal + accs[0].subtotal).toBe(summary.collectedTotal)
    expect(
      detail.soldLoose.reduce((acc, l) => acc + l.quantity, 0) +
        accs.reduce((_acc, a) => a.lines.reduce((s, l) => s + l.quantity, 0), 0),
    ).toBe(detail.sold.reduce((acc, l) => acc + l.quantity, 0))
  })

  it('cortesías sueltas y de cuenta cuadran con el total de cortesías del turno', () => {
    const sales = [
      sale({ id: 's1', product_id: 'fernet', is_invitation: true, courtesy_name: 'Juan', unit_price: 5000, products: { name: 'Fernet', price: 5000 } }),
      sale({ id: 's2', product_id: 'fernet', is_invitation: true, courtesy_name: 'Marta', account_id: 'a1', quantity: 2, unit_price: 5000, price_override: 4500, products: { name: 'Fernet', price: 5000 } }),
      sale({ id: 's3', product_id: 'agua', quantity: 2, products: { name: 'Agua', price: 1000 } }),
    ]
    const detail = buildShiftReport(sales)
    const accs = buildAccountReport(sales, accounts)
    const summary = buildShiftSummary(sales)

    // Loose courtesías only in the cortesías section...
    expect(detail.invitationsLoose.length).toBe(1)
    expect(detail.invitationsLoose[0].quantity).toBe(1)
    // ...account courtesías only inside the account (override ignored, list price)...
    expect(accs[0].lines).toEqual([])
    expect(accs[0].subtotal).toBe(0)
    expect(accs[0].courtesyCount).toBe(2)
    expect(accs[0].courtesyGifted).toBe(10000) // 2 × 5000 list, per-unit override ignored for gifts
    // ...and the whole shift counted once in the summary and the detail totals.
    expect(detail.invitationsCount).toBe(3)
    expect(summary.courtesyCount).toBe(3)
    expect(
      detail.invitationsLoose.reduce((acc, l) => acc + l.quantity, 0) +
        accs.reduce((acc, a) => acc + a.courtesyCount, 0),
    ).toBe(detail.invitationsCount)
    expect(
      detail.soldLoose.reduce((acc, l) => acc + l.quantity, 0) +
        accs.reduce((_acc, a) => a.lines.reduce((s, l) => s + l.quantity, 0), 0),
    ).toBe(summary.lines.reduce((acc, l) => acc + l.soldQty, 0))
    expect(summary.collectedTotal).toBe(2000)
  })
})
