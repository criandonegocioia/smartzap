import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'

vi.mock('@/lib/supabase-db', () => ({
  contactDb: {
    getByPhone: vi.fn(),
    add: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
}))

vi.mock('@/lib/inbox/inbox-db', () => ({
  removeConversation: vi.fn(),
}))

import { handleSmbAppStateSync, REMOVED_IN_APP_TAG } from './smb-app-state-sync'
import { contactDb } from '@/lib/supabase-db'
import { removeConversation } from '@/lib/inbox/inbox-db'
import { ContactStatus } from '@/types'

const mockGetByPhone = contactDb.getByPhone as Mock
const mockAdd = contactDb.add as Mock
const mockUpdate = contactDb.update as Mock

/** Payload no formato da doc da Meta (`smb_app_state_sync`). */
function syncChange(items: unknown[]) {
  return {
    field: 'smb_app_state_sync',
    value: {
      messaging_product: 'whatsapp',
      metadata: { display_phone_number: '5511900000000', phone_number_id: '123' },
      state_sync: items,
    },
  }
}

const addItem = {
  type: 'contact',
  contact: { full_name: 'Maria Souza', first_name: 'Maria', phone_number: '5511988887777' },
  action: 'add',
  metadata: { timestamp: '1733700000' },
}

const removeItem = {
  type: 'contact',
  contact: { phone_number: '5511988887777' },
  action: 'remove',
  metadata: { timestamp: '1733700100' },
}

function expectNothingDeleted() {
  expect(contactDb.delete).not.toHaveBeenCalled()
  expect(contactDb.deleteMany).not.toHaveBeenCalled()
  expect(removeConversation).not.toHaveBeenCalled()
}

describe('handleSmbAppStateSync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    mockGetByPhone.mockResolvedValue(undefined)
    mockAdd.mockResolvedValue({ id: 'c_new' })
    mockUpdate.mockResolvedValue({ id: 'c_1' })
  })

  it('CA-12: add cria o contato com nome e telefone normalizado', async () => {
    await handleSmbAppStateSync(syncChange([addItem]))

    expect(mockGetByPhone).toHaveBeenCalledWith('+5511988887777')
    expect(mockAdd).toHaveBeenCalledWith({
      name: 'Maria Souza',
      phone: '+5511988887777',
      status: ContactStatus.UNKNOWN,
      tags: [],
    })
    expect(mockUpdate).not.toHaveBeenCalled()
    expectNothingDeleted()
  })

  it('CA-12: add de contato existente atualiza o nome (edição) sem mexer no status', async () => {
    mockGetByPhone.mockResolvedValue({ id: 'c_1', phone: '+5511988887777', name: 'Maria', tags: ['vip'] })

    await handleSmbAppStateSync(syncChange([addItem]))

    expect(mockAdd).not.toHaveBeenCalled()
    expect(mockUpdate).toHaveBeenCalledWith('c_1', { name: 'Maria Souza' })
  })

  it('CA-12: add de contato marcado como removido tira a tag', async () => {
    mockGetByPhone.mockResolvedValue({ id: 'c_1', phone: '+5511988887777', tags: ['vip', REMOVED_IN_APP_TAG] })

    await handleSmbAppStateSync(syncChange([addItem]))

    expect(mockUpdate).toHaveBeenCalledWith('c_1', { name: 'Maria Souza', tags: ['vip'] })
  })

  it('CA-13: remove só adiciona a tag "removido no app", sem apagar nada', async () => {
    mockGetByPhone.mockResolvedValue({ id: 'c_1', phone: '+5511988887777', name: 'Maria', tags: ['vip'] })

    await handleSmbAppStateSync(syncChange([removeItem]))

    expect(REMOVED_IN_APP_TAG).toBe('removido no app')
    expect(mockUpdate).toHaveBeenCalledTimes(1)
    expect(mockUpdate).toHaveBeenCalledWith('c_1', { tags: ['vip', 'removido no app'] })
    expect(mockAdd).not.toHaveBeenCalled()
    expectNothingDeleted()
  })

  it('CA-13: remove de contato já marcado ou inexistente não faz nada', async () => {
    mockGetByPhone.mockResolvedValueOnce({ id: 'c_1', tags: [REMOVED_IN_APP_TAG] })
    mockGetByPhone.mockResolvedValueOnce(undefined)

    await handleSmbAppStateSync(syncChange([removeItem, removeItem]))

    expect(mockUpdate).not.toHaveBeenCalled()
    expect(mockAdd).not.toHaveBeenCalled()
    expectNothingDeleted()
  })

  it('ignora item sem telefone ou de outro tipo', async () => {
    await handleSmbAppStateSync(
      syncChange([
        { ...addItem, contact: { full_name: 'Sem Fone', user_id: 'BR.1' } },
        { ...addItem, type: 'label' },
      ])
    )
    expect(mockGetByPhone).not.toHaveBeenCalled()
    expect(mockAdd).not.toHaveBeenCalled()
  })
})
