import Board from '#models/board'
import Card from '#models/card'
import Column from '#models/column'
import User from '#models/user'

let sequence = 0

export const PASSWORD = 'correct-horse'

export function createUser(attrs: Partial<{ isAdmin: boolean; isMasterAdmin: boolean }> = {}) {
  sequence++
  return User.create({
    email: `user${sequence}@example.test`,
    password: PASSWORD,
    isAdmin: attrs.isAdmin ?? true,
    isMasterAdmin: attrs.isMasterAdmin ?? false,
  })
}

/** A board with one column, which is the least a card needs to exist. */
export async function createBoard() {
  const board = await Board.create({ title: 'Test board' })
  const column = await Column.create({ boardId: board.id, title: 'Column', position: 0 })
  return { board, column }
}

export function createCard(columnId: number, attrs: Record<string, unknown> = {}) {
  return Card.create({ columnId, title: 'Card', position: 0, version: 1, ...attrs })
}
