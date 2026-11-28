import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { buildShiftReport } from '../lib/report'
import {
  accountItemRows,
  editLinePrice,
  enqueueLine,
  lineAmount,
  linesForAccount,
  linesSignature,
  linesTotal,
  looseLines,
  pendingCount,
  readTicket,
  resolvedCourtesyName,
  ticketStorageKey,
  validatePriceOverride,
  visibleSales,
  writeTicket,
  type TicketLine,
} from '../lib/comanda'
import { formatDateTime, formatMoney, formatTime } from '../lib/format'
import { filterProducts } from '../lib/search'
import { BottomBar } from '../components/BottomBar'
import { SectionLabel } from '../components/ScreenHead'
import { Sheet } from '../components/Sheet'
import { toast } from '../components/Toast'
import { BarrasIcon, CopaIcon, MasIcon, TicketIcon } from '../components/icons'
import { ShiftReport } from './ShiftReport'
import { ShiftSkeleton } from './skeleton'
import type { Account, Product, Profile, Sale, SaleWithProduct, Shift, VipCustomer } from '../lib/types'

interface Props {
  profile: Profile
  /** Rendered inside the encargado screen: no bottom bar, inner tabs instead. */
  embedded?: boolean
}

type InnerTab = 'turno' | 'reporte'
type SheetView =
  | { type: 'comanda' }
  | { type: 'abrir-cuenta' }
  | { type: 'account'; accountId: string }
  | { type: 'precio'; key: string; returnTo: { type: 'comanda' } | { type: 'account'; accountId: string } }
  | null

function safeStorage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** Open accounts whose pending mirror changed between two comanda states. */
function touchedAccountIds(prev: TicketLine[], next: TicketLine[]): string[] {
  const ids = new Set<string>()
  for (const line of prev) if (line.accountId) ids.add(line.accountId)
  for (const line of next) if (line.accountId) ids.add(line.accountId)
  return [...ids].filter(
    (id) =>
      linesSignature(linesForAccount(prev, id)) !== linesSignature(linesForAccount(next, id)),
  )
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <p className="anim-slide-down mb-4 rounded-lg border border-rojo/40 bg-rojo/5 px-3 py-2 text-sm text-rojo">
      {message}
    </p>
  )
}

function TotalsStrip({ collected, invitations, sales }: { collected: number; invitations: number; sales: number }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-[10px] border border-hair bg-carta px-4 py-3">
      <div>
        <p className="text-[10px] font-semibold tracking-[0.14em] text-tinta-suave uppercase">
          Recaudado en el turno
        </p>
        <p className="mt-0.5 font-mono text-[22px] font-bold tabular-nums text-tinta">
          {formatMoney(collected)}
        </p>
      </div>
      <p className="text-right text-xs leading-[1.5] text-tinta-suave">
        <b className="font-semibold text-rojo">{invitations} cortesías</b>
        <br />
        {sales} ventas
      </p>
    </div>
  )
}

function TicketRow({
  line,
  onRemove,
  onEditPrice,
}: {
  line: TicketLine
  onRemove?: () => void
  onEditPrice?: () => void
}) {
  return (
    <div className="anim-line-in flex items-baseline gap-2 border-b border-dashed border-hair py-2">
      <span className="text-[13.5px] font-semibold text-tinta">
        {line.name}{' '}
        <span className="font-normal text-tinta-suave">× {line.qty}</span>
        {line.is_invitation && (
          <span className="ml-1 text-[11px] font-semibold text-rojo">· cortesía</span>
        )}
      </span>
      <span className="flex-1 -translate-y-1 border-b-2 border-dotted border-hair-fuerte" aria-hidden="true" />
      <span className="font-mono text-[13px] tabular-nums text-tinta">
        {line.is_invitation ? (
          '—'
        ) : (
          <>
            {formatMoney(lineAmount(line))}
            {line.priceOverride != null && (
              <span className="mt-0.5 block text-[10px] font-normal text-tinta-suave">
                antes {formatMoney(line.price)}
              </span>
            )}
          </>
        )}
      </span>
      {onEditPrice && !line.is_invitation && (
        <button
          type="button"
          onClick={onEditPrice}
          aria-label={`Cambiar precio de ${line.name}`}
          className="relative ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-hair-fuerte text-[11px] font-bold text-tinta-suave before:absolute before:-inset-1.5 before:rounded-lg before:content-['']"
        >
          €
        </button>
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Quitar una ${line.name} de la comanda`}
          className="relative ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-hair-fuerte text-tinta-suave before:absolute before:-inset-1.5 before:rounded-lg before:content-['']"
        >
          −
        </button>
      )}
    </div>
  )
}

/** Editor of one pending group's price: discounts only, validated in lib/comanda. */
function PriceEditorSheet({
  line,
  onClose,
  onSave,
}: {
  line: TicketLine
  onClose: () => void
  onSave: (price: number) => void
}) {
  const [raw, setRaw] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <Sheet
      open
      title="Cambiar precio"
      heading={line.name}
      subtitle={`Precio de carta: ${formatMoney(line.price)}`}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const result = validatePriceOverride(line.price, raw)
          if (result.price === null) {
            setError(result.error)
            return
          }
          onSave(result.price)
        }}
      >
        <label className="mb-3 block text-sm">
          <span className="mb-1 block text-xs text-tinta-suave">Nuevo precio (solo bajar)</span>
          <input
            type="text"
            inputMode="decimal"
            autoFocus
            value={raw}
            onChange={(e) => {
              setRaw(e.target.value)
              setError(null)
            }}
            placeholder="0,00"
            className="h-12 w-full rounded-lg border border-hair-fuerte bg-papel px-3.5 text-[15px] text-tinta placeholder:text-tinta-suave/70"
          />
          {error && <span className="mt-1 block text-xs text-rojo">{error}</span>}
        </label>
        <button
          type="submit"
          className="min-h-12 w-full rounded-lg bg-tinta text-[13px] font-bold tracking-[0.05em] text-papel uppercase transition-opacity"
        >
          Guardar precio
        </button>
        <button
          type="button"
          onClick={onClose}
          className="mt-2.5 min-h-12 w-full rounded-lg border-[1.5px] border-tinta text-xs font-semibold tracking-[0.05em] text-tinta uppercase"
        >
          Volver
        </button>
      </form>
    </Sheet>
  )
}

export function BartenderShift({ profile, embedded = false }: Props) {
  const [shift, setShift] = useState<Shift | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [query, setQuery] = useState('')
  const [sales, setSales] = useState<Sale[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [lines, setLines] = useState<TicketLine[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmingClose, setConfirmingClose] = useState(false)
  const [vipCustomers, setVipCustomers] = useState<VipCustomer[]>([])
  const [vipPicker, setVipPicker] = useState<Product | null>(null)
  const [vipCustomerId, setVipCustomerId] = useState('')
  const [guestName, setGuestName] = useState('')
  // Cortesía is decided per sale: the Venta/Cortesía toggle picks what
  // the next product taps note into the comanda as.
  const [gifting, setGifting] = useState(false)
  const [tab, setTab] = useState<InnerTab>('turno')
  const [sheet, setSheet] = useState<SheetView>(null)
  const [activeAccountId, setActiveAccountId] = useState<string | null>(null)
  const [accountName, setAccountName] = useState('')
  const [accountVipId, setAccountVipId] = useState('')
  const [accountError, setAccountError] = useState<string | null>(null)

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The pending comanda lives per shift in localStorage and is reloaded
  // whenever a (new) shift opens.
  const shiftId = shift?.id ?? null
  useEffect(() => {
    if (!shiftId) {
      setLines([])
      setActiveAccountId(null)
      return
    }
    const store = safeStorage()
    setLines(store ? readTicket(store, shiftId) : [])
    setActiveAccountId(null)
  }, [shiftId])

  const itemSyncsRef = useRef<Map<string, Promise<void>>>(new Map())

  /** Rewrites one account's account_items to mirror its pending lines
   *  (serialized per account; rapid taps queue). Failures only surface
   *  the banner: the local comanda stays the source of truth for the
   *  sales insert at register time. */
  function syncAccountItems(accountId: string, next: TicketLine[]) {
    if (!shift) return
    const rows = accountItemRows(shift.id, accountId, next, (vipId) =>
      vipCustomers.find((v) => v.id === vipId)?.name ?? null,
    )
    const previous = itemSyncsRef.current.get(accountId) ?? Promise.resolve()
    const run = previous.then(async () => {
      const { error } = await supabase.from('account_items').delete().eq('account_id', accountId)
      if (error) {
        setError('No se pudo sincronizar la cuenta en la base: ' + error.message)
        return
      }
      if (rows.length === 0) return
      const { error: insertError } = await supabase.from('account_items').insert(rows)
      if (insertError) {
        setError('No se pudo sincronizar la cuenta en la base: ' + insertError.message)
      }
    })
    itemSyncsRef.current.set(accountId, run.catch(() => {}))
  }

  function commitLines(next: TicketLine[]) {
    const prev = lines
    setLines(next)
    const store = safeStorage()
    if (shift && store) writeTicket(store, shift.id, next)
    // Mirror de las cuentas cuyas líneas cambiaron: las cuentas abiertas no
    // tienen ventas en la base hasta registrarse, así que el Panel lee esto
    // (odd/tasks/panel-cobranzas.md).
    if (!shift) return
    for (const accountId of touchedAccountIds(prev, next)) {
      void syncAccountItems(accountId, linesForAccount(next, accountId))
    }
  }

  async function loadAccounts(shiftId: string) {
    const { data, error } = await supabase
      .from('accounts')
      .select('*')
      .eq('shift_id', shiftId)
      .eq('status', 'open')
      .order('created_at')
    if (error) setError('No se pudieron cargar las cuentas abiertas: ' + error.message)
    setAccounts((data ?? []) as Account[])
  }

  async function load() {
    setLoading(true)
    setError(null)
    const [productsRes, shiftRes, vipRes] = await Promise.all([
      supabase.from('products').select('*').eq('active', true).order('name'),
      supabase
        .from('shifts')
        .select('*')
        .eq('bartender_id', profile.id)
        .eq('status', 'open')
        .maybeSingle(),
      supabase.from('vip_customers').select('*').eq('active', true).order('name'),
    ])
    if (productsRes.error || shiftRes.error || vipRes.error) {
      setError(
        'No se pudieron cargar los datos. ¿Ya ejecutaste el SQL del esquema en Supabase? (ver README, paso 1)',
      )
    }
    const loadedShift = (shiftRes.data ?? null) as Shift | null
    setProducts((productsRes.data ?? []) as Product[])
    setVipCustomers((vipRes.data ?? []) as VipCustomer[])
    setShift(loadedShift)
    if (loadedShift) {
      const [salesRes] = await Promise.all([
        supabase.from('sales').select('*').eq('shift_id', loadedShift.id).order('created_at'),
        loadAccounts(loadedShift.id),
      ])
      if (salesRes.error) setError('No se pudieron cargar las ventas del turno: ' + salesRes.error.message)
      setSales((salesRes.data ?? []) as Sale[])
    } else {
      setSales([])
      setAccounts([])
    }
    setLoading(false)
  }

  async function openShift() {
    setBusy(true)
    setError(null)
    const { data, error } = await supabase
      .from('shifts')
      .insert({ bartender_id: profile.id })
      .select()
      .single()
    if (error) setError('No se pudo abrir el turno: ' + error.message)
    else {
      setShift(data as Shift)
      setSales([])
      setAccounts([])
    }
    setBusy(false)
  }

  function noteProduct(
    product: Product,
    isInvitation: boolean,
    vipId: string | null,
    customGuestName: string | null = null,
  ) {
    if (!shift || shift.status !== 'open') return
    commitLines(
      enqueueLine(lines, {
        productId: product.id,
        name: product.name,
        price: product.price,
        is_invitation: isInvitation,
        vipCustomerId: vipId,
        guestName: customGuestName,
        accountId: activeAccountId,
      }),
    )
  }

  function handleProductTap(product: Product) {
    if (gifting) {
      setVipCustomerId('')
      setGuestName('')
      setVipPicker(product)
      return
    }
    noteProduct(product, false, null)
  }

  function removePendingLine(line: TicketLine) {
    commitLines(
      line.qty <= 1
        ? lines.filter((l) => l.key !== line.key)
        : lines.map((l) => (l.key === line.key ? { ...l, qty: l.qty - 1 } : l)),
    )
  }

  /** Batch insert: one sales row per pending line, quantity = line.qty. */
  async function registerLines(
    target: TicketLine[],
    accountId: string | null,
    fallbackVipId: string | null,
  ): Promise<boolean> {
    if (!shift || shift.status !== 'open' || busy || target.length === 0) return false
    setBusy(true)
    setError(null)
    // Resolved recipient snapshot: the typed guest name wins, else the VIP's
    // current name; ventas never carry one and a CHECK-violating length is
    // dropped (cortesía stays registrable, shows "Sin identificar").
    const courtesyName = (line: TicketLine): string | null => {
      const vipId = line.vipCustomerId ?? fallbackVipId
      const vipName = vipCustomers.find((v) => v.id === vipId)?.name ?? null
      return resolvedCourtesyName(line.is_invitation, line.guestName, vipName)
    }
    const { data, error } = await supabase
      .from('sales')
      .insert(
        target.map((line) => ({
          shift_id: shift.id,
          product_id: line.productId,
          quantity: line.qty,
          unit_price: line.price,
          price_override: line.priceOverride ?? null,
          is_invitation: line.is_invitation,
          vip_customer_id: line.vipCustomerId ?? fallbackVipId,
          courtesy_name: courtesyName(line),
          account_id: accountId,
        })),
      )
      .select()
    if (error) {
      setError('No se pudo registrar: ' + error.message)
      setBusy(false)
      return false
    }
    setSales((prev) => [...prev, ...((data ?? []) as Sale[])])
    setBusy(false)
    return true
  }

  async function registerComanda() {
    const target = looseLines(lines)
    const ok = await registerLines(target, null, null)
    if (!ok) return
    commitLines(lines.filter((line) => line.accountId !== null))
    setSheet(null)
    toast('Comanda registrada ✓')
  }

  async function registerAccount(account: Account) {
    const target = linesForAccount(lines, account.id)
    if (target.length === 0) {
      setError('La cuenta no tiene ítems anotados todavía.')
      return
    }
    const ok = await registerLines(target, account.id, account.vip_customer_id)
    if (!ok) return
    // Las ventas están registradas: el espejo de pendientes queda saldado.
    const { error: itemsError } = await supabase
      .from('account_items')
      .delete()
      .eq('account_id', account.id)
    if (itemsError) setError('No se pudo saldar el espejo de la cuenta: ' + itemsError.message)
    setBusy(true)
    const { error } = await supabase
      .from('accounts')
      .update({ status: 'closed' })
      .eq('id', account.id)
    if (error) {
      setError('No se pudo cerrar la cuenta: ' + error.message)
      setBusy(false)
      return
    }
    setAccounts((prev) => prev.filter((a) => a.id !== account.id))
    if (activeAccountId === account.id) setActiveAccountId(null)
    commitLines(lines.filter((line) => line.accountId !== account.id))
    setBusy(false)
    setSheet(null)
    toast('Cuenta registrada ✓')
  }

  async function removeOne(productId: string, isInvitation: boolean, recipient: string | null = null) {
    if (!shift || shift.status !== 'open' || busy) return
    const recipientOf = (s: Sale) =>
      s.is_invitation ? (s.courtesy_name ?? vipCustomers.find((v) => v.id === s.vip_customer_id)?.name ?? null) : null
    const row = [...countableSales]
      .reverse()
      .find(
        (s) =>
          s.product_id === productId &&
          s.is_invitation === isInvitation &&
          recipientOf(s) === recipient,
      )
    if (!row) return
    setBusy(true)
    const { error } = await supabase.from('sales').delete().eq('id', row.id)
    if (error) setError('No se pudo descontar: ' + error.message)
    else setSales((prev) => prev.filter((s) => s.id !== row.id))
    setBusy(false)
  }

  async function openAccount(e: FormEvent) {
    e.preventDefault()
    if (!shift || shift.status !== 'open' || busy) return
    const name = accountName.trim()
    const vipId = accountVipId || null
    const vip = vipCustomers.find((v) => v.id === vipId) ?? null
    if (!name && !vip) {
      setAccountError('Poné un nombre o elegí un cliente VIP.')
      return
    }
    setBusy(true)
    setAccountError(null)
    const { data, error } = await supabase
      .from('accounts')
      .insert({ shift_id: shift.id, name: name || vip!.name, vip_customer_id: vipId })
      .select()
      .single()
    if (error) {
      setAccountError('No se pudo abrir la cuenta: ' + error.message)
      setBusy(false)
      return
    }
    await loadAccounts(shift.id).catch(() => {})
    // Append locally so the chip never points at an account the fetch failed to load.
    setAccounts((prev) =>
      prev.some((a) => a.id === (data as Account).id) ? prev : [...prev, data as Account],
    )
    setActiveAccountId((data as Account).id)
    setAccountName('')
    setAccountVipId('')
    setSheet(null)
    setBusy(false)
  }

  async function closeShift() {
    if (!shift) return
    setBusy(true)
    setError(null)
    // Close any open accounts first so no row gets stuck in 'open' forever.
    const { error: accError } = await supabase
      .from('accounts')
      .update({ status: 'closed' })
      .eq('shift_id', shift.id)
      .eq('status', 'open')
    if (accError) setError('No se pudieron cerrar las cuentas abiertas: ' + accError.message)
    const { error: itemsError } = await supabase
      .from('account_items')
      .delete()
      .eq('shift_id', shift.id)
    if (itemsError) setError('No se pudieron saldar los ítems pendientes: ' + itemsError.message)
    const { data, error } = await supabase
      .from('shifts')
      .update({ status: 'closed', ended_at: new Date().toISOString() })
      .eq('id', shift.id)
      .select()
      .single()
    if (error) {
      setError('No se pudo cerrar el turno: ' + error.message)
      setBusy(false)
      return
    }
    const store = safeStorage()
    if (store) store.removeItem(ticketStorageKey(shift.id))
    setLines([])
    setActiveAccountId(null)
    setAccounts([])
    setShift(data as Shift)
    setConfirmingClose(false)
    setSheet(null)
    setBusy(false)
    toast('Turno cerrado ✓')
  }

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  // Search narrows only the grid render; productById keeps the full list
  // so comanda and report lookups are unaffected by the query.
  const visibleProducts = filterProducts(products, query)
  const openAccountIds = useMemo(() => new Set(accounts.map((a) => a.id)), [accounts])
  // Sales noted into a still-open account are on the account tab, not on
  // the shift's collected total yet.
  const countableSales = useMemo(() => visibleSales(sales, openAccountIds), [sales, openAccountIds])
  const report = useMemo(
    () =>
      buildShiftReport(
        countableSales
          .map((s) => {
            const p = productById.get(s.product_id)
            return p ? { ...s, products: { name: p.name, price: p.price } } : null
          })
          .filter((s): s is SaleWithProduct => s !== null),
      ),
    [countableSales, productById],
  )
  const salesCount = report.sold.reduce((acc, line) => acc + line.quantity, 0)
  const activeAccount = accounts.find((a) => a.id === activeAccountId) ?? null
  const loose = looseLines(lines)
  const pending = pendingCount(lines)

  if (loading) return <ShiftSkeleton embedded={embedded} />

  const errorBanner = error ? <ErrorBanner message={error} /> : null

  if (!shift) {
    return (
      <main className="mx-auto flex max-w-3xl flex-col items-center px-5 py-16">
        <h2 className="text-xl font-semibold text-tinta">¿Arrancamos el turno?</h2>
        <p className="mt-1 text-sm text-tinta-suave">Abrí el turno para registrar ventas y cortesías.</p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void openShift()}
          className="mt-6 min-h-12 rounded-lg bg-tinta px-8 py-3.5 text-[13px] font-bold tracking-[0.05em] text-papel uppercase transition-opacity disabled:opacity-50"
        >
          Abrir turno
        </button>
        <div className="mt-4 w-full max-w-sm">{errorBanner}</div>
      </main>
    )
  }

  if (shift.status === 'closed') {
    return (
      <main className="mx-auto max-w-3xl px-5 pt-4 pb-10">
        {errorBanner}
        <div className="rounded-lg border border-verde/40 bg-verde/5 p-4">
          <p className="font-semibold text-verde">Turno cerrado ✓</p>
          <p className="mt-1 text-sm text-tinta-suave">
            Abierto {formatDateTime(shift.started_at)} · Cerrado{' '}
            {formatDateTime(shift.ended_at ?? shift.started_at)}
          </p>
        </div>
        <section className="mt-6">
          <SectionLabel>Reporte del turno</SectionLabel>
          <div className="mt-2">
            <ShiftReport shiftId={shift.id} />
          </div>
        </section>
        <button
          type="button"
          onClick={() => void openShift()}
          disabled={busy}
          className="mt-8 min-h-12 w-full rounded-lg bg-tinta px-4 py-4 text-[13px] font-bold tracking-[0.05em] text-papel uppercase transition-opacity disabled:opacity-50"
        >
          Abrir nuevo turno
        </button>
      </main>
    )
  }

  const modeSegment = (
    <div
      role="group"
      aria-label="Modo de registro"
      className="mt-3.5 flex overflow-hidden rounded-lg border-[1.5px] border-tinta"
    >
      <button
        type="button"
        aria-pressed={!gifting}
        onClick={() => setGifting(false)}
        className={`min-h-11 flex-1 py-2.5 text-[13px] font-semibold tracking-[0.06em] uppercase transition-colors ${
          !gifting ? 'bg-tinta text-papel' : 'text-tinta-suave'
        }`}
      >
        Venta
      </button>
      <button
        type="button"
        aria-pressed={gifting}
        onClick={() => setGifting(true)}
        className={`min-h-11 flex-1 border-l-[1.5px] border-tinta py-2.5 text-[13px] font-semibold tracking-[0.06em] uppercase transition-colors ${
          gifting ? 'bg-tinta text-papel' : 'text-tinta-suave'
        }`}
      >
        Cortesía
      </button>
    </div>
  )

  const turnoView = (
    <>
      <TotalsStrip
        collected={report.soldTotal}
        invitations={report.invitationsCount}
        sales={salesCount}
      />
      {activeAccount && (
        <div className="anim-pop-in mt-3 inline-flex items-center gap-2 rounded-full border-[1.5px] border-rojo bg-carta py-1.5 pr-1.5 pl-3.5 text-[12.5px] font-semibold text-tinta">
          <span>
            Anotando en la cuenta: <em className="text-rojo not-italic">{activeAccount.name}</em>
          </span>
          <button
            type="button"
            onClick={() => setActiveAccountId(null)}
            aria-label={`Dejar de anotar en la cuenta de ${activeAccount.name}`}
            className="relative flex h-7 w-7 items-center justify-center rounded-full border border-hair-fuerte text-[13px] text-tinta-suave before:absolute before:-inset-2 before:rounded-full before:content-['']"
          >
            ✕
          </button>
        </div>
      )}
      {modeSegment}
      {products.length > 0 && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar producto…"
          aria-label="Buscar producto"
          className="mt-3.5 h-11 w-full rounded-lg border border-hair-fuerte bg-papel px-3.5 text-[15px] text-tinta placeholder:text-tinta-suave/70"
        />
      )}
      <div className="mt-3.5 grid grid-cols-3 gap-2">
        {visibleProducts.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => handleProductTap(p)}
            className="flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-lg border border-hair bg-carta px-1.5 py-2 text-center transition active:scale-[0.97]"
          >
            <span className="text-[12.5px] font-semibold leading-tight text-tinta">{p.name}</span>
            <span className="font-mono text-[11px] tabular-nums text-tinta-suave">
              {formatMoney(p.price)}
            </span>
          </button>
        ))}
      </div>
      {products.length === 0 && (
        <p className="mt-4 text-sm text-tinta-suave">
          No hay productos activos: el encargado los carga en “Productos”.
        </p>
      )}
      {products.length > 0 && visibleProducts.length === 0 && (
        <p className="mt-4 text-sm text-tinta-suave">
          Ningún producto coincide con la búsqueda.
        </p>
      )}
    </>
  )

  const reportRows = (target: 'sold' | 'invitations') =>
    target === 'sold'
      ? report.sold.map((line) => (
          <div
            key={line.productId}
            className="flex items-center justify-between gap-3 border-b border-dashed border-hair py-2.5"
          >
            <div>
              <p className="text-sm font-semibold text-tinta">{line.name}</p>
              <p className="mt-0.5 font-mono text-xs tabular-nums text-tinta-suave">
                × {line.quantity} · {formatMoney(line.subtotal)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void removeOne(line.productId, false)}
              disabled={busy}
              aria-label={`Descontar una ${line.name} registrada`}
              className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-[1.5px] border-tinta text-[17px] text-tinta before:absolute before:-inset-1 before:rounded-lg before:content-[''] disabled:opacity-40"
            >
              −
            </button>
          </div>
        ))
      : report.invitations.map((line) => (
          <div
            key={`${line.productId}|${line.recipient ?? ''}`}
            className="flex items-center justify-between gap-3 border-b border-dashed border-hair py-2.5"
          >
            <div>
              <p className="text-sm font-semibold text-tinta">{line.name}</p>
              <p className="mt-0.5 font-mono text-xs tabular-nums text-tinta-suave">
                × {line.quantity} · <span className="font-semibold text-rojo">cortesía</span> ·
                regalado {formatMoney(line.subtotal)}
              </p>
              <p className="mt-0.5 text-[11px] text-tinta-suave">
                Para: <b className="font-semibold text-tinta">{line.recipient ?? 'Sin identificar'}</b>
              </p>
            </div>
            <button
              type="button"
              onClick={() => void removeOne(line.productId, true, line.recipient ?? null)}
              disabled={busy}
              aria-label={`Descontar una cortesía de ${line.name} registrada`}
              className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-[1.5px] border-tinta text-[17px] text-tinta before:absolute before:-inset-1 before:rounded-lg before:content-[''] disabled:opacity-40"
            >
              −
            </button>
          </div>
        ))

  const reporteView = (
    <>
      <div className="mt-3.5">
        <SectionLabel>Ventas registradas</SectionLabel>
        <div className="mt-1.5">
          {report.sold.length === 0 ? (
            <p className="py-3 text-sm text-tinta-suave">Todavía no registraste ventas.</p>
          ) : (
            reportRows('sold')
          )}
        </div>
      </div>
      <div className="mt-4">
        <SectionLabel>Cortesías registradas</SectionLabel>
        <div className="mt-1.5">
          {report.invitations.length === 0 ? (
            <p className="py-3 text-sm text-tinta-suave">Todavía no registraste cortesías.</p>
          ) : (
            reportRows('invitations')
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={() => setConfirmingClose(true)}
        disabled={busy}
        className="mt-5 min-h-12 w-full rounded-lg bg-rojo py-3.5 text-[13px] font-bold tracking-[0.05em] text-white uppercase transition-opacity disabled:opacity-50"
      >
        Cerrar turno
      </button>
    </>
  )

  const sheetAccount =
    sheet?.type === 'account' ? accounts.find((a) => a.id === sheet.accountId) ?? null : null

  return (
    <main className={`mx-auto max-w-3xl px-5 pt-4 ${embedded ? 'pb-10' : 'pb-32'}`}>
      {errorBanner}

      {embedded && (
        <div
          role="group"
          aria-label="Vista del turno"
          className="mb-3 flex gap-1 rounded-lg border border-hair bg-carta p-1"
        >
          <button
            type="button"
            aria-pressed={tab === 'turno'}
            onClick={() => setTab('turno')}
            className={`min-h-10 flex-1 rounded-md text-xs font-semibold tracking-[0.06em] uppercase transition-colors ${
              tab === 'turno' ? 'bg-tinta text-papel' : 'text-tinta-suave'
            }`}
          >
            Turno
          </button>
          <button
            type="button"
            aria-pressed={tab === 'reporte'}
            onClick={() => setTab('reporte')}
            className={`min-h-10 flex-1 rounded-md text-xs font-semibold tracking-[0.06em] uppercase transition-colors ${
              tab === 'reporte' ? 'bg-tinta text-papel' : 'text-tinta-suave'
            }`}
          >
            Reporte
          </button>
        </div>
      )}

      <div key={tab} className="anim-panel-in">
        {tab === 'turno' ? turnoView : reporteView}
      </div>

      {tab === 'turno' && (
        <button
          type="button"
          onClick={() => setSheet({ type: 'comanda' })}
          aria-label={`Abrir comanda, ${pending} ${pending === 1 ? 'ítem pendiente' : 'ítems pendientes'}`}
          className="fixed right-[18px] bottom-[92px] z-20 flex h-[62px] w-[62px] flex-col items-center justify-center rounded-full bg-rojo text-white shadow-[0_10px_24px_rgba(60,45,20,0.38)]"
        >
          <span
            key={pending}
            className="anim-badge-pop absolute -top-1.5 -right-0.5 rounded-full bg-tinta px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-white"
          >
            {pending}
          </span>
          <TicketIcon className="h-6 w-6" />
          <small className="mt-0.5 text-[8.5px] font-bold tracking-[0.08em]">TICKET</small>
        </button>
      )}

      {!embedded && (
        <BottomBar
          items={[
            { key: 'turno', label: 'Turno', icon: <CopaIcon className="h-full w-full" /> },
            { key: 'reporte', label: 'Reporte', icon: <BarrasIcon className="h-full w-full" /> },
          ]}
          active={tab}
          onSelect={(key) => setTab(key as InnerTab)}
        />
      )}

      <Sheet
        open={sheet?.type === 'comanda'}
        title="Comanda y cuentas abiertas"
        heading="Comanda del turno"
        subtitle={
          loose.length === 0
            ? 'Comanda vacía — tocá un producto para anotarla'
            : `${pendingCount(loose)} ${pendingCount(loose) === 1 ? 'ítem suelto' : 'ítems sueltos'}`
        }
        onClose={() =>
          setSheet((current) => (current?.type === 'comanda' ? null : current))
        }
      >
        {loose.map((line) => (
          <TicketRow
            key={line.key}
            line={line}
            onRemove={() => removePendingLine(line)}
            onEditPrice={() => setSheet({ type: 'precio', key: line.key, returnTo: { type: 'comanda' } })}
          />
        ))}

        {loose.length > 0 && (
          <div className="flex justify-between pt-2.5 text-sm font-bold text-tinta">
            <span>Pendiente</span>
            <span className="font-mono tabular-nums">{formatMoney(linesTotal(loose))}</span>
          </div>
        )}

        <div className="mt-3.5 flex gap-2">
          <button
            type="button"
            onClick={() => commitLines(lines.filter((line) => line.accountId !== null))}
            disabled={loose.length === 0 || busy}
            className="min-h-12 rounded-lg border-[1.5px] border-tinta px-4 text-xs font-semibold tracking-[0.05em] text-tinta uppercase disabled:opacity-40"
          >
            Vaciar
          </button>
          <button
            type="button"
            onClick={() => void registerComanda()}
            disabled={loose.length === 0 || busy}
            className="min-h-12 flex-1 rounded-lg bg-tinta px-4 text-[13px] font-bold tracking-[0.05em] text-papel uppercase transition-opacity disabled:opacity-40"
          >
            Registrar comanda
          </button>
        </div>

        <p className="mt-3.5 border-b-2 border-dashed border-hair-fuerte pb-1.5 text-[10px] font-semibold tracking-[0.14em] text-tinta-suave uppercase">
          Cuentas abiertas
        </p>

        {accounts.length === 0 && (
          <p className="py-3 text-sm text-tinta-suave">No hay cuentas abiertas en este turno.</p>
        )}

        {accounts.map((account) => {
          const accountLines = linesForAccount(lines, account.id)
          const vip = vipCustomers.find((v) => v.id === account.vip_customer_id)
          return (
            <button
              key={account.id}
              type="button"
              onClick={() => setSheet({ type: 'account', accountId: account.id })}
              className="flex w-full items-center gap-2.5 border-t border-dashed border-hair px-1 py-3 text-left"
            >
              <span className="min-w-0">
                <span className="text-sm font-semibold text-tinta">
                  {account.name}
                  {vip && (
                    <em className="ml-1.5 rounded bg-rojo px-1.5 py-px align-[2px] text-[10px] font-bold tracking-[0.06em] text-white not-italic uppercase">
                      VIP
                    </em>
                  )}
                </span>
                <small className="mt-0.5 block font-mono text-[11.5px] tabular-nums text-tinta-suave">
                  {pendingCount(accountLines)} ítems · {formatMoney(linesTotal(accountLines))} ·
                  abierta {formatTime(account.created_at)}
                </small>
              </span>
              <span className="ml-auto text-base text-tinta-suave" aria-hidden="true">
                ›
              </span>
            </button>
          )
        })}

        <button
          type="button"
          onClick={() => {
            setAccountName('')
            setAccountVipId('')
            setAccountError(null)
            setSheet({ type: 'abrir-cuenta' })
          }}
          className="mt-1.5 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border-[1.5px] border-dashed border-rojo py-3 text-[13px] font-bold tracking-[0.06em] text-rojo uppercase"
        >
          <MasIcon className="h-4 w-4" />
          Abrir cuenta
        </button>
      </Sheet>

      <Sheet
        open={sheet?.type === 'abrir-cuenta'}
        title="Abrir cuenta"
        heading="Abrir cuenta"
        subtitle="Poné un nombre o elegí un cliente VIP. Después seguís tocando productos y caen acá."
        onClose={() =>
          setSheet((current) => (current?.type === 'abrir-cuenta' ? { type: 'comanda' } : current))
        }
      >
        <form onSubmit={openAccount}>
          <div className="mb-3.5">
            <label
              htmlFor="account-name"
              className="mb-1.5 block text-[10px] font-semibold tracking-[0.14em] text-tinta-suave uppercase"
            >
              Nombre de la cuenta (opcional)
            </label>
            <input
              id="account-name"
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder="Mesa 3, Cumpleaños…"
              className="h-12 w-full rounded-lg border border-hair-fuerte bg-papel px-3.5 text-[15px] text-tinta placeholder:text-tinta-suave/70"
            />
          </div>
          <div className="mb-3.5">
            <label
              htmlFor="account-vip"
              className="mb-1.5 block text-[10px] font-semibold tracking-[0.14em] text-tinta-suave uppercase"
            >
              Cliente VIP (opcional)
            </label>
            <select
              id="account-vip"
              value={accountVipId}
              onChange={(e) => setAccountVipId(e.target.value)}
              className="h-12 w-full rounded-lg border border-hair-fuerte bg-papel px-3.5 text-[15px] text-tinta"
            >
              <option value="">Sin cliente VIP</option>
              {vipCustomers.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
          {accountError && <p className="mb-3 text-sm text-rojo">{accountError}</p>}
          <button
            type="submit"
            disabled={busy}
            className="min-h-12 w-full rounded-lg bg-rojo text-[13px] font-bold tracking-[0.05em] text-white uppercase transition-opacity disabled:opacity-50"
          >
            Abrir cuenta
          </button>
          <p className="mt-3.5 border-t-2 border-dashed border-hair-fuerte pt-3 text-xs leading-[1.5] text-tinta-suave">
            Puede convivir con otras cuentas abiertas. Registrar la cuenta cobra sus ítems y la
            limpia.
          </p>
        </form>
      </Sheet>

      {(() => {
        const accountLines = sheetAccount ? linesForAccount(lines, sheetAccount.id) : []
        const vip = sheetAccount
          ? vipCustomers.find((v) => v.id === sheetAccount.vip_customer_id)
          : undefined
        return (
          <Sheet
            open={sheet?.type === 'account'}
            title={sheetAccount ? `Cuenta de ${sheetAccount.name}` : 'Cuenta abierta'}
            heading={
              sheetAccount ? (
                <>
                  {sheetAccount.name}
                  {vip && (
                    <em className="ml-1.5 rounded bg-rojo px-1.5 py-px align-[2px] text-[10px] font-bold tracking-[0.06em] text-white not-italic uppercase">
                      VIP
                    </em>
                  )}
                </>
              ) : null
            }
            subtitle={
              sheetAccount
                ? `Abierta ${formatTime(sheetAccount.created_at)} · ${pendingCount(accountLines)} ítems`
                : undefined
            }
            onClose={() =>
              setSheet((current) => (current?.type === 'account' ? { type: 'comanda' } : current))
            }
          >
            {sheetAccount ? (
              <>
                {accountLines.length === 0 ? (
                  <p className="py-2 text-sm text-tinta-suave">
                    Comanda vacía — tocá un producto para anotarla en esta cuenta.
                  </p>
                ) : (
                  accountLines.map((line) => (
                    <TicketRow
                      key={line.key}
                      line={line}
                      onEditPrice={() =>
                        setSheet({ type: 'precio', key: line.key, returnTo: { type: 'account', accountId: sheetAccount.id } })
                      }
                    />
                  ))
                )}
                {accountLines.length > 0 && (
                  <div className="flex justify-between pt-2.5 text-sm font-bold text-tinta">
                    <span>Total de la cuenta</span>
                    <span className="font-mono tabular-nums">
                      {formatMoney(linesTotal(accountLines))}
                    </span>
                  </div>
                )}
                <div className="mt-3.5 flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      commitLines(lines.filter((line) => line.accountId !== sheetAccount.id))
                    }
                    disabled={accountLines.length === 0 || busy}
                    className="min-h-12 rounded-lg border-[1.5px] border-tinta px-4 text-xs font-semibold tracking-[0.05em] text-tinta uppercase disabled:opacity-40"
                  >
                    Vaciar
                  </button>
                  <button
                    type="button"
                    onClick={() => void registerAccount(sheetAccount)}
                    disabled={accountLines.length === 0 || busy}
                    className="min-h-12 flex-1 rounded-lg bg-tinta px-4 text-[13px] font-bold tracking-[0.05em] text-papel uppercase transition-opacity disabled:opacity-40"
                  >
                    Registrar cuenta
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveAccountId(sheetAccount.id)
                    setSheet(null)
                  }}
                  className="mt-2.5 min-h-12 w-full rounded-lg border-[1.5px] border-rojo py-3 text-[13px] font-bold tracking-[0.06em] text-rojo uppercase"
                >
                  Seguir anotando en esta cuenta
                </button>
              </>
            ) : null}
          </Sheet>
        )
      })()}

      {sheet?.type === 'precio' &&
        (() => {
          const line = lines.find((candidate) => candidate.key === sheet.key)
          if (!line) return null
          return (
            <PriceEditorSheet
              line={line}
              onClose={() => setSheet(sheet.returnTo)}
              onSave={(price) => {
                setLines((current) => editLinePrice(current, sheet.key, price))
                setSheet(sheet.returnTo)
                toast('Precio especial aplicado ✓')
              }}
            />
          )
        })()}

      <Sheet
        open={confirmingClose}
        title="Cerrar turno"
        heading="¿Cerrar turno?"
        subtitle="Se genera el reporte y no podrás registrar más ventas en este turno."
        onClose={() => setConfirmingClose(false)}
      >
        <div className="mt-1 flex gap-2">
          <button
            type="button"
            onClick={() => setConfirmingClose(false)}
            className="min-h-12 flex-1 rounded-lg border-[1.5px] border-tinta text-xs font-semibold tracking-[0.05em] text-tinta uppercase"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void closeShift()}
            disabled={busy}
            className="min-h-12 flex-1 rounded-lg bg-rojo text-[13px] font-bold tracking-[0.05em] text-white uppercase transition-opacity disabled:opacity-50"
          >
            Cerrar turno
          </button>
        </div>
      </Sheet>

      <Sheet
        open={vipPicker !== null}
        title={vipPicker ? `Cortesía: ${vipPicker.name}` : 'Cortesía'}
        heading={vipPicker ? `Cortesía: ${vipPicker.name}` : null}
        subtitle="¿Para quién es? Elegí un cliente VIP o anotá un nombre (opcional)"
        onClose={() => setVipPicker(null)}
      >
        {vipPicker ? (
          <>
            <select
              aria-label="Cliente VIP de la cortesía"
              value={vipCustomerId}
              onChange={(e) => setVipCustomerId(e.target.value)}
              className="h-12 w-full rounded-lg border border-hair-fuerte bg-papel px-3.5 text-[15px] text-tinta"
            >
              <option value="">Sin asignar</option>
              {vipCustomers.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            <div className="mt-3.5">
              <label
                htmlFor="cortesia-nombre"
                className="mb-1.5 block text-[10px] font-semibold tracking-[0.14em] text-tinta-suave uppercase"
              >
                Nombre (opcional)
              </label>
              <input
                id="cortesia-nombre"
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Ej.: Juan, Mesa 4…"
                maxLength={80}
                className="h-12 w-full rounded-lg border border-hair-fuerte bg-papel px-3.5 text-[15px] text-tinta"
              />
            </div>
            {vipCustomers.length === 0 && (
              <p className="mt-2 text-xs text-tinta-suave">
                Todavía no hay clientes VIP cargados: el encargado los administra en “Clientes
                VIP”.
              </p>
            )}
            <div className="mt-3.5 flex gap-2">
              <button
                type="button"
                onClick={() => setVipPicker(null)}
                className="min-h-12 flex-1 rounded-lg border-[1.5px] border-tinta text-xs font-semibold tracking-[0.05em] text-tinta uppercase"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!vipPicker) return
                  const product = vipPicker
                  setVipPicker(null)
                  noteProduct(product, true, vipCustomerId || null, guestName.trim() || null)
                }}
                disabled={busy}
                className="min-h-12 flex-1 rounded-lg bg-rojo text-[13px] font-bold tracking-[0.05em] text-white uppercase transition-opacity disabled:opacity-50"
              >
                Anotar cortesía
              </button>
            </div>
          </>
        ) : null}
      </Sheet>
    </main>
  )
}
