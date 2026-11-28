import { describe, expect, it } from 'vitest'
import { buildPanelData } from './panel'
import type { SaleWithProduct, ShiftWithDetails } from './types'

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
    created_at: '2026-01-01T21:00:00Z',
    price_override: null,
    account_id: null,
    products: { name: 'Producto', price: 1000 },
  }
  return { ...base, ...overrides, price_override: overrides.price_override ?? null }
}

function shift(overrides: Partial<ShiftWithDetails>): ShiftWithDetails {
  const base: ShiftWithDetails = {
    id: 'sh1',
    bartender_id: 'b1',
    started_at: '2026-01-01T20:00:00Z',
    ended_at: null,
    status: 'open',
    profiles: { full_name: 'Maxi Beltrán' },
    sales: [],
  }
  return { ...base, ...overrides }
}

function input(overrides: Partial<Parameters<typeof buildPanelData>[0]> = {}) {
  return {
    openAccounts: [],
    accountSales: [],
    activeShift: null,
    recentShifts: [],
    todaySales: [],
    ...overrides,
  }
}

describe('buildPanelData — cuentas abiertas (por cobrar)', () => {
  it('sums the collectable subtotal of every open account, gifts excluded from the money', () => {
    const data = buildPanelData(
      input({
        openAccounts: [
          {
            id: 'a1',
            name: 'Mesa 5',
            created_at: '2026-01-01T21:05:00Z',
            vip_customers: { name: 'Valentina Rossi' },
          },
          { id: 'a2', name: 'Juan Paz', created_at: '2026-01-01T21:31:00Z' },
        ],
        accountSales: [
          sale({ id: 's1', account_id: 'a1', quantity: 2, unit_price: 500, products: { name: 'Cerveza', price: 500 } }),
          sale({
            id: 's2',
            account_id: 'a1',
            quantity: 1,
            unit_price: 500,
            is_invitation: true,
            vip_customer_id: 'v1',
            products: { name: 'Cerveza', price: 500 },
          }),
          sale({
            id: 's3',
            account_id: 'a2',
            quantity: 3,
            unit_price: 1000,
            price_override: 800,
            products: { name: 'Fernet', price: 1000 },
          }),
        ],
      }),
    )

    // Juan Paz 3×800 = 2400 (override respected) + Valentina 2×500 = 1000; la
    // cortesía de la cuenta de Valentina no suma plata a cobrar.
    expect(data.porCobrar).toBe(3400)
    expect(data.openAccounts).toEqual([
      {
        accountId: 'a2',
        name: 'Juan Paz',
        isVip: false,
        openedAt: '2026-01-01T21:31:00Z',
        itemCount: 3,
        courtesyCount: 0,
        courtesyGifted: 0,
        subtotal: 2400,
      },
      {
        accountId: 'a1',
        name: 'Valentina Rossi',
        isVip: true,
        openedAt: '2026-01-01T21:05:00Z',
        itemCount: 2,
        courtesyCount: 1,
        courtesyGifted: 500,
        subtotal: 1000,
      },
    ])
  })

  it('keeps an open account without sales as a real 0 ticket', () => {
    const data = buildPanelData(
      input({
        openAccounts: [{ id: 'a9', name: 'Cuenta nueva', created_at: '2026-01-01T22:00:00Z' }],
      }),
    )
    expect(data.porCobrar).toBe(0)
    expect(data.openAccounts).toEqual([
      {
        accountId: 'a9',
        name: 'Cuenta nueva',
        isVip: false,
        openedAt: '2026-01-01T22:00:00Z',
        itemCount: 0,
        courtesyCount: 0,
        courtesyGifted: 0,
        subtotal: 0,
      },
    ])
  })
})

describe('buildPanelData — turno activo', () => {
  it('collects the live shift totals at effective prices', () => {
    const data = buildPanelData(
      input({
        activeShift: shift({
          sales: [
            sale({ id: 's1', quantity: 2, unit_price: 1000, price_override: 800 }),
            sale({ id: 's2', quantity: 1, unit_price: 1000, is_invitation: true, courtesy_name: 'Agus' }),
          ],
        }),
      }),
    )
    expect(data.activeShift).toEqual({
      shiftId: 'sh1',
      bartenderName: 'Maxi Beltrán',
      startedAt: '2026-01-01T20:00:00Z',
      collected: 1600,
      courtesyCount: 1,
    })
  })

  it('renders no active shift when the bar is closed', () => {
    expect(buildPanelData(input()).activeShift).toBeNull()
  })
})

describe('buildPanelData — números de hoy', () => {
  it('splits collected loose vs accounts, counts discounts and courtesies apart', () => {
    const data = buildPanelData(
      input({
        todaySales: [
          sale({ id: 's1', quantity: 2, unit_price: 1000 }),
          sale({ id: 's2', account_id: 'a1', quantity: 3, unit_price: 1000, price_override: 700 }),
          sale({ id: 's3', quantity: 1, unit_price: 500, is_invitation: true, courtesy_name: 'Agus' }),
        ],
      }),
    )
    expect(data.today).toEqual({
      collected: 4100, // 2000 suelto + 2100 en cuentas, cortesía excluida
      loose: 2000,
      accounts: 2100,
      courtesyCount: 1,
      courtesyGifted: 500,
      discountTotal: 900, // (1000 − 700) × 3
      discountUnits: 3,
    })
  })
})

describe('buildPanelData — turnos recientes y top productos', () => {
  it('maps each closed shift to its own totals', () => {
    const data = buildPanelData(
      input({
        recentShifts: [
          shift({
            id: 'sh2',
            status: 'closed',
            ended_at: '2026-01-01T03:12:00Z',
            sales: [sale({ id: 's1', quantity: 2, unit_price: 1000 }), sale({ id: 's2', quantity: 1, unit_price: 640, is_invitation: true })],
          }),
          shift({ id: 'sh3', status: 'closed', ended_at: '2026-01-01T02:40:00Z', profiles: { full_name: 'Lucía Ferrari' } }),
        ],
      }),
    )
    expect(data.recentShifts).toEqual([
      {
        shiftId: 'sh2',
        bartenderName: 'Maxi Beltrán',
        startedAt: '2026-01-01T20:00:00Z',
        endedAt: '2026-01-01T03:12:00Z',
        collected: 2000,
        courtesyCount: 1,
        courtesyGifted: 640,
      },
      {
        shiftId: 'sh3',
        bartenderName: 'Lucía Ferrari',
        startedAt: '2026-01-01T20:00:00Z',
        endedAt: '2026-01-01T02:40:00Z',
        collected: 0,
        courtesyCount: 0,
        courtesyGifted: 0,
      },
    ])
  })

  it('ranks top products of today by money and caps the list at three', () => {
    const data = buildPanelData(
      input({
        todaySales: [
          sale({ id: 's1', product_id: 'cerv', quantity: 2, unit_price: 1000, products: { name: 'Cerveza', price: 1000 } }),
          sale({ id: 's2', product_id: 'gin', quantity: 1, unit_price: 5000, products: { name: 'Gin', price: 5000 } }),
          sale({ id: 's3', product_id: 'agua', quantity: 1, unit_price: 900, products: { name: 'Agua', price: 900 } }),
          sale({ id: 's4', product_id: 'vino', quantity: 1, unit_price: 4000, products: { name: 'Vino', price: 4000 } }),
        ],
      }),
    )
    expect(data.topProducts.map((l) => l.name)).toEqual(['Gin', 'Vino', 'Cerveza'])
    expect(data.topProducts).toHaveLength(3)
  })
})
