import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'password_resets'

  /** Wrong codes entered so far, so a code can be voided after too many. */
  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.integer('failed_attempts').notNullable().defaultTo(0)
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('failed_attempts')
    })
  }
}
