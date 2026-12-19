import { useRef, useState } from 'react'
import { FileFilter } from './FileFilter.tsx'
import { rowsFor } from '../lib/deck.ts'
import { splitDiff } from '../lib/diff.ts'
import { highlight } from '../lib/highlight.ts'
import type { Action } from '../lib/review.ts'
import type { DeckCard, DiffRow, ReviewComment, ReviewState } from '../lib/types.ts'
import { ProvisionalModal, ReviewDialog, type Draft } from './Dialogs.tsx'

interface FileDiff {
  path: string
  cards: DeckCard[]
  rows: DiffRow[]
}

function groupFiles(deck: DeckCard[], hidden: string[]) {
  const files = new Map<string, FileDiff>()
  const owners = new Map<number, DeckCard>()
  const excluded = new Set(hidden)
  for (const card of deck) {
    for (const row of card.rows) {
      if (row.type === 'gap' || excluded.has(row.file)) continue
      let file = files.get(row.file)
      if (!file) {
        file = { path: row.file, cards: [], rows: [] }
        files.set(row.file, file)
      }
      if (file.cards.at(-1) !== card) file.cards.push(card)
      // Overlapping cards share context. Anchor new comments to the first matching card.
      if (!owners.has(row.idx)) {
        owners.set(row.idx, card)
        file.rows.push(row)
      }
    }
  }
  for (const file of files.values()) file.rows.sort((a, b) => a.idx - b.idx)
  return { files: [...files.values()].sort((a, b) => a.rows[0].idx - b.rows[0].idx), owners }
}

interface Props {
  deck: DeckCard[]
  review: ReviewState
  dispatch: (action: Action) => void
  onFilter: (hidden: string[]) => void
}

export function FilesChanged({ deck, review, dispatch, onFilter }: Props) {
  const sections = useRef(new Map<string, HTMLDetailsElement>())
  const navigate = (path: string) => {
    const section = sections.current.get(path)
    if (!section) return
    section.open = true
    section.scrollIntoView({ block: 'start' })
  }
  const { files, owners } = groupFiles(deck, review.hiddenFiles)
  const [split, setSplit] = useState(false)
  const [flag, setFlag] = useState<DeckCard | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const byId = new Map(deck.map((card) => [card.id, card]))
  const flags = new Map<number, DeckCard[]>()
  for (const card of deck) {
    if (!card.provisional) continue
    // Anchor the card's suggestion before trailing context, once per affected file.
    const anchors = new Map<string, DiffRow>()
    for (const row of card.rows) {
      if (row.type === 'gap') continue
      if (row.type !== 'ctx' || !anchors.has(row.file)) anchors.set(row.file, row)
    }
    for (const { idx } of anchors.values()) flags.set(idx, [...(flags.get(idx) ?? []), card])
  }
  const threads = new Map<number, ReviewComment[]>()
  for (const comment of review.comments) {
    const card = byId.get(comment.card)
    if (!card) continue
    const anchor = rowsFor(card, comment.lines).at(-1)
    if (anchor) threads.set(anchor.idx, [...(threads.get(anchor.idx) ?? []), comment])
  }
  const renderLine = (row: DiffRow, side: 'old' | 'next' | 'both') => {
    const old = side === 'old' || row.type === 'del'
    const showComments = side !== 'old' || row.type !== 'ctx'
    return (
      <>
        <div className={`row ${row.type}`}>
          <button type="button" className="gutter" title="Add review comment"
            aria-label={`Comment on ${row.file} ${old ? 'old' : 'new'} line ${old ? row.oldNo : row.newNo}`}
            onClick={() => setDraft({ card: owners.get(row.idx)!, lines: [row.idx, row.idx], existing: null, prefill: null })}>
            {side !== 'next' && <span>{row.oldNo}</span>}
            {side !== 'old' && <span>{row.newNo}</span>}
            <b>+</b>
          </button>
          <span className="sign">{row.type === 'add' ? '+' : row.type === 'del' ? '-' : ' '}</span>
          <span className="src">{highlight(row.text, row.file).map((t, k) =>
            t.cls ? <span key={k} className={t.cls}>{t.text}</span> : t.text,
          )}</span>
        </div>
        {showComments && flags.get(row.idx)?.map((card) => {
          const comment = card.provisional!
          const status = review.cards[card.id]?.provisional
          return (
            <button key={card.id} type="button" className={`diff-comment diff-agent sev-${comment.severity}`}
              onClick={() => setFlag(card)}>
              <strong>Agent {comment.severity}{status && ` (${status})`}</strong> {comment.text}
            </button>
          )
        })}
        {showComments && threads.get(row.idx)?.map((c) => (
          <button key={c.id} type="button" className={`diff-comment sev-${c.severity}`}
            onClick={() => setDraft({ card: byId.get(c.card)!, existing: c, lines: c.lines, prefill: null })}>
            <strong>{c.severity}{!c.lines && ' \u00b7 whole card'}</strong> {c.text}
          </button>
        ))}
      </>
    )
  }

  const renderSplit = (rows: DiffRow[]) => {
    const pairs = splitDiff(rows)
    return (
      <div className="split-diff">
        {(['old', 'next'] as const).map((side) => (
          <div key={side} className="code" style={{ gridRow: `1 / span ${pairs.length}` }}>
            {pairs.map((pair, i) => {
              const row = pair[side]
              const first = pair.old ?? pair.next!
              const prev = pairs[i - 1]
              return (
                <div className="code-inner" key={first.idx}>
                  {(prev?.old ?? prev?.next)?.hunk !== first.hunk && (
                    <div className="row gap">  {first.header}</div>
                  )}
                  {row && renderLine(row, side)}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    )
  }

  const viewed = new Set(files
    .filter(({ cards, path }) => cards.every((c) => review.cards[c.id]?.viewedBy?.includes(path)))
    .map((file) => file.path))
  const percent = files.length ? Math.round(100 * viewed.size / files.length) : 0
  return (
    <div className="diff-layout">
      <FileFilter deck={deck} hidden={review.hiddenFiles} onChange={onFilter} onNavigate={navigate} />
      <main className="files-changed">
        <div className="file-count">
          <strong>Files changed ({files.length})</strong>
          <div className="tabs" role="group" aria-label="Diff layout">
            <button type="button" className={!split ? 'on' : ''} aria-pressed={!split} onClick={() => setSplit(false)}>Combined</button>
            <button type="button" className={split ? 'on' : ''} aria-pressed={split} onClick={() => setSplit(true)}>Split</button>
          </div>
          {files.length ? (
            <div className="diff-progress">
              <div className="progress-track" role="progressbar" aria-label="Files viewed" aria-valuenow={percent}>
                <div style={{ width: `${percent}%` }} />
              </div>
              <span>{viewed.size} / {files.length} viewed ({percent}%)</span>
            </div>
          ) : 'Check files in the sidebar to show their changes.'}
        </div>
        <div className="diff-scroll">
          {files.map(({ path, cards, rows }) => {
            const checked = viewed.has(path)
            return (
              <details className="file-diff" key={path} open={!checked} ref={(section) => {
                if (section) sections.current.set(path, section)
                else sections.current.delete(path)
              }}>
                <summary>
                  <span className="diff-path">{path}</span>
                  <span className="diff-add">+{rows.filter((r) => r.type === 'add').length}</span>
                  <span className="diff-del">−{rows.filter((r) => r.type === 'del').length}</span>
                  <label onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={checked} onChange={(e) => {
                      dispatch({ type: 'setViewed', file: path, cards, viewed: e.target.checked })
                    }} />
                    Viewed
                  </label>
                </summary>
                {split ? renderSplit(rows) : (
                  <div className="code">
                    <div className="code-inner">
                      {rows.map((row, i) => (
                        <div key={row.idx}>
                          {rows[i - 1]?.hunk !== row.hunk && <div className="row gap">  {row.header}</div>}
                          {renderLine(row, 'both')}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </details>
            )
          })}
        </div>
        {flag?.provisional && (
          <ProvisionalModal
            card={flag}
            comment={flag.provisional}
            resolved={Boolean(review.cards[flag.id]?.provisional)}
            onApprove={() => {
              dispatch({ type: 'accept', card: flag.id, dismissProvisional: true })
              setFlag(null)
            }}
            onReview={() => {
              setDraft({ card: flag, lines: null, existing: null, prefill: flag.provisional })
              setFlag(null)
            }}
            onCancel={() => setFlag(null)}
          />
        )}
        {draft && <ReviewDialog draft={draft} dispatch={dispatch} onCancel={() => setDraft(null)} />}
      </main>
    </div>
  )
}
