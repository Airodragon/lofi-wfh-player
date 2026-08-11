import { useState } from 'react'
import { useRadio } from '../context/RadioProvider'
import { InlineFeedback } from './InlineFeedback'
import { AvatarImage } from './Avatar'

type VoteFeedback =
  | { variant: 'info'; title: string; detail: string }
  | { variant: 'error'; title: string; detail?: string }

function formatVoteError(error: string): VoteFeedback {
  if (error === 'already_voted' || error.toLowerCase().includes('already voted')) {
    return {
      variant: 'info',
      title: 'You already voted',
      detail: 'One bump per song — your vote is already counted',
    }
  }

  return { variant: 'error', title: "Couldn't register vote", detail: error }
}

export function QueuePanel() {
  const { state, vote } = useRadio()
  const [open, setOpen] = useState(false)
  const [feedback, setFeedback] = useState<VoteFeedback | null>(null)

  const handleVote = async (id: number) => {
    setFeedback(null)
    const result = await vote(id)
    if (!result.ok) setFeedback(formatVoteError(result.error ?? 'Could not vote'))
  }

  return (
    <div className="absolute bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-3 z-30 sm:bottom-32 sm:right-6">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="touch-target glass mb-2 ml-auto flex min-h-[44px] items-center gap-2 rounded-full px-3 py-2 text-xs font-medium text-white/80 transition hover:bg-white/10 active:bg-white/15"
      >
        Queue ({state.queue.length})
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-black/40 sm:hidden" aria-hidden onClick={() => setOpen(false)} />
          <div className="glass-strong fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 max-h-[min(50vh,320px)] overflow-hidden rounded-2xl p-3 shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:max-h-none sm:w-[min(90vw,320px)]">
          <p className="mb-2 text-xs font-semibold text-white/80">Up next · vote to bump</p>

          {state.queue.length === 0 ? (
            <p className="py-6 text-center text-xs text-white/45">
              Queue is empty — request a song to fill it up
            </p>
          ) : (
            <>
              {feedback && (
                <InlineFeedback variant={feedback.variant} title={feedback.title} detail={feedback.detail} />
              )}

              <div className={`max-h-[min(36vh,192px)] space-y-1 overflow-y-auto sm:max-h-48 ${feedback ? 'mt-2' : ''}`}>
                {state.queue.map((item, i) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-white/5"
                  >
                    <span className="w-4 text-[10px] tabular-nums text-white/30">{i + 1}</span>
                    {item.albumArt && (
                      <img src={item.albumArt} alt="" className="h-8 w-8 rounded object-cover" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs text-white">{item.title}</p>
                      <p className="truncate text-[10px] text-white/50">{item.artist}</p>
                      {item.requesterNickname && (
                        <p className="mt-0.5 flex items-center gap-1 truncate text-[9px] text-white/35">
                          {item.requesterAvatarId && (
                            <AvatarImage
                              avatarId={item.requesterAvatarId}
                              className="inline h-3.5 w-3.5 rounded-full object-cover"
                            />
                          )}
                          {item.requesterNickname}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleVote(item.id)}
                      className="touch-target flex min-h-[36px] min-w-[44px] items-center justify-center gap-1 rounded-full bg-white/10 px-2.5 py-1.5 text-[10px] text-white/80 transition hover:bg-white/20 active:bg-white/25"
                      aria-label={`Vote for ${item.title}`}
                    >
                      ▲ {item.votes}
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
          </div>
        </>
      )}
    </div>
  )
}
