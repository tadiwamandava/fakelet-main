import { BaseModel, column } from '@adonisjs/lucid/orm'
import { DateTime } from 'luxon'

export default class PasswordReset extends BaseModel {
  static table = 'password_resets'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare email: string

  @column()
  declare codeHash: string

  @column.dateTime()
  declare expiresAt: DateTime

  @column.dateTime()
  declare usedAt: DateTime | null

  /** Wrong codes entered against this reset; see password_reset_service. */
  @column()
  declare failedAttempts: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}
