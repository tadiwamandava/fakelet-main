import { createHash } from 'node:crypto'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import PasswordReset from '#models/password_reset'
import User from '#models/user'
import { consumePasswordReset } from '#services/password_reset_service'
import { createUser } from '#tests/helpers'

const CODE = '123456'

function issueCode(email: string) {
  return PasswordReset.create({
    email,
    codeHash: createHash('sha256').update(CODE).digest('hex'),
    expiresAt: DateTime.now().plus({ minutes: 15 }),
  })
}

test.group('Password reset', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('changes the password and ends every session and API token', async ({ assert }) => {
    const user = await createUser()
    await User.accessTokens.create(user)
    await issueCode(user.email)

    assert.isTrue(await consumePasswordReset(user.email, CODE, 'a-new-password'))

    const updated = await User.verifyCredentials(user.email, 'a-new-password')
    assert.isNotNull(updated.sessionsValidFrom)
    const tokens = await db.from('auth_access_tokens').where('tokenable_id', user.id)
    assert.lengthOf(tokens, 0)
  })

  test('a code works once', async ({ assert }) => {
    const user = await createUser()
    await issueCode(user.email)

    assert.isTrue(await consumePasswordReset(user.email, CODE, 'a-new-password'))
    assert.isFalse(await consumePasswordReset(user.email, CODE, 'another-password'))
  })

  test('four wrong guesses still leave the code usable', async ({ assert }) => {
    const user = await createUser()
    await issueCode(user.email)

    for (let i = 0; i < 4; i++) {
      assert.isFalse(await consumePasswordReset(user.email, '000000', 'a-new-password'))
    }
    assert.isTrue(await consumePasswordReset(user.email, CODE, 'a-new-password'))
  })

  test('a fifth wrong guess voids the code, even from parallel requests', async ({ assert }) => {
    const user = await createUser()
    await issueCode(user.email)

    await Promise.all(
      Array.from({ length: 5 }, () => consumePasswordReset(user.email, '000000', 'a-new-password'))
    )
    assert.isFalse(await consumePasswordReset(user.email, CODE, 'a-new-password'))
  })
})
