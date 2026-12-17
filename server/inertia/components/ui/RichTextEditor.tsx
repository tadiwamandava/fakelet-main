import { useEffect } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import { Bold, Code, Italic, Link2, List, ListOrdered, Quote, Strikethrough } from 'lucide-react'
import { editorExtensions, EDITOR_FIELD } from '#shared/editor_schema'
import { useCollabDocument, useCollabPeers } from '~/lib/collab'

interface RichTextEditorProps {
  /** Room name: `card:<id>` or `board:<id>`. */
  document: string
  /** Falls back to read-only HTML when collaboration is unavailable. */
  fallbackHtml?: string | null
  placeholder?: string
  /** Taller for a board document than for a card description. */
  minHeight?: string
  /**
   * Whether the document is empty, as it changes. The text saves itself, so a
   * parent holding a copy of it is always a little behind what is on screen.
   */
  onEmptyChange?: (empty: boolean) => void
}

/**
 * A rich-text editor several people can type in at once.
 *
 * There is no save button and no dirty state, on purpose: edits reach everyone
 * else as they are typed and the server persists on a pause. That is the whole
 * point of collaborative editing, and bolting a save step onto it would
 * reintroduce exactly the "who wrote last" question it exists to remove.
 */
export default function RichTextEditor({
  document: documentName,
  fallbackHtml,
  placeholder = 'Start typing…',
  minHeight = '8rem',
  onEmptyChange,
}: RichTextEditorProps) {
  const { session, refused } = useCollabDocument(documentName, true)
  const peers = useCollabPeers(session)

  const editor = useEditor(
    {
      /**
       * Rebuilt once the document syncs. Tiptap cannot swap a Collaboration
       * document after construction, so the editor is keyed to the session.
       */
      extensions: session
        ? [
            ...editorExtensions,
            Collaboration.configure({ document: session.doc, field: EDITOR_FIELD }),
            CollaborationCaret.configure({
              provider: session.provider,
              user: session.identity,

              /**
               * The default paints someone else's selection at 44% of their
               * colour, which buries the text under it. Hand the colour to CSS
               * as a custom property instead and tint it there — the extension
               * has already validated it by this point, so it is safe to
               * interpolate.
               */
              selectionRender: (user: { color: string }) => ({
                class: 'collaboration-carets__selection',
                style: `--collab-color: ${user.color}`,
              }),
            }),
          ]
        : editorExtensions,

      /**
       * Collaboration seeds its own content from the shared document. Passing
       * `content` alongside it would insert a second copy, since a CRDT merges
       * rather than replaces.
       */
      content: session ? undefined : (fallbackHtml ?? ''),
      editable: !!session,
      onUpdate: ({ editor: current }) => onEmptyChange?.(current.isEmpty),
      editorProps: {
        attributes: {
          // Extra headroom so a caret label on the first line has somewhere to
          // sit instead of overlapping the toolbar.
          class: 'prose-hive outline-none px-3 pt-4 pb-2',
          style: `min-height: ${minHeight}`,
          'aria-label': 'Rich text editor',
        },
      },
    },
    [session]
  )

  /**
   * Stop taking input once the server has refused this person. What they had
   * already typed stays on screen, so they can copy anything that did not save.
   */
  useEffect(() => {
    if (session) editor?.setEditable(!refused, false)
  }, [editor, session, refused])

  const button = (label: string, icon: React.ReactNode, active: boolean, run: () => void) => (
    <button
      type="button"
      onClick={run}
      disabled={!editor?.isEditable}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={`p-1.5 rounded transition-colors disabled:opacity-30 ${
        active ? 'bg-brand/10 text-brand' : 'text-muted hover:text-ink'
      }`}
    >
      {icon}
    </button>
  )

  return (
    <div className="rich-text-editor border border-line rounded-lg bg-paper overflow-hidden">
      <div className="flex items-center gap-0.5 border-b border-line px-1.5 py-1 bg-white/60">
        {button('Bold', <Bold size={14} />, !!editor?.isActive('bold'), () =>
          editor?.chain().focus().toggleBold().run()
        )}
        {button('Italic', <Italic size={14} />, !!editor?.isActive('italic'), () =>
          editor?.chain().focus().toggleItalic().run()
        )}
        {button('Strikethrough', <Strikethrough size={14} />, !!editor?.isActive('strike'), () =>
          editor?.chain().focus().toggleStrike().run()
        )}
        <span className="w-px h-4 bg-line mx-1" />
        {button('Bulleted list', <List size={14} />, !!editor?.isActive('bulletList'), () =>
          editor?.chain().focus().toggleBulletList().run()
        )}
        {button('Numbered list', <ListOrdered size={14} />, !!editor?.isActive('orderedList'), () =>
          editor?.chain().focus().toggleOrderedList().run()
        )}
        {button('Quote', <Quote size={14} />, !!editor?.isActive('blockquote'), () =>
          editor?.chain().focus().toggleBlockquote().run()
        )}
        <span className="w-px h-4 bg-line mx-1" />
        {button('Code', <Code size={14} />, !!editor?.isActive('code'), () =>
          editor?.chain().focus().toggleCode().run()
        )}
        <span className="w-px h-4 bg-line mx-1" />
        {button('Link', <Link2 size={14} />, !!editor?.isActive('link'), () => {
          const existing = editor?.getAttributes('link').href as string | undefined
          const href = window.prompt('Link URL', existing ?? 'https://')
          if (href === null) return
          if (!href.trim()) return editor?.chain().focus().unsetLink().run()
          editor?.chain().focus().extendMarkRange('link').setLink({ href: href.trim() }).run()
        })}
      </div>

      <EditorContent editor={editor} />

      {editor?.isEmpty && (
        <p className="pointer-events-none px-3 -mt-8 text-sm text-muted select-none">{placeholder}</p>
      )}

      {/*
        Who else is in the document. The count comes from the same awareness
        channel that positions the carets, so it costs no extra traffic and
        cannot disagree with the labels above it.
      */}
      <div className="flex items-center gap-2 border-t border-line px-3 py-1.5 text-xs text-muted">
        <span
          aria-hidden="true"
          className="w-1.5 h-1.5 rounded-full shrink-0"
          // Your caret colour, so this line and the label other people see
          // above your cursor read as the same person.
          style={{ backgroundColor: session ? session.identity.color : 'var(--color-line)' }}
        />

        {refused ? (
          <span role="alert" className="text-brand">
            Disconnected — changes are no longer being saved. Reload the page to continue.
          </span>
        ) : session ? (
          <>
            <span className="truncate">{session.identity.name}</span>
            <span className="ml-auto shrink-0">
              {peers.length} {peers.length === 1 ? 'person' : 'people'} editing
            </span>
          </>
        ) : (
          <span>Connecting…</span>
        )}
      </div>
    </div>
  )
}
