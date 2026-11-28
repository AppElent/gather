import { useEffect, useState } from 'react'

export interface Notice {
  message: string
  undo?: { label: string; run: () => void }
  failed?: boolean
}

const NOTICE_MS = 8000

/**
 * One line over the bottom of the page that says what happened, with its Undo
 * (APP-346, artboard D1), in the shape the Tasks pages use. A new notice
 * replaces the one showing.
 */
export function useNotice() {
  const [notice, setNotice] = useState<Notice | null>(null)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])

  const view = (
    // Present before anything is said, so it is read out when it is.
    <div
      role={notice?.failed ? 'alert' : 'status'}
      className="pointer-events-none fixed inset-x-4 bottom-[calc(96px+env(safe-area-inset-bottom))] z-40 flex justify-center md:bottom-6"
    >
      {notice ? (
        <div className="pointer-events-auto flex max-w-[560px] flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-[var(--radius-card)] border-[0.5px] border-[var(--hair-strong)] bg-[var(--surface)] px-4 py-2 text-subhead text-[var(--ink)] shadow-lg">
          <span
            className={`py-1.5 ${
              notice.failed ? 'font-semibold text-[var(--danger)]' : ''
            }`}
          >
            {notice.message}
          </span>
          {notice.undo ? (
            <button
              type="button"
              onClick={() => {
                notice.undo?.run()
                setNotice(null)
              }}
              className="min-h-[var(--size-control-min)] cursor-pointer border-0 bg-transparent px-2 font-semibold text-[var(--accent-text)]"
            >
              {notice.undo.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
  return { show: setNotice, view }
}
