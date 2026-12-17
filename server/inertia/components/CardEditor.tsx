import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { Check, ImagePlus, Link2, Paperclip, Play, Trash2 } from 'lucide-react'
import type { Mutation } from '~/lib/mutations'
import Modal from '~/components/ui/Modal'
import RichTextEditor from '~/components/ui/RichTextEditor'
import { parseYouTube } from '~/lib/youtube'
import { isEmpty } from '~/lib/richText'
import { resolveImageUrl } from '~/utils/imageUrl'
import type { CardData, CardUpdateInput, MoveTarget } from './Card'

type FieldKey = 'title' | 'description' | 'linkUrl' | 'linkTitle'
type MediaMode = 'none' | 'image' | 'youtube'
type ImageTab = 'url' | 'upload'

interface FieldDef { key: FieldKey; label: string; textarea?: boolean }
type FormState = Partial<Record<FieldKey, string>>

interface CardEditorProps {
  open: boolean
  /**
   * `keep` is true when the card already holds something that was saved outside
   * the Save button, so closing must not be taken as abandoning it.
   */
  onClose: (keep: boolean) => void
  card: CardData
  onSave: (data: CardUpdateInput) => void
  saving: boolean
  uploadImage?: Mutation<{ cardId: number; file: File }, { imageUrl: string }>
  uploadAttachment?: Mutation<{ cardId: number; file: File }, { id: number }>
  deleteAttachment?: Mutation<number>
  moveTargets?: MoveTarget[]
  currentMoveKey?: string
  /** Set when the last save lost a race with another editor. */
  conflict?: string | null
}

const FIELDS: FieldDef[] = [
  { key: 'title', label: 'Title (optional)' },
  { key: 'linkUrl', label: 'Link URL' },
  { key: 'linkTitle', label: 'Link label' },
]

function initialMediaMode(card: CardData): MediaMode {
  if (card.imageUrl) return 'image'
  if (card.youtubeUrl) return 'youtube'
  return 'none'
}

export default function CardEditor({ open, onClose, card, onSave, saving, uploadImage, uploadAttachment, deleteAttachment, moveTargets, currentMoveKey, conflict }: CardEditorProps) {
  const [form, setForm] = useState<FormState>({})
  const [mediaMode, setMediaMode] = useState<MediaMode>('none')
  const [imageUrl, setImageUrl] = useState('')
  const [imageTab, setImageTab] = useState<ImageTab>('url')
  const [youtubeUrl, setYoutubeUrl] = useState('')
  const [moveKey, setMoveKey] = useState<string | undefined>(undefined)
  const [justUploaded, setJustUploaded] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const attachmentRef = useRef<HTMLInputElement>(null)
  // Null until the editor reports; the card's own copy lags behind the typing.
  const descriptionEmpty = useRef<boolean | null>(null)

  /**
   * Descriptions and attachments save themselves the moment they are added, and
   * a version past the first means someone has saved the card.
   */
  function close() {
    const hasDescription = !(descriptionEmpty.current ?? isEmpty(card.description))
    onClose(hasDescription || !!card.attachments?.length || (card.version ?? 1) > 1)
  }

  function handleOpen() {
    setForm({
      title: card.title || '',
      linkUrl: card.linkUrl || '',
      linkTitle: card.linkTitle || '',
    })
    setMediaMode(initialMediaMode(card))
    setImageUrl(card.imageUrl || '')
    setYoutubeUrl(card.youtubeUrl || '')
    setMoveKey(currentMoveKey)
    setJustUploaded(false)
  }

  if (open && form.title === undefined) handleOpen()

  /**
   * Forget the draft once the dialog is dismissed.
   *
   * handleOpen only refills the form while it is still empty, so without this
   * the component keeps whatever was last typed: cancel an edit, reopen the
   * card, and the text you just discarded is sitting there again — over the top
   * of whatever the card actually says now.
   */
  useEffect(() => {
    if (open) return
    setForm({})
    descriptionEmpty.current = null
  }, [open])

  const set = (key: FieldKey) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  function selectMedia(mode: MediaMode) {
    setMediaMode(mode)
    if (mode !== 'image') { setImageUrl('') }
    if (mode !== 'youtube') { setYoutubeUrl('') }
    setJustUploaded(false)
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file || !uploadImage) return
    setJustUploaded(false)
    uploadImage.mutate(
      { cardId: card.id, file },
      { onSuccess: (data) => { setImageUrl(data.imageUrl); setJustUploaded(true) } }
    )
    e.target.value = ''
  }

  function handleAttachmentChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file || !uploadAttachment) return
    // Uploads immediately against the saved card, like the image upload does.
    uploadAttachment.mutate({ cardId: card.id, file })
    e.target.value = ''
  }

  /**
   * Whether anything has actually been typed.
   *
   * A freshly added card opens its editor pre-filled with "New card", so
   * comparing against the saved values — rather than just tracking whether the
   * editor was opened — keeps an untouched new card dismissable, and still
   * cleaned up, while protecting one the user has started writing.
   */
  const dirty =
    open &&
    form.title !== undefined &&
    ((form.title ?? '') !== (card.title || '') ||
      (form.linkUrl ?? '') !== (card.linkUrl || '') ||
      (form.linkTitle ?? '') !== (card.linkTitle || '') ||
      imageUrl !== (card.imageUrl || '') ||
      youtubeUrl !== (card.youtubeUrl || '') ||
      (moveKey ?? '') !== (currentMoveKey ?? ''))

  /**
   * A card needs some content, but not specifically a title.
   *
   * Titles are optional — an image, a video or a link can be the whole point
   * of a card — so Save is gated on the card carrying anything at all rather
   * than on the title alone. Without that it would happily save a card with
   * nothing in it, which renders as an empty box nobody can identify or find.
   */
  const hasContent = !!(
    form.title?.trim() ||
    // Saved by the socket, not this form — but a card that has one is not empty.
    !isEmpty(card.description) ||
    form.linkUrl?.trim() ||
    (mediaMode === 'image' && imageUrl.trim()) ||
    (mediaMode === 'youtube' && youtubeUrl.trim()) ||
    card.attachments?.length
  )

  function handleSave() {
    const target =
      moveKey && moveKey !== currentMoveKey
        ? moveTargets?.find((t) => t.key === moveKey)
        : undefined

    onSave({
      id: card.id,
      // The version the editor was opened at — the server's staleness check.
      version: card.version,
      ...form,
      imageUrl: mediaMode === 'image' ? (imageUrl || null) : null,
      youtubeUrl: mediaMode === 'youtube' ? (youtubeUrl || null) : null,
      ...(target ? { groupId: target.groupId, columnId: target.columnId } : {}),
    })
  }

  const tabBtn = (mode: MediaMode, label: string, icon: React.ReactNode) => (
    <button
      key={mode}
      onClick={() => selectMedia(mode)}
      className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md ${
        mediaMode === mode ? 'bg-white text-ink shadow-sm font-medium' : 'text-muted'
      }`}
    >
      {icon}{label}
    </button>
  )

  return (
    <Modal open={open} onClose={close} title="Edit card" dirty={dirty}>
      <div className="flex flex-col gap-3">
        {/*
          The save was refused, so nothing below has been written. The card
          underneath now shows the other person's version; saving again puts
          this text on top of it.
        */}
        {conflict && (
          <div
            role="alert"
            className="rounded-lg border border-brand/30 bg-brand/5 px-3 py-2 text-xs text-brand"
          >
            <span className="font-semibold">Not saved. </span>
            {conflict} Your changes are still here — press Save again to keep them.
          </div>
        )}
        {/*
          The description is a shared document rather than a form field: it
          saves itself as you type and reaches anyone else on the card
          immediately, so it sits outside the Save button's world entirely.
        */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-muted mb-1">
            Description
          </label>
          <RichTextEditor
            document={`card:${card.id}`}
            fallbackHtml={card.description}
            placeholder="Describe this card…"
            onEmptyChange={(empty) => { descriptionEmpty.current = empty }}
          />
        </div>

        {FIELDS.map((field) => (
          <div key={field.key}>
            <label className="block text-xs font-semibold uppercase tracking-wide text-muted mb-1">
              {field.label}
            </label>
            {field.textarea ? (
              <textarea
                rows={3}
                value={form[field.key] ?? ''}
                onChange={set(field.key)}
                className="w-full bg-paper border border-line rounded-lg px-3 py-2 text-sm outline-none focus:border-brand resize-y"
              />
            ) : (
              <input
                value={form[field.key] ?? ''}
                onChange={set(field.key)}
                className="w-full bg-paper border border-line rounded-lg px-3 py-2 text-sm outline-none focus:border-brand"
              />
            )}
          </div>
        ))}

        {/* Location — move the card between groups or out to ungrouped */}
        {moveTargets && moveTargets.length > 1 && (
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-muted mb-1">
              Location
            </label>
            <select
              value={moveKey ?? ''}
              onChange={(e) => setMoveKey(e.target.value)}
              className="w-full bg-paper border border-line rounded-lg px-3 py-2 text-sm outline-none focus:border-brand"
            >
              {moveTargets.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Attachments — documents readers can download */}
        {uploadAttachment && (
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-muted mb-2">
              Attachments
            </label>

            {card.attachments && card.attachments.length > 0 && (
              <ul className="flex flex-col gap-1 mb-2">
                {card.attachments.map((file) => (
                  <li
                    key={file.id}
                    className="flex items-center gap-2 bg-paper border border-line rounded-lg px-3 py-2"
                  >
                    <Paperclip size={13} className="text-muted shrink-0" />
                    <span className="text-sm text-ink truncate flex-1">{file.fileName}</span>
                    <button
                      onClick={() => deleteAttachment?.mutate(file.id)}
                      disabled={deleteAttachment?.isPending}
                      aria-label={`Remove ${file.fileName}`}
                      title="Remove attachment"
                      className="text-muted hover:text-brand transition-colors shrink-0 disabled:opacity-40"
                    >
                      <Trash2 size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <input
              ref={attachmentRef}
              type="file"
              accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv"
              onChange={handleAttachmentChange}
              className="hidden"
            />
            <button
              onClick={() => attachmentRef.current?.click()}
              disabled={uploadAttachment.isPending}
              className="flex items-center gap-2 text-sm border border-dashed border-line rounded-lg px-4 py-3 w-full text-muted hover:border-brand hover:text-brand disabled:opacity-40"
            >
              <Paperclip size={15} />
              {uploadAttachment.isPending ? 'Uploading…' : 'Attach a file'}
            </button>
            <p className="text-xs text-muted mt-1">
              PDF, Word, PowerPoint, Excel, text or CSV — up to 25MB.
            </p>
          </div>
        )}

        {/* Media — mutually exclusive: image or YouTube */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-muted mb-2">
            Media
          </label>
          <div className="flex gap-1 bg-paper border border-line rounded-lg p-1 mb-3 w-fit">
            {tabBtn('none', 'None', null)}
            {tabBtn('image', 'Image', <ImagePlus size={11} />)}
            {tabBtn('youtube', 'YouTube', <Play size={11} />)}
          </div>

          {mediaMode === 'image' && (
            <>
              <div className="flex gap-1 bg-paper border border-line rounded-lg p-1 mb-2 w-fit">
                {(['url', 'upload'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => { setImageTab(tab); setJustUploaded(false) }}
                    className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md ${
                      imageTab === tab ? 'bg-white text-ink shadow-sm font-medium' : 'text-muted'
                    }`}
                  >
                    {tab === 'url' ? <Link2 size={11} /> : <ImagePlus size={11} />}
                    {tab === 'url' ? 'URL' : 'Upload'}
                  </button>
                ))}
              </div>

              {imageTab === 'url' && (
                <input
                  value={imageUrl}
                  onChange={(e) => { setImageUrl(e.target.value); setJustUploaded(false) }}
                  placeholder="https://example.com/image.jpg"
                  className="w-full bg-paper border border-line rounded-lg px-3 py-2 text-sm outline-none focus:border-brand"
                />
              )}

              {imageTab === 'upload' && (
                <>
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/gif,image/webp" onChange={handleFileChange} className="hidden" />
                  <button
                    onClick={() => fileRef.current?.click()}
                    disabled={uploadImage?.isPending}
                    className={`flex items-center gap-2 text-sm border border-dashed rounded-lg px-4 py-3 w-full disabled:opacity-40 ${
                      justUploaded
                        ? 'border-teal text-teal'
                        : 'border-line text-muted hover:border-brand hover:text-brand'
                    }`}
                  >
                    {justUploaded ? <Check size={15} /> : <ImagePlus size={15} />}
                    {uploadImage?.isPending
                      ? 'Uploading…'
                      : justUploaded
                        ? 'Image uploaded — choose another'
                        : 'Choose image file'}
                  </button>
                </>
              )}

              {imageUrl && (
                <div className="mt-2 relative">
                  <img
                    src={resolveImageUrl(imageUrl)}
                    alt="Preview"
                    className="w-full h-40 object-cover rounded-lg border border-line"
                    onError={(e) => { e.currentTarget.style.display = 'none' }}
                  />
                  {justUploaded && (
                    <span className="absolute top-2 left-2 flex items-center gap-1 bg-teal text-white text-[11px] font-medium px-2 py-0.5 rounded-full shadow-sm">
                      <Check size={11} /> Uploaded
                    </span>
                  )}
                </div>
              )}
            </>
          )}

          {mediaMode === 'youtube' && (
            <>
              <input
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                placeholder="https://youtube.com/watch?v=… or /shorts/…"
                className="w-full bg-paper border border-line rounded-lg px-3 py-2 text-sm outline-none focus:border-brand"
              />
              {/*
                Paste a bad link and nothing renders, with no explanation — so
                say which it is while they can still fix it. The Shorts note
                matters because the orientation is read from the link: the same
                video at a /watch URL plays in a landscape frame.
              */}
              {youtubeUrl.trim() &&
                (parseYouTube(youtubeUrl) ? (
                  <p className="text-xs text-muted mt-1">
                    {parseYouTube(youtubeUrl)?.vertical
                      ? 'Short — shown in a portrait frame.'
                      : 'Video — shown in a widescreen frame.'}
                  </p>
                ) : (
                  <p className="text-xs text-brand mt-1">
                    That does not look like a YouTube link, so nothing will embed.
                  </p>
                ))}
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button onClick={close} className="text-sm text-muted px-4 py-2 rounded-lg hover:text-ink">
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !hasContent}
            className="text-sm bg-brand text-white px-4 py-2 rounded-lg disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
