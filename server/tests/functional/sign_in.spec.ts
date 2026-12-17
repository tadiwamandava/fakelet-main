import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import type User from '#models/user'
import { createBoard, createUser } from '#tests/helpers'

/** Follows redirects by hand, so a loop shows up as a path and not a timeout. */
async function visit(client: ApiClient, user: User, start: string) {
  const path = [start]
  while (path.length < 8) {
    const response = await client.get(path.at(-1)!).withGuard('web').loginAs(user).redirects(0)
    const location = response.header('location')
    if (!location) return { path, response }
    path.push(location)
  }
  throw new Error(`Redirect loop: ${path.join(' -> ')}`)
}

test.group('Sign-in page', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('someone who is not an admin lands on it from {$self}')
    .with(['/boards', '/admin', '/login', '/login?redirect=/boards', '/login?redirect=/admin'])
    .run(async ({ assert, client }, start) => {
      const { path, response } = await visit(client, await createUser({ isAdmin: false }), start)

      response.assertStatus(200)
      assert.match(path.at(-1)!, /^\/login/)
    })

  test('a shared board still opens for someone who is not an admin', async ({ assert, client }) => {
    const { board } = await createBoard()
    const user = await createUser({ isAdmin: false })

    const { path, response } = await visit(client, user, `/login?redirect=/boards/${board.id}`)
    response.assertStatus(200)
    assert.match(path.at(-1)!, new RegExp(`^/boards/${board.id}`))
  })

  test('an ordinary admin does not loop on {$self}')
    .with(['/login?redirect=/boards/1/archive', '/login?redirect=/login'])
    .run(async ({ assert, client }, start) => {
      const { path } = await visit(client, await createUser(), start)
      assert.match(path.at(-1)!, /^\/boards/)
    })

  test('an admin is sent on to their destination', async ({ assert, client }) => {
    const { path } = await visit(client, await createUser(), '/login?redirect=/admin')
    assert.match(path.at(-1)!, /^\/admin/)
  })
})
