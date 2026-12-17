import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  /**
   * URLs have no useful upper bound.
   *
   * These were varchar(255), and a SharePoint or Google Drive share link runs
   * past that routinely, so pasting one failed the whole card save with a
   * database error the editor could not explain.
   */
  async up() {
    this.schema.alterTable('cards', (table) => {
      table.text('image_url').nullable().alter()
      table.text('link_url').nullable().alter()
      table.text('youtube_url').nullable().alter()
    })
    this.schema.alterTable('boards', (table) => {
      table.text('image_url').nullable().defaultTo(null).alter()
    })
  }

  /** Fails, rather than truncating, if a longer URL has been stored since. */
  async down() {
    this.schema.alterTable('boards', (table) => {
      table.string('image_url').nullable().defaultTo(null).alter()
    })
    this.schema.alterTable('cards', (table) => {
      table.string('image_url').nullable().alter()
      table.string('link_url').nullable().alter()
      table.string('youtube_url').nullable().alter()
    })
  }
}
