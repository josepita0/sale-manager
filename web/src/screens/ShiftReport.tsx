import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { buildAccountReport, buildShiftReport, buildShiftSummary } from '../lib/report'
import { formatDateTime, formatMoney } from '../lib/format'
import { SectionLabel } from '../components/ScreenHead'
import { ReportHeaderSkeleton } from './skeleton'
import type { ShiftWithDetails } from '../lib/types'

interface Props {
  shiftId: string
}

export function ShiftReport({ shiftId }: Props) {
  const [shift, setShift] = useState<ShiftWithDetails | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    supabase
      .from('shifts')
      .select('*, profiles(full_name), sales(*, products(name, price), vip_customers(name)), accounts(id, name)')
      .eq('id', shiftId)
      .single()
      .then(({ data, error }) => {
        if (cancelled) return
        if (error || !data) setError('No se pudo cargar el reporte del turno.')
        else setShift(data as unknown as ShiftWithDetails)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [shiftId])

  if (loading) return <ReportHeaderSkeleton />
  if (error || !shift) return <p className="px-1 py-6 text-sm text-rojo">{error}</p>

  const report = buildShiftReport(shift.sales)
  const summary = buildShiftSummary(shift.sales)
  const accountReport = buildAccountReport(shift.sales, shift.accounts ?? [])
  const bartenderName = shift.profiles?.full_name || 'Bartender'
  const looseGiftedCount = report.invitationsLoose.reduce((acc, l) => acc + l.quantity, 0)
  const looseGiftedValue = report.invitationsLoose.reduce((acc, l) => acc + l.subtotal, 0)
  // Cortesías registered inside an account live in each account's table, so the
  // cortesías section only counts the loose ones and links the rest there.
  const accountGiftedCount = summary.courtesyCount - looseGiftedCount

  return (
    <div>
      <div className="rounded-[10px] border border-hair bg-carta px-4 py-3">
        <p className="text-sm text-tinta">
          {bartenderName} · {formatDateTime(shift.started_at)}
          {shift.ended_at ? ` → ${formatDateTime(shift.ended_at)}` : ''}
        </p>
      </div>

      <section className="mt-5">
        <SectionLabel>Ventas fuera de cuentas</SectionLabel>
        {report.soldLoose.length === 0 ? (
          <p className="py-3 text-sm text-tinta-suave">
            No hubo ventas fuera de cuentas en este turno.
            {summary.collectedAccounts > 0 && ' Toda la venta fue anotada en cuentas.'}
          </p>
        ) : (
          <table className="mt-1 w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] font-semibold tracking-[0.14em] text-tinta-suave uppercase">
                <th className="py-1.5 pr-2 font-semibold">Producto</th>
                <th className="px-1.5 py-1.5 text-right font-semibold">Cant.</th>
                <th className="px-1.5 py-1.5 text-right font-semibold">Precio</th>
                <th className="py-1.5 pl-2 text-right font-semibold">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {report.soldLoose.map((line) => (
                <tr key={line.productId} className="border-b border-dashed border-hair">
                  <td className="py-2 pr-2 font-semibold text-tinta">{line.name}</td>
                  <td className="px-1.5 py-2 text-right font-mono tabular-nums text-tinta">
                    × {line.quantity}
                  </td>
                  <td className="px-1.5 py-2 text-right font-mono tabular-nums text-tinta-suave">
                    {formatMoney(line.unitPrice)}
                    {line.catalogUnitPrice != null && line.catalogUnitPrice !== line.unitPrice && (
                      <span className="mt-0.5 block text-[10px] line-through opacity-70">
                        {formatMoney(line.catalogUnitPrice)}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pl-2 text-right font-mono tabular-nums text-tinta">
                    {formatMoney(line.subtotal)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-solid border-tinta">
                <td className="py-2.5 font-bold text-tinta" colSpan={3}>
                  Subtotal fuera de cuentas
                </td>
                <td className="py-2.5 text-right font-mono font-bold tabular-nums text-tinta">
                  {formatMoney(summary.collectedLoose)}
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </section>

      {accountReport.length > 0 && (
        <section className="mt-5">
          <SectionLabel>Ventas a cuentas</SectionLabel>
          {accountReport.map((acc) => (
            <div key={acc.accountId} className="mt-3">
              <p className="text-[12px] font-bold tracking-[0.06em] text-tinta uppercase">
                {acc.accountName}
              </p>
              {acc.lines.length === 0 ? (
                <p className="mt-1 text-sm text-tinta-suave">
                  Solo cortesía anotada en esta cuenta; nada a cobrar.
                </p>
              ) : (
                <table className="mt-1 w-full text-sm">
                  <tbody>
                    {acc.lines.map((line) => (
                      <tr key={line.productId} className="border-b border-dashed border-hair">
                        <td className="py-2 pr-2 font-semibold text-tinta">{line.name}</td>
                        <td className="px-1.5 py-2 text-right font-mono tabular-nums text-tinta">
                          × {line.quantity}
                        </td>
                        <td className="px-1.5 py-2 text-right font-mono tabular-nums text-tinta-suave">
                          {formatMoney(line.unitPrice)}
                          {line.catalogUnitPrice != null &&
                            line.catalogUnitPrice !== line.unitPrice && (
                              <span className="mt-0.5 block text-[10px] line-through opacity-70">
                                {formatMoney(line.catalogUnitPrice)}
                              </span>
                            )}
                        </td>
                        <td className="py-2 pl-2 text-right font-mono tabular-nums text-tinta">
                          {formatMoney(line.subtotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-solid border-hair-fuerte">
                      <td className="py-2 font-semibold text-tinta" colSpan={3}>
                        Subtotal cuenta
                      </td>
                      <td className="py-2 text-right font-mono font-semibold tabular-nums text-tinta">
                        {formatMoney(acc.subtotal)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              )}
              {acc.courtesyLines.length > 0 && (
                <div className="mt-2 rounded-[10px] border border-dashed border-hair bg-carta px-3 py-2">
                  <p className="text-[10px] font-semibold tracking-[0.14em] text-tinta-suave uppercase">
                    Cortesía en esta cuenta · {acc.courtesyCount}{' '}
                    {acc.courtesyCount === 1 ? 'unidad' : 'unidades'}
                  </p>
                  <ul className="mt-1 space-y-1">
                    {acc.courtesyLines.map((line) => (
                      <li
                        key={`${line.productId}|${line.recipient ?? ''}`}
                        className="flex items-baseline justify-between text-sm"
                      >
                        <span className="text-tinta">
                          <span className="font-semibold">{line.name}</span> ×{' '}
                          {line.quantity}
                          {line.recipient != null && (
                            <span className="text-[11px] text-tinta-suave"> · para {line.recipient}</span>
                          )}
                        </span>
                        <span className="font-mono text-[12px] tabular-nums text-tinta-suave">
                          regalado {formatMoney(line.subtotal)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-right font-mono text-[12px] font-semibold tabular-nums text-rojo">
                    Regalado en la cuenta: {formatMoney(acc.courtesyGifted)}
                  </p>
                </div>
              )}
            </div>
          ))}
          <div className="mt-3 flex items-baseline justify-between border-t-2 border-solid border-hair-fuerte pt-2 text-sm">
            <p className="font-bold text-tinta">Recaudado en cuentas</p>
            <p className="text-right">
              <span className="font-mono font-bold tabular-nums text-tinta">
                {formatMoney(summary.collectedAccounts)}
              </span>
              <span className="ml-1.5 font-mono text-[11px] tabular-nums text-tinta-suave">
                ({summary.accountUnits} {summary.accountUnits === 1 ? 'unidad' : 'unidades'})
              </span>
            </p>
          </div>
        </section>
      )}

      {report.adjusted.length > 0 && (
        <section className="mt-5">
          <SectionLabel>Descuentos por precio</SectionLabel>
          <table className="mt-1 w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] font-semibold tracking-[0.14em] text-tinta-suave uppercase">
                <th className="py-1.5 pr-2 font-semibold">Producto</th>
                <th className="px-1.5 py-1.5 text-right font-semibold">Cant.</th>
                <th className="py-1.5 pl-2 text-right font-semibold">Descuento</th>
              </tr>
            </thead>
            <tbody>
              {report.adjusted.map((line) => (
                <tr key={line.productId} className="border-b border-dashed border-hair">
                  <td className="py-2 pr-2 font-semibold text-tinta">
                    {line.name}
                    <span className="mt-0.5 block text-[11px] font-normal text-tinta-suave">
                      × {line.quantity} a {formatMoney(line.effectiveUnitPrice)} · carta{' '}
                      {formatMoney(line.catalogUnitPrice)}
                    </span>
                  </td>
                  <td className="px-1.5 py-2 text-right font-mono tabular-nums text-tinta">
                    × {line.quantity}
                  </td>
                  <td className="py-2 pl-2 text-right font-mono tabular-nums text-rojo">
                    − {formatMoney(line.discount)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-solid border-tinta">
                <td className="py-2.5 font-bold text-tinta" colSpan={2}>
                  Total descuentos por precio
                </td>
                <td className="py-2.5 text-right font-mono font-bold tabular-nums text-rojo">
                  − {formatMoney(report.discountTotal)}
                </td>
              </tr>
            </tfoot>
          </table>
        </section>
      )}

      <section className="mt-5">
        <SectionLabel>Cortesías</SectionLabel>
        {report.invitationsLoose.length === 0 ? (
          <p className="py-3 text-sm text-tinta-suave">
            No se registraron cortesías fuera de cuentas en este turno.
          </p>
        ) : (
          <table className="mt-1 w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] font-semibold tracking-[0.14em] text-tinta-suave uppercase">
                <th className="py-1.5 pr-2 font-semibold">Producto</th>
                <th className="px-1.5 py-1.5 font-semibold">Para</th>
                <th className="px-1.5 py-1.5 text-right font-semibold">Cant.</th>
                <th className="py-1.5 pl-2 text-right font-semibold">Regalado</th>
              </tr>
            </thead>
            <tbody>
              {report.invitationsLoose.map((line) => (
                <tr key={`${line.productId}|${line.recipient ?? ''}`} className="border-b border-dashed border-hair">
                  <td className="py-2 pr-2 font-semibold text-tinta">
                    {line.name} <span className="text-[11px] font-semibold text-rojo">· cortesía</span>
                  </td>
                  <td className="px-1.5 py-2 text-[12px] text-tinta-suave">
                    {line.recipient ?? 'Sin identificar'}
                  </td>
                  <td className="px-1.5 py-2 text-right font-mono tabular-nums text-tinta">
                    × {line.quantity}
                  </td>
                  <td className="py-2 pl-2 text-right font-mono tabular-nums text-tinta-suave">
                    {formatMoney(line.subtotal)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-solid border-tinta">
                <td className="py-2.5 font-bold text-tinta" colSpan={3}>
                  Total cortesías ({looseGiftedCount})
                </td>
                <td className="py-2.5 text-right font-mono font-bold tabular-nums text-rojo">
                  {formatMoney(looseGiftedValue)}
                </td>
              </tr>
            </tfoot>
          </table>
        )}
        {accountGiftedCount > 0 && (
          <p className="mt-2 text-[12px] text-tinta-suave">
            También hay {accountGiftedCount}{' '}
            {accountGiftedCount === 1 ? 'cortesía' : 'cortesías'} anotadas dentro de cuentas —
            están detalladas en cada cuenta, arriba.
          </p>
        )}
      </section>

      {summary.lines.length > 0 && (
        <section className="mt-5">
          <SectionLabel>Resumen del turno</SectionLabel>
          <table className="mt-1 w-full text-sm">
            <tbody>
              <tr className="border-b border-dashed border-hair">
                <td className="py-2 text-tinta">Recaudado fuera de cuentas</td>
                <td className="py-2 text-right">
                  <span className="font-mono tabular-nums text-tinta">
                    {formatMoney(summary.collectedLoose)}
                  </span>
                  <span className="ml-1.5 font-mono text-[11px] tabular-nums text-tinta-suave">
                    ({summary.looseUnits} {summary.looseUnits === 1 ? 'unidad' : 'unidades'})
                  </span>
                </td>
              </tr>
              <tr className="border-b border-dashed border-hair">
                <td className="py-2 text-tinta">Recaudado en cuentas</td>
                <td className="py-2 text-right">
                  <span className="font-mono tabular-nums text-tinta">
                    {formatMoney(summary.collectedAccounts)}
                  </span>
                  <span className="ml-1.5 font-mono text-[11px] tabular-nums text-tinta-suave">
                    ({summary.accountUnits} {summary.accountUnits === 1 ? 'unidad' : 'unidades'})
                  </span>
                </td>
              </tr>
              <tr className="border-t-2 border-solid border-tinta">
                <td className="pt-2.5 font-bold text-tinta">Total recaudado</td>
                <td className="pt-2.5 text-right font-mono font-bold tabular-nums text-verde">
                  {formatMoney(summary.collectedTotal)}
                </td>
              </tr>
              <tr>
                <td className="py-2 text-tinta">Cortesías</td>
                <td className="py-2 text-right">
                  <span className="font-mono tabular-nums text-rojo">
                    {formatMoney(summary.courtesyGifted)}
                  </span>
                  <span className="ml-1.5 font-mono text-[11px] tabular-nums text-tinta-suave">
                    ({summary.courtesyCount} {summary.courtesyCount === 1 ? 'unidad' : 'unidades'}{' '}
                    regaladas)
                  </span>
                </td>
              </tr>
              {report.discountTotal > 0 && (
                <tr>
                  <td className="py-2 text-tinta">Descuentos por precio</td>
                  <td className="py-2 text-right font-mono tabular-nums text-rojo">
                    − {formatMoney(report.discountTotal)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          <p className="mt-4 mb-1 text-[10px] font-semibold tracking-[0.14em] text-tinta-suave uppercase">
            Por producto · todo el turno
          </p>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] font-semibold tracking-[0.14em] text-tinta-suave uppercase">
                <th className="py-1.5 pr-2 font-semibold">Producto</th>
                <th className="px-1 py-1.5 text-right font-semibold">Vendidos</th>
                <th className="px-1 py-1.5 text-right font-semibold">Cortesía</th>
                <th className="py-1.5 pl-2 text-right font-semibold">Recaudado</th>
                <th className="py-1.5 pl-2 text-right font-semibold">Regalado</th>
              </tr>
            </thead>
            <tbody>
              {summary.lines.map((line) => (
                <tr key={line.productId} className="border-b border-dashed border-hair">
                  <td className="py-2 pr-2 font-semibold text-tinta">{line.name}</td>
                  <td className="px-1 py-2 text-right font-mono tabular-nums text-tinta">
                    {line.soldQty}
                  </td>
                  <td className="px-1 py-2 text-right font-mono tabular-nums text-tinta">
                    {line.courtesyQty}
                  </td>
                  <td className="py-2 pl-2 text-right font-mono tabular-nums text-tinta">
                    {formatMoney(line.soldMoney)}
                  </td>
                  <td className="py-2 pl-2 text-right font-mono tabular-nums text-tinta-suave">
                    {formatMoney(line.courtesyGifted)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-solid border-tinta">
                <td className="py-2.5 font-bold text-tinta">Total</td>
                <td className="py-2.5 px-1 text-right font-mono font-bold tabular-nums text-tinta">
                  {summary.lines.reduce((acc, l) => acc + l.soldQty, 0)}
                </td>
                <td className="py-2.5 px-1 text-right font-mono font-bold tabular-nums text-tinta">
                  {summary.lines.reduce((acc, l) => acc + l.courtesyQty, 0)}
                </td>
                <td className="py-2.5 pl-2 text-right font-mono font-bold tabular-nums text-verde">
                  {formatMoney(summary.collectedTotal)}
                </td>
                <td className="py-2.5 pl-2 text-right font-mono font-bold tabular-nums text-rojo">
                  {formatMoney(summary.courtesyGifted)}
                </td>
              </tr>
            </tfoot>
          </table>
        </section>
      )}
    </div>
  )
}
