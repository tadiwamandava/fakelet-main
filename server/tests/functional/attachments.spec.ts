import { rm } from 'node:fs/promises'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import CardAttachment from '#models/card_attachment'
import { UPLOADS_DIR } from '#helpers/uploads'
import { createBoard, createCard, createUser } from '#tests/helpers'

test.group('Card attachments', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  // UPLOADS_DIR is tmp/test-uploads here, set in .env.test.
  group.teardown(() => rm(UPLOADS_DIR, { recursive: true, force: true }))

  test('accepts a file between the old 20MB cap and the advertised 25MB', async ({
    assert,
    client,
  }) => {
    const { column } = await createBoard()
    const card = await createCard(column.id)
    const size = 23 * 1024 * 1024

    const response = await client
      .post(`/cards/${card.id}/attachments`)
      .withGuard('web')
      .loginAs(await createUser())
      .withCsrfToken()
      .file('file', Buffer.alloc(size, 'a'), { filename: 'notes.txt', contentType: 'text/plain' })
      .redirects(0)

    response.assertStatus(302)
    const attachment = await CardAttachment.findByOrFail('card_id', card.id)
    assert.equal(Number(attachment.sizeBytes), size)
  })
})
