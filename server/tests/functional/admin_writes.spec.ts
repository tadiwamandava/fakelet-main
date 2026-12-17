import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import * as admin from '#services/admin_writes'
import { createUser } from '#tests/helpers'

test.group('Admin writes', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('the last master cannot be demoted or deleted', async ({ assert }) => {
    const master = await createUser({ isMasterAdmin: true })
    const other = await createUser()

    await assert.rejects(() => admin.toggleMaster(other.id, master.id), /only master admin/)
    await assert.rejects(() => admin.deleteUser(other.id, master.id), /only master admin/)

    await master.refresh()
    assert.isTrue(master.isMasterAdmin)
  })
})
