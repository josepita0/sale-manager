import { useState } from 'react'
import { initials } from '../lib/format'
import { ROLE_LABEL, type Profile } from '../lib/types'
import { BottomBar, type BottomBarItem } from '../components/BottomBar'
import { BarrasIcon, CajaIcon, CopaIcon, EstrellaIcon, RelojIcon, UsuariosIcon } from '../components/icons'
import { BartenderShift } from './BartenderShift'
import { HistoryTab } from './EncargadoHistory'
import { PanelTab } from './EncargadoPanel'
import { ProductsTab } from './EncargadoProducts'
import { UsersTab } from './EncargadoUsers'
import { VipCustomersTab } from './EncargadoVipCustomers'

type Tab = 'panel' | 'turno' | 'productos' | 'turnos' | 'clientes' | 'usuarios'

const ITEMS: BottomBarItem[] = [
  { key: 'panel', label: 'Panel', icon: <BarrasIcon className="h-full w-full" /> },
  { key: 'turno', label: 'Mi turno', icon: <CopaIcon className="h-full w-full" /> },
  { key: 'productos', label: 'Productos', icon: <CajaIcon className="h-full w-full" /> },
  { key: 'turnos', label: 'Turnos', icon: <RelojIcon className="h-full w-full" /> },
  { key: 'clientes', label: 'VIP', icon: <EstrellaIcon className="h-full w-full" /> },
]

const ADMIN_ITEMS: BottomBarItem[] = [
  ...ITEMS,
  { key: 'usuarios', label: 'Usuarios', icon: <UsuariosIcon className="h-full w-full" /> },
]

export function EncargadoHome({ profile }: { profile: Profile }) {
  const [tab, setTab] = useState<Tab>('turno')
  const isAdmin = profile.role === 'admin'
  const items = isAdmin ? ADMIN_ITEMS : ITEMS

  return (
    <div className="pb-28">
      <div key={tab} className="anim-panel-in">
        {tab === 'panel' && (
          <PanelTab onGoAccounts={() => setTab('turno')} onOpenShifts={() => setTab('turnos')} />
        )}
        {tab === 'turno' && <BartenderShift profile={profile} embedded />}
        {tab === 'productos' && <ProductsTab />}
        {tab === 'turnos' && <HistoryTab />}
        {tab === 'clientes' && <VipCustomersTab />}
        {isAdmin && tab === 'usuarios' && <UsersTab profile={profile} />}
      </div>
      <BottomBar
        items={items}
        active={tab}
        onSelect={(key) => setTab(key as Tab)}
        identity={{
          initials: initials(profile.full_name, ''),
          name: profile.full_name || 'Sin nombre',
          detail: ROLE_LABEL[profile.role],
        }}
      />
    </div>
  )
}
