# Panel cobranzas: montos reales de cuentas abiertas

Persistir las líneas anotadas de cuentas abiertas (`account_items`) para que el Panel muestre el monto real por cobrar desde cualquier dispositivo.

## Specs

S1: «En la card de Por cobrar ahora se estan contabilizando la cantidad de cuentas abiertas pero no el monto de las mismas, siempre se mantiene en cero»
S2: «aun en la card y en la lista de cuentas abiertas se mantiene en cero»
S3: Decisión del usuario (elección en canvas de opciones): «Persistir pendientes en la base — Cambio de esquema + flujo: guardar las líneas anotadas en la base (p. ej. sales con estado pending) para que cualquier dispositivo vea el monto real por cobrar. Más trabajo: migración SQL, RLS, y tocar el flujo de registro de la comanda.»

## Tasks

T1 [S3] migration 0011: tabla account_items (espejo de sales + account_id) con RLS espejo de accounts (commit)
T2 [S3] types.ts: AccountItem + comanda.ts: accountItemRows/linesSignature con tests (commit)
T3 [S1,S3] BartenderShift: sincronizar account_items al anotar/quitar/editar; limpiar al registrar cuenta y al cerrar turno (commit)
T4 [S1,S2] EncargadoPanel: leer account_items embebidas y alimentar buildPanelData (commit)
T5 [S1-S3] verificación: vitest + tsc + build + gentle-ai-verify (RLS = Risk item 2) (commit)

## Log

L1: «Nueva feature mi rey, abre el canvas y diseñame una vista de Dashboard de acuerdo al estilo que tenemos, y con la informacion que podemos usar. Solo lo pueden ver ENCARGADO y ADMIN» — diseñado (design/dashboard-gestion) e implementado el tab Panel (commits 5146ed0, 20b3a33; merge 4c481df a main).
L2: S1 — reporte de bug. Diagnóstico: el monto de una cuenta abierta no existe en la base; `registerAccount` (BartenderShift.tsx:408) inserta las ventas con account_id y cierra la cuenta en el mismo acto, así que cuentas abiertas ≡ sin ventas en DB. El fix 00b7121 (embed de ventas) no puede alcanzar.
L3: S2 — confirma que con el embed sigue en cero.
L4: S3 — decisión: persistir pendientes en la base. Diseño: account_items espejo de la comanda por cuenta abierta, reescritura por commit de líneas (last-write-wins por dispositivo; la comanda sigue local-first y la venta real se inserta al registrar, igual que hoy).
L5: «continua» — gentle-ai-verify no disponible (quota del proveedor); verificación inline como fallback con los mismos checks a-d.
L6: Verificación inline: (a) agujero encontrado y corregido en la política INSERT de 0011 (no exigía a.shift_id = account_items.shift_id: un bartender podía colar ítems en una cuenta de otro turno; ahora la cuenta debe pertenecer al mismo shift propio y abierto). Lectura = is_encargado() o shift propio (filtro igual a accounts 0005); sin UPDATE (delete+insert); DELETE solo filas del shift propio abierto. Nota: filas de espejo bajo un shift cerrado quedarían sin ruta de delete, pero nunca se muestran (el panel solo lee cuentas abiertas, y closeShift cierra cuentas antes que el shift). (b) overlap de doble conteo solo durante el instante de registro (insert ventas → delete espejo → cierra cuenta); si falla el delete, la cuenta cierra igual y sale del panel. (c) misma semántica de precios que el insert real: price_override en ventas, precio de lista en cortesías. (d) vitest 107/107, tsc OK, vite build OK.
L7: «tengo este error al correr la migracion: ERROR: 42P01: relation "public.shifts" does not exist» — ejecución de 0011 pendiente. El error 42P01 indica un SQL Editor apuntando a un proyecto/base sin el esquema base (la app sí lo ve, así que probablemente es otro proyecto de Supabase). Diagnóstico entregado: probe `select to_regclass('public.shifts')` y comparar el ref del proyecto con VITE_SUPABASE_URL de web/.env. La app llega a romper el panel hasta ejecutar 0011. Continúa el usuario en otra sesión/día.
