import { describe, expect, it } from 'vitest'
import { buildShiftReport } from './report'
import type { SaleWithProduct } from './types'

function makeSale(overrides: Partial<SaleWithProduct> & { product_id: string }): SaleWithProduct {
  const { product_id, ...rest } = overrides
  return {
    id: `sale-${product_id}-${Math.random().toString(36).slice(2)}`,
    shift_id: 'shift-1',
    product_id,
    quantity: 1,
    unit_price: 1000,
    is_invitation: false,
    vip_customer_id: null,
    courtesy_name: null,
    account_id: null,
    created_at: '2024-01-01T00:00:00Z',
    products: { name: 'Producto', price: 1000 },
    ...rest,
    price_override: rest.price_override ?? null,
  }
}

describe('buildShiftReport', () => {
  it('reporte vacío cuando no hay ventas', () => {
    const report = buildShiftReport([])
    expect(report.sold).toEqual([])
    expect(report.soldTotal).toBe(0)
    expect(report.invitations).toEqual([])
    expect(report.invitationsCount).toBe(0)
    expect(report.giftedValue).toBe(0)
  })

  it('agrupa cantidades por producto y calcula subtotales y total', () => {
    const report = buildShiftReport([
      makeSale({ product_id: 'cerveza', products: { name: 'Cerveza', price: 3500 }, quantity: 3, unit_price: 3500 }),
      makeSale({ product_id: 'gin', products: { name: 'Gin Tonic', price: 5500 }, quantity: 1, unit_price: 5500 }),
      makeSale({ product_id: 'cerveza', products: { name: 'Cerveza', price: 3500 }, quantity: 2, unit_price: 3500 }),
    ])
    expect(report.sold).toHaveLength(2)
    const cerveza = report.sold.find((l) => l.name === 'Cerveza')
    expect(cerveza?.quantity).toBe(5)
    expect(cerveza?.subtotal).toBe(17500)
    const gin = report.sold.find((l) => l.name === 'Gin Tonic')
    expect(gin?.quantity).toBe(1)
    expect(gin?.subtotal).toBe(5500)
    expect(report.soldTotal).toBe(23000)
    expect(report.invitationsCount).toBe(0)
  })

  it('separa las cortesías de las ventas y calcula el valor regalado', () => {
    const report = buildShiftReport([
      makeSale({ product_id: 'cerveza', products: { name: 'Cerveza', price: 3500 }, quantity: 2, unit_price: 3500 }),
      makeSale({ product_id: 'cortesia-trago', products: { name: 'Cortesía Trago', price: 5000 }, is_invitation: true, quantity: 1, unit_price: 5000 }),
      makeSale({ product_id: 'cortesia-cerveza', products: { name: 'Cortesía Cerveza', price: 3500 }, is_invitation: true, quantity: 2, unit_price: 3500 }),
    ])
    expect(report.sold).toHaveLength(1)
    expect(report.soldTotal).toBe(7000)
    expect(report.invitations).toHaveLength(2)
    expect(report.invitationsCount).toBe(3)
    expect(report.giftedValue).toBe(12000)
  })

  it('clasifica desde el snapshot de la venta: el flag del producto no afecta el reporte', () => {
    // The product row now says "sold" for the cortesia product and
    // "invitation" for cerveza, but the sale snapshots decide.
    const report = buildShiftReport([
      makeSale({ product_id: 'cerveza', products: { name: 'Cerveza', price: 3500 }, quantity: 2, unit_price: 3500, is_invitation: true }),
      makeSale({ product_id: 'cortesia-trago', products: { name: 'Cortesía Trago', price: 5000 }, is_invitation: false, quantity: 1, unit_price: 5000 }),
    ])
    expect(report.sold).toHaveLength(1)
    expect(report.sold[0].name).toBe('Cortesía Trago')
    expect(report.soldTotal).toBe(5000)
    expect(report.invitations).toHaveLength(1)
    expect(report.invitations[0].name).toBe('Cerveza')
    expect(report.invitationsCount).toBe(2)
    expect(report.giftedValue).toBe(7000)
  })

  it('un mismo producto puede aparecer vendido y regalado en el mismo turno', () => {
    const report = buildShiftReport([
      makeSale({ product_id: 'cerveza', products: { name: 'Cerveza', price: 3500 }, quantity: 2, unit_price: 3500, is_invitation: false }),
      makeSale({ product_id: 'cerveza', products: { name: 'Cerveza', price: 3500 }, quantity: 1, unit_price: 3500, is_invitation: true }),
    ])
    expect(report.sold).toHaveLength(1)
    expect(report.sold[0].quantity).toBe(2)
    expect(report.soldTotal).toBe(7000)
    expect(report.invitations).toHaveLength(1)
    expect(report.invitations[0].quantity).toBe(1)
    expect(report.invitationsCount).toBe(1)
  })

  it('usa el precio registrado en cada venta cuando cambió a mitad del turno', () => {
    const report = buildShiftReport([
      makeSale({ product_id: 'cerveza', products: { name: 'Cerveza', price: 3500 }, quantity: 2, unit_price: 3000 }),
      makeSale({ product_id: 'cerveza', products: { name: 'Cerveza', price: 3500 }, quantity: 1, unit_price: 3500 }),
    ])
    const cerveza = report.sold[0]
    expect(cerveza.quantity).toBe(3)
    expect(cerveza.subtotal).toBe(9500)
    expect(cerveza.unitPrice).toBe(3500)
    expect(report.soldTotal).toBe(9500)
  })

  it('cortesías del mismo producto se separan por destinatario', () => {
    const report = buildShiftReport([
      makeSale({ product_id: 'trago', products: { name: 'Trago', price: 5000 }, is_invitation: true, courtesy_name: 'Juan', quantity: 1, unit_price: 5000 }),
      makeSale({ product_id: 'trago', products: { name: 'Trago', price: 5000 }, is_invitation: true, vip_customer_id: 'vip-1', vip_customers: { name: 'Ana' }, quantity: 2, unit_price: 5000 }),
      makeSale({ product_id: 'trago', products: { name: 'Trago', price: 5000 }, is_invitation: true, quantity: 1, unit_price: 5000 }),
    ])
    expect(report.invitations).toHaveLength(3)
    expect(report.invitations.find((l) => l.recipient === 'Juan')?.quantity).toBe(1)
    // Legacy row without snapshot: the VIP join names the recipient.
    expect(report.invitations.find((l) => l.recipient === 'Ana')?.quantity).toBe(2)
    expect(report.invitations.find((l) => l.recipient === null)?.quantity).toBe(1)
    expect(report.invitationsCount).toBe(4)
    expect(report.giftedValue).toBe(20000)
  })

  it('el nombre custom de la cortesía tiene prioridad sobre el nombre del VIP', () => {
    const report = buildShiftReport([
      makeSale({ product_id: 'trago', is_invitation: true, courtesy_name: 'Mesa 4', vip_customer_id: 'vip-1', vip_customers: { name: 'Ana' }, quantity: 1 }),
    ])
    expect(report.invitations[0].recipient).toBe('Mesa 4')
  })

  it('cortesías con el mismo destinatario se agrupan aunque lleguen en filas separadas', () => {
    const report = buildShiftReport([
      makeSale({ product_id: 'trago', is_invitation: true, courtesy_name: 'Juan', quantity: 1 }),
      makeSale({ product_id: 'trago', is_invitation: true, courtesy_name: 'Juan', quantity: 1 }),
    ])
    expect(report.invitations).toHaveLength(1)
    expect(report.invitations[0].recipient).toBe('Juan')
    expect(report.invitations[0].quantity).toBe(2)
  })

  it('no mezcla las ventas en cuentas con la tabla de ventas del detalle', () => {
    const report = buildShiftReport([
      makeSale({ product_id: 'agua', products: { name: 'Agua', price: 1000 }, quantity: 2, unit_price: 1000 }),
      makeSale({ product_id: 'agua', products: { name: 'Agua', price: 1000 }, quantity: 3, unit_price: 1000, account_id: 'a1' }),
    ])
    expect(report.soldLoose).toEqual([
      { productId: 'agua', name: 'Agua', quantity: 2, unitPrice: 1000, subtotal: 2000 },
    ])
  })

  it('las cortesías en cuentas quedan fuera de la tabla de cortesías del detalle', () => {
    const report = buildShiftReport([
      makeSale({ product_id: 'trago', is_invitation: true, courtesy_name: 'Juan', quantity: 1, unit_price: 5000 }),
      makeSale({ product_id: 'cerveza', is_invitation: true, courtesy_name: 'VIP Ana', account_id: 'a1', quantity: 2, unit_price: 3500 }),
    ])
    expect(report.invitationsLoose).toHaveLength(1)
    expect(report.invitationsLoose[0].recipient).toBe('Juan')
    expect(report.invitations).toHaveLength(2)
    expect(report.invitationsCount).toBe(3)
  })
})
