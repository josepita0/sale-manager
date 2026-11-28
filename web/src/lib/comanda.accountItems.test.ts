import { describe, expect, it } from 'vitest'
import { accountItemRows, linesSignature } from './comanda'
import type { TicketLine } from './comanda'

function line(overrides: Partial<TicketLine>): TicketLine {
  return {
    key: 'k1',
    productId: 'p1',
    name: 'Cerveza',
    price: 1000,
    is_invitation: false,
    vipCustomerId: null,
    accountId: 'a1',
    qty: 1,
    ...overrides,
  }
}

describe('accountItemRows', () => {
  it('maps pending account lines to insert rows with resolved courtesy names', () => {
    const rows = accountItemRows(
      'sh1',
      'a1',
      [
        line({ productId: 'p1', qty: 3, priceOverride: 800 }),
        line({
          key: 'k2',
          productId: 'p2',
          name: 'Gin',
          price: 5000,
          is_invitation: true,
          vipCustomerId: 'v1',
          guestName: 'Agus',
        }),
      ],
      (vipId) => (vipId === 'v1' ? 'Valentina Rossi' : null),
    )
    expect(rows).toEqual([
      {
        shift_id: 'sh1',
        account_id: 'a1',
        product_id: 'p1',
        quantity: 3,
        unit_price: 1000,
        price_override: 800,
        is_invitation: false,
        vip_customer_id: null,
        courtesy_name: null,
      },
      {
        shift_id: 'sh1',
        account_id: 'a1',
        product_id: 'p2',
        quantity: 1,
        unit_price: 5000,
        price_override: null,
        is_invitation: true,
        vip_customer_id: 'v1',
        // El nombre tipeado gana sobre el VIP, igual que en el insert de ventas.
        courtesy_name: 'Agus',
      },
    ])
  })
})

describe('linesSignature', () => {
  const base = [line({ key: 'k1', productId: 'p1', qty: 2, priceOverride: 800 })]

  it('is stable for the same pending content in any order', () => {
    const other = [
      line({ key: 'k2', productId: 'p2', qty: 1 }),
      line({ key: 'k1', productId: 'p1', qty: 2, priceOverride: 800 }),
    ]
    expect(linesSignature(base)).toBe(linesSignature([...base].reverse()))
    expect(linesSignature(base)).not.toBe(linesSignature(other))
  })

  it('changes when quantity, price or destination change', () => {
    expect(linesSignature(base)).not.toBe(linesSignature([line({ qty: 3 })]))
    expect(linesSignature(base)).not.toBe(linesSignature([line({ priceOverride: 900 })]))
    expect(linesSignature(base)).not.toBe(linesSignature([line({ accountId: null })]))
  })
})
