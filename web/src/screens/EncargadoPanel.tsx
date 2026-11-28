import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { buildPanelData, type PanelAccountRef, type PanelData } from '../lib/panel'
import { formatDateTime, formatMoney, formatTime } from '../lib/format'
import { ScreenHead, SectionLabel } from '../components/ScreenHead'
import { ListRowsSkeleton } from './skeleton'
import type { SaleWithProduct, ShiftWithDetails } from '../lib/types'

interface Props {
  /** The accounts UI lives inside the turno tab; the hero button jumps there. */
  onGoAccounts: () => void
  /** The recent-shift rows jump to the turnos history. */
  onOpenShifts: () => void
}

/**
 * Panel tab (design/dashboard-gestion/03): the money at risk leads
 * (open accounts' collectable subtotal), then the live shift, today's
 * numbers, and only afterwards the secondary lists. Read-only overview
 * for manager and admin; bartenders never see this tab.
 */
export function PanelTab({ onGoAccounts, onOpenShifts }: Props) {
  const [data, setData] = useState<PanelData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [updatedAt, setUpdatedAt] = useState<string | null>(null)

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function load() {
    setError(null)
    const dayStart = new Date()
    dayStart.setHours(0, 0, 0, 0)

    // Cuentas abiertas con sus ítems pendientes (account_items) y ventas
    // embebidas en una sola lectura: la lista y el monto comparten fuente.
    const { data: accountRows, error: accountsError } = await supabase
      .from('accounts')
      .select(
        '*, vip_customers(name), account_items(*, products(name, price), vip_customers(name)), sales(*, products(name, price), vip_customers(name))',
      )
      .eq('status', 'open')
      .order('created_at')
    if (accountsError) {
      setError('No se pudieron cargar los números del panel: ' + accountsError.message)
      return
    }
    const accountRowsTyped = (accountRows ?? []) as unknown as Array<
      PanelAccountRef & { sales?: SaleWithProduct[]; account_items?: SaleWithProduct[] }
    >
    const openAccounts: PanelAccountRef[] = accountRowsTyped.map(
      ({ sales: _embeddedSales, account_items: _embeddedItems, ...account }) => account,
    )
    // Pendientes (account_items, el espejo que escribe la comanda) + ventas ya
    // registradas contra cuentas abiertas (cierre fallido): la misma lógica de
    // reportes las consume igual y cada fila cuenta una sola vez por account_id.
    const accountSales: SaleWithProduct[] = [
      ...accountRowsTyped.flatMap((row) =>
        (row.account_items ?? []).map((item) => ({ ...item, account_id: row.id })),
      ),
      ...accountRowsTyped.flatMap((row) => row.sales ?? []),
    ]

    const [activeRes, recentRes, todayRes] = await Promise.all([
      supabase
        .from('shifts')
        .select('*, profiles(full_name), sales(*, products(name, price))')
        .eq('status', 'open')
        .limit(1)
        .maybeSingle(),
      supabase
        .from('shifts')
        .select('*, profiles(full_name), sales(*, products(name, price))')
        .eq('status', 'closed')
        .order('started_at', { ascending: false })
        .limit(10),
      supabase
        .from('sales')
        .select('*, products(name, price), vip_customers(name)')
        .gte('created_at', dayStart.toISOString()),
    ])

    const firstError = activeRes.error ?? recentRes.error ?? todayRes.error
    if (firstError) {
      setError('No se pudieron cargar los números del panel: ' + firstError.message)
      return
    }

    setData(
      buildPanelData({
        openAccounts,
        accountSales,
        activeShift: (activeRes.data ?? null) as unknown as ShiftWithDetails | null,
        recentShifts: (recentRes.data ?? []) as unknown as ShiftWithDetails[],
        todaySales: (todayRes.data ?? []) as unknown as SaleWithProduct[],
      }),
    )
    setUpdatedAt(formatTime(new Date().toISOString()))
  }

  return (
    <main className="mx-auto max-w-3xl px-5 pt-4">
      <ScreenHead title="Panel" subtitle={updatedAt ? `Hoy · actualizado ${updatedAt}` : 'Hoy'} />
      {error && (
        <p className="anim-slide-down mb-3 rounded-lg border border-rojo/40 bg-rojo/5 px-3 py-2 text-sm text-rojo">
          {error}
        </p>
      )}

      {data === null ? (
        <ListRowsSkeleton label="Cargando panel" rows={6} />
      ) : (
        <>
          {/* El dinero en riesgo arriba de todo (jerarquía del artboard 03). */}
          <section
            aria-label="Por cobrar ahora"
            className="rounded-lg bg-tinta p-4 text-carta shadow-[0_6px_18px_rgba(60,45,20,0.18)]"
          >
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-carta/70">
              Por cobrar ahora
            </p>
            <p className="mt-1.5 font-mono text-[40px] font-bold leading-none tabular-nums">
              {formatMoney(data.porCobrar)}
            </p>
            <p className="mt-1.5 text-xs text-carta/70">
              {data.openAccounts.length > 0
                ? `${data.openAccounts.length} ${
                    data.openAccounts.length === 1 ? 'cuenta abierta' : 'cuentas abiertas'
                  } · VIP y fiadas`
                : 'Sin cuentas abiertas · todo cobrado'}
            </p>
            <button
              type="button"
              onClick={onGoAccounts}
              className="mt-3.5 min-h-11 rounded-lg bg-papel px-5 text-[13px] font-bold uppercase tracking-[0.05em] text-tinta"
            >
              Ir a las cuentas
            </button>
          </section>

          {data.activeShift ? (
            <p className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-hair bg-carta px-4 py-3 shadow-[0_6px_18px_rgba(60,45,20,0.10)]">
              <span className="text-[13px] font-semibold text-tinta">
                <span className="align-middle">
                  <span
                    aria-hidden="true"
                    className="mr-2 inline-block h-[7px] w-[7px] animate-pulse rounded-full bg-verde align-middle motion-reduce:animate-none"
                  />
                  Turno activo — {data.activeShift.bartenderName}
                </span>
                <span className="mt-0.5 block font-mono text-[11px] font-normal tabular-nums text-tinta-suave">
                  abrió {formatTime(data.activeShift.startedAt)}
                </span>
              </span>
              <span className="text-right font-mono text-base font-bold tabular-nums text-tinta">
                {formatMoney(data.activeShift.collected)}
                <small className="block font-sans text-[10px] font-normal uppercase tracking-[0.1em] text-tinta-suave">
                  su turno
                </small>
              </span>
            </p>
          ) : (
            <p className="mt-3 rounded-lg border border-hair bg-carta px-4 py-3 text-[13px] text-tinta-suave shadow-[0_6px_18px_rgba(60,45,20,0.10)]">
              Sin turno activo ahora
            </p>
          )}

          <div className="mt-3 grid grid-cols-3 gap-2.5" aria-label="Números de hoy">
            <MiniCard label="Recaudado" value={formatMoney(data.today.collected)} meta="hoy" />
            <MiniCard
              label="Cortesías"
              value={formatMoney(data.today.courtesyGifted)}
              meta={`${data.today.courtesyCount} unidades`}
              gift
            />
            <MiniCard
              label="Descuentos"
              value={formatMoney(-data.today.discountTotal)}
              meta={`${data.today.discountUnits} u. con precio acordado`}
            />
          </div>

          <section className="mt-5" aria-label="Cuentas abiertas por cobrar">
            <SectionLabel>Cuentas abiertas · cobrar antes del cierre</SectionLabel>
            {data.openAccounts.length === 0 ? (
              <p className="py-3 text-sm text-tinta-suave">No hay cuentas abiertas.</p>
            ) : (
              data.openAccounts.map((ticket) => (
                <div
                  key={ticket.accountId}
                  className="relative mt-2.5 rounded-lg border border-hair bg-carta px-4 py-3 shadow-[0_6px_18px_rgba(60,45,20,0.10)]"
                >
                  {/* Corte de comanda: línea punteada junto al borde superior. */}
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-4 top-0 border-t-2 border-dashed border-hair-fuerte"
                  />
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-sm font-semibold text-tinta">
                      {ticket.name}{' '}
                      <span className="ml-1 inline-block rounded-full border border-hair-fuerte bg-crema px-2 py-0.5 align-middle text-[9px] font-bold uppercase tracking-[0.1em] text-tinta-suave">
                        {ticket.isVip ? 'VIP' : 'Fiada'}
                      </span>
                    </p>
                    <p className="font-mono text-xl font-bold tabular-nums text-tinta">
                      {formatMoney(ticket.subtotal)}
                    </p>
                  </div>
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-tinta-suave">
                    abierta {formatTime(ticket.openedAt)} ·{' '}
                    {ticket.itemCount === 1 ? '1 ítem' : `${ticket.itemCount} ítems`}
                    {ticket.courtesyCount > 0 &&
                      ` · ${ticket.courtesyCount} ${
                        ticket.courtesyCount === 1 ? 'cortesía' : 'cortesías'
                      } (−${formatMoney(ticket.courtesyGifted)})`}
                  </p>
                </div>
              ))
            )}
          </section>

          <section className="mt-5" aria-label="Últimos turnos cerrados">
            <SectionLabel>Últimos turnos cerrados</SectionLabel>
            {data.recentShifts.length === 0 ? (
              <p className="py-3 text-sm text-tinta-suave">Todavía no hay turnos cerrados.</p>
            ) : (
              <ul>
                {data.recentShifts.map((row) => (
                  <li key={row.shiftId}>
                    <button
                      type="button"
                      onClick={onOpenShifts}
                      className="flex w-full items-center justify-between gap-3 border-b border-dashed border-hair py-3 text-left"
                    >
                      <span>
                        <span className="block text-sm font-semibold text-tinta">
                          {row.bartenderName}
                        </span>
                        <span className="mt-0.5 block font-mono text-xs tabular-nums text-tinta-suave">
                          {formatDateTime(row.startedAt)}
                          {row.endedAt ? ` → ${formatTime(row.endedAt)}` : ' → …'}
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="block font-mono text-sm font-bold tabular-nums text-verde">
                          {formatMoney(row.collected)}
                        </span>
                        {row.courtesyCount > 0 && (
                          <span className="block font-mono text-[11px] tabular-nums text-rojo">
                            cortesías − {formatMoney(row.courtesyGifted)}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="mt-5 pb-2" aria-label="Top productos de hoy">
            <SectionLabel>Top productos de hoy</SectionLabel>
            {data.topProducts.length === 0 ? (
              <p className="py-3 text-sm text-tinta-suave">Sin ventas todavía hoy.</p>
            ) : (
              <ul>
                {data.topProducts.map((line) => (
                  <li
                    key={line.productId}
                    className="flex items-baseline justify-between gap-3 border-b border-dashed border-hair py-2.5 last:border-0"
                  >
                    <span className="text-sm font-semibold text-tinta">{line.name}</span>
                    <span className="text-right">
                      <span className="font-mono text-[11px] tabular-nums text-tinta-suave">
                        {line.soldQty} u
                      </span>{' '}
                      <span className="font-mono text-sm font-bold tabular-nums text-tinta">
                        {formatMoney(line.soldMoney)}
                      </span>
                      {line.courtesyQty > 0 && (
                        <span className="block font-mono text-[11px] tabular-nums text-rojo">
                          cortesía: {line.courtesyQty} u · {formatMoney(line.courtesyGifted)}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  )
}

function MiniCard({
  label,
  value,
  meta,
  gift,
}: {
  label: string
  value: string
  meta: string
  gift?: boolean
}) {
  return (
    <div className="rounded-lg border border-hair bg-carta px-3 py-2.5 shadow-[0_6px_18px_rgba(60,45,20,0.10)]">
      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-tinta-suave">{label}</p>
      <p
        className={`mt-1 font-mono text-[17px] font-bold tabular-nums ${
          gift ? 'text-rojo' : 'text-tinta'
        }`}
      >
        {value}
      </p>
      <p className="mt-0.5 text-[11px] tabular-nums text-tinta-suave">{meta}</p>
    </div>
  )
}
