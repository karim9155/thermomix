import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { telephoneKey } from '@/lib/conseiller/format'
import type { DeliveryStatus, OrderSource, PaymentMethod, PaymentStatus } from '@/lib/admin/order-format'

// ---------- CLIENT IDS ----------
//
// The shop has no clients table: a client is worked out from customer
// accounts and orders every time it is read (see groupClients below), so
// its id has to be something those two sources can rebuild:
//
//   a-<auth user id>   a customer account
//   t-<8 digits>       guest orders sharing a phone number
//   o-<reference>      a guest order with no usable phone number
//
// A `t-` id can point at an account: when exactly one account uses that
// number, its guest orders belong to that account. The order page links
// with clientIdForOrder() without knowing that, and the client page
// redirects to the account id.

export function clientIdForOrder(order: {
  userId: string | null
  telephone: string
  reference: string
}): string {
  if (order.userId) return `a-${order.userId}`
  const key = telephoneKey(order.telephone)
  return key.length === 8 ? `t-${key}` : `o-${order.reference}`
}

// ---------- TYPES ----------

export type ClientListItem = {
  id: string
  name: string
  telephone: string
  email: string | null
  ville: string
  hasAccount: boolean
  /** Not cancelled. */
  orderCount: number
  /** Sum of non-cancelled orders, fees and stamp included. */
  totalSpent: number
  lastOrderAt: string | null
  /** Every phone and email seen, for the search box. */
  telephones: string[]
  emails: string[]
}

export type ClientOrder = {
  id: string
  reference: string
  createdAt: string
  /** totalTTC + timbre fiscal + delivery fee: what the customer owes. */
  amount: number
  status: PaymentStatus
  deliveryStatus: DeliveryStatus
  paymentMethod: PaymentMethod
  source: OrderSource
  cancelled: boolean
  items: { sku: string; name: string; quantity: number; priceTTC: number }[]
}

/** The client's details as separate fields, to prefill a new sale. */
export type ClientContact = {
  prenom: string
  nom: string
  adresse: string
  ville: string
  gouvernorat: string
}

export type ClientDetail = ClientListItem & {
  adresse: string
  contact: ClientContact
  stats: {
    orderCount: number
    totalSpent: number
    amountPaid: number
    averageOrder: number
  }
  firstOrderAt: string | null
  orders: ClientOrder[]
  products: { sku: string; name: string; quantity: number; amount: number }[]
}

// ---------- LOADING ----------

type OrderRow = {
  id: string
  reference: string
  created_at: string
  prenom: string
  nom: string
  telephone: string
  email: string | null
  adresse: string
  ville: string
  gouvernorat: string
  total_ttc: number | string
  timbre_fiscal: number | string | null
  delivery_fee: number | string | null
  status: PaymentStatus
  delivery_status: DeliveryStatus
  payment_method: PaymentMethod
  delivery_method: string | null
  source: string
  user_id: string | null
}

type ProfileRow = {
  user_id: string
  prenom: string
  nom: string
  telephone: string
  adresse: string
  ville: string
  gouvernorat: string
}

type Account = {
  userId: string
  email: string | null
  metaPrenom: string
  metaNom: string
  createdAt: string | null
  profile?: ProfileRow
  /** Admin or advisor: only a client if they placed an order. */
  staff?: boolean
}

/**
 * The same orders the Commandes page lists: every web order, and advisor
 * order forms once invoiced (drafts live under "Bons de commande").
 */
async function loadOrders(): Promise<OrderRow[]> {
  const supabase = createAdminClient()
  const rows = await fetchAll((from, to) =>
    supabase
      .from('orders')
      .select(
        'id, reference, created_at, prenom, nom, telephone, email, adresse, ville, gouvernorat, total_ttc, timbre_fiscal, delivery_fee, status, delivery_status, payment_method, delivery_method, source, user_id',
      )
      .or('source.eq.web,invoiced_at.not.is.null')
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, to),
  ).catch((error: Error) => {
    throw new Error(`Impossible de charger les commandes : ${error.message}`)
  })
  return rows as unknown as OrderRow[]
}

/**
 * Every customer account: auth users who are neither admins nor advisors.
 * Admins and advisors who did place an order still show up, through the
 * user_id on that order (see groupClients).
 */
async function loadAccounts(): Promise<Map<string, Account>> {
  const supabase = createAdminClient()

  const users: Account[] = []
  const perPage = 1000
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage })
    if (error) throw new Error(`Impossible de charger les comptes clients : ${error.message}`)
    for (const user of data.users) {
      const meta = (user.user_metadata ?? {}) as Record<string, unknown>
      users.push({
        userId: user.id,
        email: user.email ?? null,
        metaPrenom: typeof meta.prenom === 'string' ? meta.prenom : '',
        metaNom: typeof meta.nom === 'string' ? meta.nom : '',
        createdAt: user.created_at ?? null,
      })
    }
    if (data.users.length < perPage) break
  }

  const [admins, advisors, profiles] = await Promise.all([
    fetchAll((from, to) =>
      supabase.from('admin_users').select('user_id').order('user_id').range(from, to),
    ),
    fetchAll((from, to) =>
      supabase.from('advisors').select('user_id').order('user_id').range(from, to),
    ),
    fetchAll((from, to) =>
      supabase
        .from('profiles')
        .select('user_id, prenom, nom, telephone, adresse, ville, gouvernorat')
        .order('user_id')
        .range(from, to),
    ),
  ]).catch((error: Error) => {
    throw new Error(`Impossible de charger les comptes clients : ${error.message}`)
  })

  const staff = new Set<string>([
    ...(admins as { user_id: string }[]).map((row) => row.user_id),
    ...(advisors as { user_id: string }[]).map((row) => row.user_id),
  ])
  const profileById = new Map((profiles as ProfileRow[]).map((row) => [row.user_id, row]))

  const all = new Map<string, Account>()
  for (const user of users) {
    all.set(user.userId, {
      ...user,
      profile: profileById.get(user.userId),
      staff: staff.has(user.userId),
    })
  }
  return all
}

// ---------- GROUPING ----------

type Group = {
  id: string
  account?: Account
  orders: OrderRow[] // newest first
}

/**
 * One customer account = one client. A guest order joins the account
 * using its phone number (profile or any of that account's own orders),
 * but only when exactly one account uses it; otherwise guest orders
 * sharing a number make a client of their own.
 */
function groupClients(orders: OrderRow[], accounts: Map<string, Account>): Map<string, Group> {
  const groups = new Map<string, Group>()

  // Customer accounts, including the ones that never ordered.
  for (const account of accounts.values()) {
    if (account.staff) continue
    groups.set(`a-${account.userId}`, { id: `a-${account.userId}`, account, orders: [] })
  }

  // Account-owned orders, and which numbers each account uses.
  const accountsByPhone = new Map<string, Set<string>>()
  const notePhone = (phone: string, userId: string) => {
    const key = telephoneKey(phone)
    if (key.length !== 8) return
    let set = accountsByPhone.get(key)
    if (!set) accountsByPhone.set(key, (set = new Set()))
    set.add(userId)
  }

  for (const order of orders) {
    if (!order.user_id) continue
    const id = `a-${order.user_id}`
    let group = groups.get(id)
    if (!group) {
      // An admin or advisor who ordered for themself, or a user the
      // listing didn't return: still a client, through the order.
      const account = accounts.get(order.user_id) ?? {
        userId: order.user_id,
        email: null,
        metaPrenom: '',
        metaNom: '',
        createdAt: null,
      }
      groups.set(id, (group = { id, account, orders: [] }))
    }
    group.orders.push(order)
    notePhone(order.telephone, order.user_id)
  }
  for (const group of groups.values()) {
    const phone = group.account?.profile?.telephone
    if (phone && group.account) notePhone(phone, group.account.userId)
  }

  // Guest orders.
  for (const order of orders) {
    if (order.user_id) continue
    const key = telephoneKey(order.telephone)
    const owners = key.length === 8 ? accountsByPhone.get(key) : undefined
    const id =
      owners && owners.size === 1
        ? `a-${[...owners][0]}`
        : clientIdForOrder({ userId: null, telephone: order.telephone, reference: order.reference })
    let group = groups.get(id)
    if (!group) groups.set(id, (group = { id, orders: [] }))
    group.orders.push(order)
  }

  // Guest orders were appended after account-owned ones.
  for (const group of groups.values()) {
    group.orders.sort((a, b) => b.created_at.localeCompare(a.created_at))
  }

  return groups
}

// ---------- SHAPING ----------

const isCancelled = (order: OrderRow) => order.status === 'annulee' || order.delivery_status === 'annulee'

const orderAmount = (order: OrderRow) =>
  Number(order.total_ttc) + Number(order.timbre_fiscal ?? 0) + Number(order.delivery_fee ?? 0)

function unique(values: (string | null | undefined)[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const value of values) {
    const trimmed = value?.trim()
    if (!trimmed || seen.has(trimmed.toLowerCase())) continue
    seen.add(trimmed.toLowerCase())
    out.push(trimmed)
  }
  return out
}

function uniquePhones(values: (string | null | undefined)[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const value of values) {
    const trimmed = value?.trim()
    if (!trimmed) continue
    const key = telephoneKey(trimmed) || trimmed
    if (seen.has(key)) continue
    seen.add(key)
    out.push(trimmed)
  }
  return out
}

type ClientExtras = { adresse: string; firstOrderAt: string | null; contact: ClientContact }

function toListItem(group: Group): ClientListItem & ClientExtras {
  const { account, orders } = group
  const profile = account?.profile
  const latest = orders[0]
  const counted = orders.filter((order) => !isCancelled(order))

  const prenom = profile?.prenom || account?.metaPrenom || latest?.prenom || ''
  const nom = profile?.nom || account?.metaNom || latest?.nom || ''

  const telephones = uniquePhones([profile?.telephone, ...orders.map((order) => order.telephone)])
  const emails = unique([account?.email, ...orders.map((order) => order.email)])

  // An in-store order carries the shop's address, not the client's, so the
  // address comes from the profile or the latest home delivery.
  const home = orders.find((order) => order.delivery_method !== 'boutique')
  const place = profile?.adresse
    ? { adresse: profile.adresse, ville: profile.ville, gouvernorat: profile.gouvernorat }
    : home
      ? { adresse: home.adresse, ville: home.ville, gouvernorat: home.gouvernorat }
      : { adresse: '', ville: profile?.ville ?? '', gouvernorat: profile?.gouvernorat ?? '' }
  const adresse = [place.adresse, place.ville, place.gouvernorat].filter(Boolean).join(', ')

  return {
    id: group.id,
    name: `${prenom} ${nom}`.trim() || (account?.email ?? '—'),
    telephone: telephones[0] ?? '',
    email: emails[0] ?? null,
    ville: place.ville,
    hasAccount: Boolean(account),
    orderCount: counted.length,
    totalSpent: counted.reduce((sum, order) => sum + orderAmount(order), 0),
    lastOrderAt: latest?.created_at ?? null,
    firstOrderAt: orders.at(-1)?.created_at ?? null,
    telephones,
    emails,
    adresse,
    contact: { prenom, nom, ...place },
  }
}

// ---------- PUBLIC API ----------

/** Every client, most recent buyer first; accounts that never ordered last. */
export async function listShopClients(): Promise<ClientListItem[]> {
  const [orders, accounts] = await Promise.all([loadOrders(), loadAccounts()])
  const groups = groupClients(orders, accounts)

  return [...groups.values()]
    .map((group) => {
      const { adresse: _adresse, firstOrderAt: _first, contact: _contact, ...item } = toListItem(group)
      return item
    })
    .sort((a, b) => {
      if (a.lastOrderAt && b.lastOrderAt) return b.lastOrderAt.localeCompare(a.lastOrderAt)
      if (a.lastOrderAt) return -1
      if (b.lastOrderAt) return 1
      return a.name.localeCompare(b.name, 'fr')
    })
}

const ID_BATCH = 50

/**
 * One client with their history. Returns `{ redirectTo }` when the id is
 * a phone number that now belongs to an account, so the URL settles on
 * the account's id.
 */
export async function getShopClient(
  id: string,
): Promise<ClientDetail | { redirectTo: string } | undefined> {
  const [orders, accounts] = await Promise.all([loadOrders(), loadAccounts()])
  const groups = groupClients(orders, accounts)

  let group = groups.get(id)
  if (!group && (id.startsWith('t-') || id.startsWith('o-'))) {
    // The number (or order) was folded into an account.
    const owner = [...groups.values()].find((candidate) =>
      candidate.orders.some((order) =>
        id.startsWith('t-')
          ? !order.user_id && telephoneKey(order.telephone) === id.slice(2)
          : order.reference === id.slice(2),
      ),
    )
    if (owner) return { redirectTo: owner.id }
  }
  if (!group) return undefined

  const base = toListItem(group)
  const supabase = createAdminClient()
  const orderIds = group.orders.map((order) => order.id)

  const itemsByOrder = new Map<string, ClientOrder['items']>()
  const paidByOrder = new Map<string, number>()
  for (let i = 0; i < orderIds.length; i += ID_BATCH) {
    const batch = orderIds.slice(i, i + ID_BATCH)
    const [items, installments] = await Promise.all([
      fetchAll((from, to) =>
        supabase
          .from('order_items')
          .select('id, order_id, sku, name, quantity, price_ttc')
          .in('order_id', batch)
          .order('id')
          .range(from, to),
      ),
      fetchAll((from, to) =>
        supabase
          .from('order_installments')
          .select('id, order_id, amount')
          .in('order_id', batch)
          .not('paid_at', 'is', null)
          .order('id')
          .range(from, to),
      ),
    ]).catch((error: Error) => {
      throw new Error(`Impossible de charger l'historique du client : ${error.message}`)
    })

    type ItemRow = { order_id: string; sku: string; name: string; quantity: number; price_ttc: number | string }
    for (const row of items as ItemRow[]) {
      const list = itemsByOrder.get(row.order_id) ?? []
      list.push({ sku: row.sku, name: row.name, quantity: row.quantity, priceTTC: Number(row.price_ttc) })
      itemsByOrder.set(row.order_id, list)
    }
    for (const row of installments as { order_id: string; amount: number | string }[]) {
      paidByOrder.set(row.order_id, (paidByOrder.get(row.order_id) ?? 0) + Number(row.amount))
    }
  }

  const clientOrders: ClientOrder[] = group.orders.map((order) => ({
    id: order.id,
    reference: order.reference,
    createdAt: order.created_at,
    amount: orderAmount(order),
    status: order.status,
    deliveryStatus: order.delivery_status,
    paymentMethod: order.payment_method,
    source: order.source === 'conseiller' ? 'conseiller' : 'web',
    cancelled: isCancelled(order),
    items: itemsByOrder.get(order.id) ?? [],
  }))

  const counted = clientOrders.filter((order) => !order.cancelled)
  // Paid in full, or — for an instalment sale still running — what has
  // been collected so far.
  const amountPaid = counted.reduce(
    (sum, order) =>
      sum + (order.status === 'payee' ? order.amount : Math.min(paidByOrder.get(order.id) ?? 0, order.amount)),
    0,
  )

  const products = new Map<string, ClientDetail['products'][number]>()
  for (const order of counted) {
    for (const item of order.items) {
      const entry = products.get(item.sku) ?? { sku: item.sku, name: item.name, quantity: 0, amount: 0 }
      entry.quantity += item.quantity
      entry.amount += item.priceTTC * item.quantity
      products.set(item.sku, entry)
    }
  }

  return {
    ...base,
    stats: {
      orderCount: counted.length,
      totalSpent: base.totalSpent,
      amountPaid,
      averageOrder: counted.length > 0 ? base.totalSpent / counted.length : 0,
    },
    orders: clientOrders,
    products: [...products.values()].sort((a, b) => b.amount - a.amount),
  }
}
