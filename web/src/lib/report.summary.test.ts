import { describe, expect, it } from 'vitest'
import { buildShiftSummary } from './report'
import type { SaleWithProduct } from './types'

function sale(overrides: Partial<SaleWithProduct>): SaleWithProduct {
  const base: SaleWithProduct = {
    id: 's1',
    shift_id: 'sh1',
    product_id: 'p1',
    quantity: 1,
    unit_price: 1000,
    is_invitation: false,
    vip_customer_id: null,
    courtesy_name: null,
    created_at: '2026-01-01T00:00:00Z',
    price_override: null,
    account_id: null,
    products: { name: 'Producto', price: 1000 },
  }
  return { ...base, ...overrides, price_override: overrides.price_override ?? null }
}

describe('buildShiftSummary', () => {
  it('merges loose and account sales of the same product into one line', () => {
    // 2 aguas en la comanda suelta + 3 en una cuenta: el desglose las una sola vez.
    const summary = buildShiftSummary([
      sale({ id: 's1', product_id: 'agua', quantity: 2, products: { name: 'Agua', price: 1000 } }),
      sale({ id: 's2', product_id: 'agua', quantity: 3, account_id: 'a1', products: { name: 'Agua', price: 1000 } }),
    ])
    expect(summary.lines).toEqual([
      { productId: 'agua', name: 'Agua', soldQty: 5, soldMoney: 5000, courtesyQty: 0, courtesyGifted: 0 },
    ])
    expect(summary.collectedLoose).toBe(2000)
    expect(summary.looseUnits).toBe(2)
    expect(summary.collectedAccounts).toBe(3000)
    expect(summary.accountUnits).toBe(3)
    expect(summary.collectedTotal).toBe(5000)
  })

  it('counts courtesías from every destination without double counting', () => {
    const summary = buildShiftSummary([
      sale({ id: 's1', product_id: 'fernet', is_invitation: true, quantity: 1, unit_price: 5000, products: { name: 'Fernet', price: 5000 } }),
      sale({
        id: 's2',
        product_id: 'fernet',
        is_invitation: true,
        courtesy_name: 'Marta',
        account_id: 'a1',
        quantity: 2,
        unit_price: 5000,
        price_override: 4500,
        products: { name: 'Fernet', price: 5000 },
      }),
      sale({ id: 's3', product_id: 'fernet', quantity: 1, unit_price: 5000, account_id: 'a1', products: { name: 'Fernet', price: 5000 } }),
    ])
    expect(summary.lines).toEqual([
      { productId: 'fernet', name: 'Fernet', soldQty: 1, soldMoney: 5000, courtesyQty: 3, courtesyGifted: 15000 },
    ])
    // The override is ignored for courtesías: they are gifted at list price.
    expect(summary.courtesyCount).toBe(3)
    expect(summary.courtesyGifted).toBe(15000)
  })

  it('totals collected money at the effective (overridden) price', () => {
    const summary = buildShiftSummary([
      sale({ id: 's1', quantity: 2, unit_price: 3000, price_override: 2500, products: { name: 'Cerveza', price: 3000 } }),
    ])
    expect(summary.lines[0].soldMoney).toBe(5000)
    expect(summary.collectedTotal).toBe(5000)
  })

  it('sorts lines by outflow value, biggest first, products with only courtesías last', () => {
    const summary = buildShiftSummary([
      sale({ id: 's1', product_id: 'agua', quantity: 2, products: { name: 'Agua', price: 1000 } }),
      sale({ id: 's2', product_id: 'fernet', is_invitation: true, quantity: 1, unit_price: 5000, products: { name: 'Fernet', price: 5000 } }),
      sale({ id: 's3', product_id: 'gin', quantity: 1, unit_price: 8000, products: { name: 'Gin', price: 8000 } }),
    ])
    expect(summary.lines.map((l) => l.name)).toEqual(['Gin', 'Fernet', 'Agua'])
  })

  it('empty shift produces empty totals', () => {
    const summary = buildShiftSummary([])
    expect(summary.lines).toEqual([])
    expect(summary.collectedTotal).toBe(0)
    expect(summary.courtesyCount).toBe(0)
  })
})
