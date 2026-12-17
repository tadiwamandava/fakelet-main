import { createHash, randomInt } from 'node:crypto'
import { DateTime } from 'luxon'
import hash from '@adonisjs/core/services/hash'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import PasswordReset from '#models/password_reset'
import { disconnectCollabUser } from '#services/collab_server'
import { sendPasswordResetEmail } from '#services/mail_service'

/**
 * Wrong guesses a code survives.
 *
 * The route throttle counts by IP address, which does nothing against guesses
 * spread over many of them. A six-digit code is only as strong as the number of
 * tries allowed at it, so that number is kept with the code itself.
 */
const MAX_ATTEMPTS = 5

function hashCode(code: string): string {
  return createHash('sha256').update(code).digest('hex')
}

/**
 * Issues a single-use, 15-minute reset code and emails it.
 *
 * Silently does nothing when the address is unknown — callers must respond
 * identically either way so the endpoint cannot be used to discover which
 * emails have accounts.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const user = await User.findBy('email', email)
  if (!user) return

  const code = String(randomInt(100000, 999999))

  // Invalidate any previous unused resets for this email
  await PasswordReset.query()
    .where('email', email)
    .whereNull('used_at')
    .update({ used_at: DateTime.now().toSQL() })

  await PasswordReset.create({
    email,
    codeHash: hashCode(code),
    expiresAt: DateTime.now().plus({ minutes: 15 }),
  })

  await sendPasswordResetEmail(email, code)
}

/**
 * Verifies a reset code and sets the new password.
 *
 * The password is hashed explicitly and written with a query builder update
 * rather than model.save(), because the withAuthFinder beforeSave hook proved
 * unreliable here and would store the password in plain text.
 *
 * Every session and API token is ended at the same time, as `setPassword` in
 * #services/admin_writes does: a password is usually reset because the old one
 * is not trusted any more, and whoever had it may still be signed in.
 *
 * @returns true when the code was valid and the password changed
 */
export async function consumePasswordReset(
  email: string,
  code: string,
  password: string
): Promise<boolean> {
  const userId = await db.transaction(async (trx) => {
    /**
     * Looked up by email alone and locked, so that a wrong code has a row to be
     * counted against and parallel guesses cannot all read the same count.
     */
    const reset = await PasswordReset.query({ client: trx })
      .where('email', email)
      .whereNull('used_at')
      .where('expires_at', '>', DateTime.now().toSQL()!)
      .orderBy('id', 'desc')
      .forUpdate()
      .first()

    if (!reset) return null

    if (reset.codeHash !== hashCode(code)) {
      // Returned rather than thrown: a rollback would forget the attempt.
      reset.failedAttempts++
      if (reset.failedAttempts >= MAX_ATTEMPTS) reset.usedAt = DateTime.now()
      await reset.save()
      return null
    }

    const user = await User.findByOrFail('email', email, { client: trx })
    await User.query({ client: trx })
      .where('id', user.id)
      .update({
        password: await hash.make(password),
        sessions_valid_from: DateTime.now().toSQL(),
      })
    await trx.from('auth_access_tokens').where('tokenable_id', user.id).delete()

    reset.usedAt = DateTime.now()
    await reset.save()

    return user.id
  })

  if (userId === null) return false

  await disconnectCollabUser(userId)
  return true
}
