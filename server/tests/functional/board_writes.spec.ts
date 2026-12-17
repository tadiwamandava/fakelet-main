import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Card from '#models/card'
import * as writes from '#services/board_writes'
import { createBoard, createCard } from '#tests/helpers'

test.group('Board writes', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('refuses a card save made against a stale version', async ({ assert }) => {
    const { column } = await createBoard()
    const card = await createCard(column.id)

    await writes.updateCard(card.id, { title: 'First' }, null, 1)

    await assert.rejects(
      () => writes.updateCard(card.id, { title: 'Second' }, null, 1),
      'Someone else edited this card while you had it open.'
    )
    await card.refresh()
    assert.equal(card.title, 'First')
  })

  test('deleting a column archives its cards instead of destroying them', async ({ assert }) => {
    const { board, column } = await createBoard()
    const cardGroup = await writes.createGroup(column.id, { title: 'Group' }, null)
    const loose = await createCard(column.id)
    const grouped = await Card.create({ groupId: cardGroup.id, title: 'Grouped', position: 0 })

    await writes.deleteColumn(column.id, null)

    for (const card of [loose, grouped]) {
      await card.refresh()
      assert.isTrue(card.isDeleted)
      assert.equal(card.archivedBoardId, board.id)
    }
  })
})
