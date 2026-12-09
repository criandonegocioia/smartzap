import { contactDb } from '@/lib/supabase-db'
import { normalizePhoneNumber } from '@/lib/phone-formatter'
import { ContactStatus } from '@/types'
import { countItems, type WebhookChange } from './types'

/** Tag aplicada quando o contato é removido da agenda do app (CA-13). */
export const REMOVED_IN_APP_TAG = 'removido no app'

/**
 * Item de `value.state_sync[]` (doc Meta "Onboarding WhatsApp Business app users"):
 * `type: "contact"`, `contact { full_name, first_name, phone_number, user_id }`,
 * `action` (`add` — inclui edição — ou `remove`) e `metadata.timestamp`.
 * Em `remove` a Meta não envia `full_name`/`first_name`.
 */
interface StateSyncItem {
  type?: string
  action?: string
  contact?: {
    full_name?: string
    first_name?: string
    phone_number?: string
    user_id?: string
  }
  metadata?: { timestamp?: string }
}

/** CA-12: `add` (e edição, que a Meta também envia como `add`) cria ou atualiza pelo telefone. */
async function upsertContact(phone: string, name: string | undefined): Promise<void> {
  const existing = await contactDb.getByPhone(phone)

  if (existing) {
    const tags = existing.tags || []
    const update: { name?: string; tags?: string[] } = {}
    if (name) update.name = name
    // Voltou para a agenda do app: tira a marca de removido.
    if (tags.includes(REMOVED_IN_APP_TAG)) {
      update.tags = tags.filter((t) => t !== REMOVED_IN_APP_TAG)
    }
    if (Object.keys(update).length > 0) await contactDb.update(existing.id, update)
    return
  }

  // Estar na agenda do app não é consentimento de marketing: status "Desconhecido".
  await contactDb.add({ name: name || '', phone, status: ContactStatus.UNKNOWN, tags: [] })
}

/** CA-13: `remove` só marca a tag; nunca apaga o contato nem as conversas. */
async function markContactRemoved(phone: string): Promise<void> {
  const existing = await contactDb.getByPhone(phone)
  if (!existing) return

  const tags = existing.tags || []
  if (tags.includes(REMOVED_IN_APP_TAG)) return
  await contactDb.update(existing.id, { tags: [...tags, REMOVED_IN_APP_TAG] })
}

/**
 * `smb_app_state_sync`: sincronização de contatos do app WhatsApp Business.
 */
export async function handleSmbAppStateSync(change: WebhookChange): Promise<void> {
  const items: StateSyncItem[] = Array.isArray(change.value?.state_sync)
    ? change.value.state_sync
    : []

  let added = 0
  let removed = 0
  let skipped = 0

  for (const item of items) {
    const rawPhone = item.contact?.phone_number
    if (item.type !== 'contact' || !rawPhone) {
      skipped++
      continue
    }
    const phone = normalizePhoneNumber(rawPhone)
    if (!phone) {
      skipped++
      continue
    }

    if (item.action === 'add' || item.action === 'edit') {
      const name = item.contact?.full_name || item.contact?.first_name
      await upsertContact(phone, name?.trim() || undefined)
      added++
    } else if (item.action === 'remove') {
      await markContactRemoved(phone)
      removed++
    } else {
      skipped++
    }
  }

  console.log(
    '[Coexistência] smb_app_state_sync processado:',
    JSON.stringify({ items: countItems(change.value?.state_sync), added, removed, skipped })
  )
}
