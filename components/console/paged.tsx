'use client'

import { Children, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

// Pagination for any list, on either side of the console. Rows are passed
// as children — from a Client or a Server Component — and only the current
// page of them is put in the DOM, which is what made long lists slow.

const SIZES = [25, 50, 100]

/**
 * `resetKey` is whatever the list is filtered by: when it changes, the
 * list goes back to its first page.
 */
function usePage(count: number, resetKey: string) {
  const [state, setState] = useState({ key: resetKey, page: 1 })
  const [size, setSize] = useState(SIZES[0])
  const pages = Math.max(1, Math.ceil(count / size))
  // Clamped: rows can disappear under the last page.
  const page = Math.min(state.key === resetKey ? state.page : 1, pages)
  return {
    count,
    page,
    pages,
    size,
    start: (page - 1) * size,
    end: Math.min(page * size, count),
    go: (next: number) => setState({ key: resetKey, page: next }),
    resize: (next: number) => {
      setSize(next)
      setState({ key: resetKey, page: 1 })
    },
  }
}

/**
 * A link, not a button: pages shown read-only sit in a disabled fieldset
 * (write-area.tsx), where buttons stop working but links do not — and
 * someone who may only look still has to reach the other pages.
 */
function PageStep({
  label,
  disabled,
  onStep,
  children,
}: {
  label: string
  disabled: boolean
  onStep: () => void
  children: React.ReactNode
}) {
  if (disabled) {
    return (
      <span className="list-pager-step" role="link" aria-disabled="true" aria-label={label}>
        {children}
      </span>
    )
  }
  return (
    <a
      href="#"
      className="list-pager-step"
      aria-label={label}
      onClick={(event) => {
        event.preventDefault()
        onStep()
      }}
    >
      {children}
    </a>
  )
}

function Pager({ paging, onMove }: { paging: ReturnType<typeof usePage>; onMove: () => void }) {
  const { count, page, pages, size, start, end, go, resize } = paging
  const move = (next: number) => {
    go(next)
    onMove()
  }
  return (
    <nav className="list-pager" aria-label="Pagination">
      <span aria-live="polite">
        {start + 1}–{end} sur {count}
      </span>
      <select
        aria-label="Lignes par page"
        value={size}
        onChange={(event) => resize(Number(event.target.value))}
      >
        {SIZES.map((option) => (
          <option key={option} value={option}>
            {option} par page
          </option>
        ))}
      </select>
      <div className="list-pager-buttons">
        <PageStep label="Page précédente" disabled={page === 1} onStep={() => move(page - 1)}>
          <ChevronLeft size={16} />
        </PageStep>
        <span>
          Page {page} / {pages}
        </span>
        <PageStep label="Page suivante" disabled={page === pages} onStep={() => move(page + 1)}>
          <ChevronRight size={16} />
        </PageStep>
      </div>
    </nav>
  )
}

/** Stands in for a table's <tbody>. The pager is a last row of its own. */
export function PagedBody({
  children,
  resetKey = '',
}: {
  children: React.ReactNode
  resetKey?: string
}) {
  const ref = useRef<HTMLTableSectionElement>(null)
  const rows = Children.toArray(children)
  const paging = usePage(rows.length, resetKey)
  return (
    <>
      <tbody ref={ref}>{rows.slice(paging.start, paging.end)}</tbody>
      {rows.length > SIZES[0] ? (
        <tbody className="list-pager-body">
          <tr>
            <td colSpan={99}>
              <Pager
                paging={paging}
                onMove={() => ref.current?.closest('table')?.scrollIntoView({ block: 'start' })}
              />
            </td>
          </tr>
        </tbody>
      ) : null}
    </>
  )
}

/** The same for a list of cards or entries. */
export function PagedList({
  as: Tag = 'ul',
  className,
  children,
  resetKey = '',
}: {
  as?: 'ul' | 'div'
  className?: string
  children: React.ReactNode
  resetKey?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const items = Children.toArray(children)
  const paging = usePage(items.length, resetKey)
  return (
    <div ref={ref} className="paged-list">
      <Tag className={className}>{items.slice(paging.start, paging.end)}</Tag>
      {items.length > SIZES[0] ? (
        <Pager paging={paging} onMove={() => ref.current?.scrollIntoView({ block: 'start' })} />
      ) : null}
    </div>
  )
}
