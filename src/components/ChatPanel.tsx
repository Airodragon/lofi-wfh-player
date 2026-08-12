import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AvatarImage } from './Avatar'
import { useRadio } from '../context/RadioProvider'
import { CHAT_MAX_LENGTH } from '../../shared/radio'
import type { ChatMessage } from '../../shared/radio'

function formatRelativeTime(createdAt: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - createdAt) / 1000))
  if (diffSec < 60) return `${diffSec}s`
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h`
  return `${Math.floor(diffHr / 24)}d`
}

function MessageRow({
  message,
  isSelf,
}: {
  message: ChatMessage
  isSelf: boolean
}) {
  return (
    <li className={`flex gap-2 rounded-xl px-2 py-1.5 ${isSelf ? 'bg-white/10' : 'hover:bg-white/5'}`}>
      <AvatarImage
        avatarId={message.avatarId}
        className="mt-0.5 h-7 w-7 shrink-0 rounded-full object-cover ring-1 ring-white/20"
        alt=""
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p className="truncate text-xs font-medium text-white/85">
            {message.nickname}
            {isSelf && <span className="ml-1 text-[10px] font-normal text-white/40">(you)</span>}
          </p>
          <span className="shrink-0 text-[10px] tabular-nums text-white/35">
            {formatRelativeTime(message.createdAt)}
          </span>
        </div>
        <p className="break-words text-sm leading-snug text-white/75">{message.text}</p>
        {message.trackTitle && (
          <p className="mt-0.5 truncate text-[10px] text-white/35">
            while · {message.trackTitle}
            {message.trackArtist ? ` — ${message.trackArtist}` : ''}
          </p>
        )}
      </div>
    </li>
  )
}

export function ChatPanel() {
  const { messages, sendChat, chatCooldownSec, sessionId, connected } = useRadio()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [hasUnread, setHasUnread] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const lastReadIdRef = useRef<number | null>(null)
  const openRef = useRef(false)
  openRef.current = open

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const el = listRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [open, messages])

  // After connect, baseline from history (or 0 if empty) so history doesn't look unread
  useEffect(() => {
    if (!connected || lastReadIdRef.current !== null) return
    const timer = window.setTimeout(() => {
      if (lastReadIdRef.current !== null) return
      lastReadIdRef.current = messages.length > 0 ? messages[messages.length - 1].id : 0
    }, 600)
    return () => clearTimeout(timer)
  }, [connected, messages])

  useEffect(() => {
    const latestId = messages.length > 0 ? messages[messages.length - 1].id : 0

    if (openRef.current) {
      lastReadIdRef.current = latestId
      setHasUnread(false)
      return
    }

    if (lastReadIdRef.current === null) return

    const unread = messages.some(
      (m) => m.id > lastReadIdRef.current! && m.sessionId !== sessionId,
    )
    setHasUnread(unread)
  }, [messages, open, sessionId])

  const toggleOpen = () => {
    setOpen((wasOpen) => {
      const next = !wasOpen
      if (next) {
        lastReadIdRef.current = messages.length > 0 ? messages[messages.length - 1].id : 0
        setHasUnread(false)
      }
      return next
    })
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (chatCooldownSec > 0 || !connected) return
    const text = draft.trim()
    if (!text) return
    sendChat(text)
    setDraft('')
  }

  const canSend = connected && chatCooldownSec === 0 && draft.trim().length > 0

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={toggleOpen}
        className="glass relative flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/10"
        aria-expanded={open}
        aria-label={hasUnread ? 'Chat — unread messages' : 'Chat'}
        title={hasUnread ? 'Chat — new messages' : 'Chat'}
      >
        <span className="relative inline-flex">
          <ChatIcon />
          {hasUnread && (
            <span
              className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-black/40"
              aria-hidden
            />
          )}
        </span>
        <span className="hidden sm:inline">Chat</span>
      </button>

      {open && (
        <div className="glass-strong absolute left-0 top-full z-50 mt-2 flex w-[min(92vw,360px)] flex-col rounded-2xl p-3 shadow-2xl">
          <p className="mb-2 text-xs font-semibold text-white/80">Room chat</p>

          <ul
            ref={listRef}
            className="mb-3 max-h-72 space-y-0.5 overflow-y-auto overscroll-contain pr-0.5"
          >
            {messages.length === 0 ? (
              <li className="py-8 text-center text-xs text-white/45">No messages yet</li>
            ) : (
              messages.map((message) => (
                <MessageRow
                  key={message.id}
                  message={message}
                  isSelf={message.sessionId === sessionId}
                />
              ))
            )}
          </ul>

          <form onSubmit={onSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, CHAT_MAX_LENGTH))}
              maxLength={CHAT_MAX_LENGTH}
              placeholder={chatCooldownSec > 0 ? `Wait ${chatCooldownSec}s…` : 'Say something…'}
              disabled={!connected || chatCooldownSec > 0}
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/35 outline-none transition focus:border-white/25 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!canSend}
              className="shrink-0 rounded-xl bg-white/15 px-3 py-2 text-xs font-medium text-white/90 transition hover:bg-white/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Send
            </button>
          </form>
        </div>
      )}
    </div>
  )
}

function ChatIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-none stroke-current stroke-2" aria-hidden>
      <path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5z" />
    </svg>
  )
}
