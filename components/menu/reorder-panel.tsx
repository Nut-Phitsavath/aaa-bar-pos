"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { GripVertical, Check, ChevronUp, ChevronDown } from "lucide-react"
import { useTranslation } from "@/hooks/use-translation"
import { formatMoney } from "@/lib/currency"
import { toast } from "sonner"
import { moveInList } from "@/lib/floor-order"
import { lightDrag } from "@/hooks/light-drag"

type Category = { id: string; name: string }
type Item = { id: string; name: string; localName?: string | null; price?: number }

/**
 * Reordering the menu: categories on the left, the items of one on the right.
 *
 * Opened as a mode rather than a screen, over the same board the menu page
 * normally shows. Tapping a category shows its items, as the board's own
 * category buttons do.
 *
 * Three ways to move a row, all saving on the spot: drag it by the handle
 * (lightDrag - nothing reflows mid-drag, which is what made Motion's Reorder
 * lag), tap it and use the arrows (one-step moves with a finger on the till),
 * or focus the handle and use the arrow keys, Home and End.
 *
 * Nothing calls the parent's refresh while the mode is open: a refetch used to
 * replace the list under a gesture. The till reads the order from the server
 * when it next loads; the board picks it up on Done.
 */
export function ReorderPanel({
    categories,
    items,
    activeCategory,
    onPickCategory,
    onDone,
    onSaved,
}: {
    categories: Category[]
    items: Item[]
    activeCategory: string | null
    onPickCategory: (name: string) => void
    onDone: () => void
    onSaved: () => void
}) {
    const { t } = useTranslation()
    const [cats, setCats] = useState(categories)
    const [rows, setRows] = useState(items)
    const [picked, setPicked] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)

    // What the server last confirmed, so a move that lands where it started
    // writes nothing at all.
    const savedCats = useRef(categories.map((c) => c.id).join())
    const savedRows = useRef(items.map((i) => i.id).join())
    const catList = useRef<HTMLDivElement | null>(null)
    const itemList = useRef<HTMLDivElement | null>(null)

    // Keyed on the ids, not the arrays: the parent builds new arrays on every
    // render, and resetting on those would undo a move the server already has.
    const catsKey = categories.map((c) => c.id).join()
    const itemsKey = items.map((i) => i.id).join()
    useEffect(() => {
        setCats(categories)
        savedCats.current = catsKey
    }, [catsKey])

    useEffect(() => {
        setRows(items)
        setPicked(null)
        savedRows.current = itemsKey
    }, [itemsKey])

    const save = async (kind: "CATEGORY" | "MENU", ids: string[]) => {
        const ref = kind === "CATEGORY" ? savedCats : savedRows
        const key = ids.join()
        if (key === ref.current) return

        setBusy(true)
        try {
            const res = await fetch("/api/menu/order", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kind, ids }),
            })
            if (!res.ok) { toast.error(t.save_failed); return }
            ref.current = key
            toast.success(t.order_saved, { id: "menu-order" })
        } finally { setBusy(false) }
    }

    const moveCat = (from: number, to: number) => {
        const next = moveInList(cats, from, to)
        if (next === cats) return
        setCats(next)
        save("CATEGORY", next.map((c) => c.id))
    }
    const moveRow = (from: number, to: number) => {
        const next = moveInList(rows, from, to)
        if (next === rows) return
        setRows(next)
        save("MENU", next.map((i) => i.id))
    }

    const dragFrom = (e: React.PointerEvent, list: HTMLDivElement | null, onDrop: (from: number, to: number) => void) => {
        const item = (e.currentTarget as HTMLElement).closest<HTMLElement>("[data-row]")
        if (!list || !item) return
        lightDrag(e, { item, list, items: [...list.querySelectorAll<HTMLElement>("[data-row]")], mode: "list", onDrop })
    }

    return (
        <div className="space-y-4">
            <div className="flex items-center gap-3 flex-wrap rounded-xl border border-slate-200 bg-white ps-4 pe-3 py-2.5">
                <GripVertical className="w-5 h-5 text-amber-700 shrink-0" aria-hidden />
                <p className="font-extrabold text-slate-900">{t.reorder_mode}</p>
                <p className="hidden sm:block text-sm text-slate-500 min-w-0 flex-1">{t.menu_reorder_hint}</p>
                <Button
                    className="ms-auto h-11 bg-slate-900 hover:bg-slate-800 font-bold"
                    // The till picks the new order up on its next load; this
                    // tells the page to refresh now that no gesture is running.
                    onClick={() => { onSaved(); onDone() }}
                    disabled={busy}
                >
                    <Check className="w-4 h-4 mr-2" />
                    {t.done}
                </Button>
            </div>

            <div className="grid gap-5 md:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)]">
                <section className="min-w-0">
                    <h2 className="text-sm font-bold text-slate-600 mb-2">
                        {t.categories} <span className="text-slate-400 font-semibold">{cats.length}</span>
                    </h2>
                    <div ref={catList} className="relative rounded-xl border border-slate-200 bg-white overflow-y-auto max-h-[calc(100vh-15rem)]">
                        {cats.map((c, i) => (
                            <div
                                key={c.id}
                                data-row
                                className={`relative flex items-center gap-2 min-h-15 pe-4 ps-1.5 border-b border-slate-100 last:border-0 ${c.name === activeCategory ? "bg-amber-100" : "bg-white hover:bg-slate-50"}`}
                            >
                                <Handle
                                    label={`${c.name} · ${i + 1}/${cats.length}`}
                                    index={i}
                                    count={cats.length}
                                    onMove={(to) => moveCat(i, to)}
                                    onPointerDown={(e) => dragFrom(e, catList.current, moveCat)}
                                />
                                <button
                                    onClick={() => onPickCategory(c.name)}
                                    aria-current={c.name === activeCategory}
                                    className="flex-1 min-w-0 self-stretch text-start font-bold text-base truncate"
                                >
                                    {c.name}
                                </button>
                            </div>
                        ))}
                    </div>
                </section>

                <section className="min-w-0">
                    <h2 className="text-sm font-bold text-slate-600 mb-2">
                        {activeCategory ?? t.all_categories} <span className="text-slate-400 font-semibold">{rows.length}</span>
                    </h2>
                    {rows.length === 0 ? (
                        <p className="rounded-xl border border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-500">
                            {t.no_items_here}
                        </p>
                    ) : (
                        <div ref={itemList} className="relative rounded-xl border border-slate-200 bg-white overflow-y-auto max-h-[calc(100vh-15rem)]">
                            {rows.map((item, i) => {
                                const on = picked === item.id
                                return (
                                    <div
                                        key={item.id}
                                        data-row
                                        onClick={() => setPicked(on ? null : item.id)}
                                        className={`relative flex items-center gap-2 min-h-15 pe-3 ps-1.5 border-b border-slate-100 last:border-0 cursor-pointer ${on
                                            ? "bg-amber-50 shadow-[inset_0_0_0_2px_var(--color-amber-400)] z-[1]"
                                            : "bg-white hover:bg-slate-50"}`}
                                    >
                                        <Handle
                                            label={`${item.localName || item.name} · ${i + 1}/${rows.length}`}
                                            index={i}
                                            count={rows.length}
                                            onMove={(to) => moveRow(i, to)}
                                            onPointerDown={(e) => dragFrom(e, itemList.current, moveRow)}
                                        />
                                        <div className="min-w-0 flex-1 leading-snug">
                                            <p className="font-bold text-base text-slate-900 truncate">{item.localName || item.name}</p>
                                            {item.localName && <p className="text-xs text-slate-500 truncate">{item.name}</p>}
                                        </div>
                                        {item.price !== undefined && (
                                            <span className="tabular-nums font-bold text-slate-700 shrink-0">{formatMoney(item.price)}</span>
                                        )}
                                        {/* One-step moves for a finger on the till. */}
                                        {on && (
                                            <span className="flex gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                                <Button variant="outline" size="icon" className="h-11 w-11 border-amber-300" aria-label={t.move_up} disabled={i === 0} onClick={() => moveRow(i, i - 1)}>
                                                    <ChevronUp className="w-5 h-5" />
                                                </Button>
                                                <Button variant="outline" size="icon" className="h-11 w-11 border-amber-300" aria-label={t.move_down} disabled={i === rows.length - 1} onClick={() => moveRow(i, i + 1)}>
                                                    <ChevronDown className="w-5 h-5" />
                                                </Button>
                                            </span>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </section>
            </div>
        </div>
    )
}

/**
 * The grip a row is dragged by. Also takes arrow keys, Home and End: for the
 * move people struggle with - bottom to top - one key press beats any drag.
 * touch-none stops the browser claiming the gesture as a scroll.
 */
export function Handle({ label, index, count, onMove, onPointerDown }: {
    label: string
    index: number
    count: number
    onMove: (to: number) => void
    onPointerDown: (e: React.PointerEvent) => void
}) {
    return (
        <button
            onPointerDown={onPointerDown}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
                const to =
                    e.key === "ArrowUp" ? index - 1
                        : e.key === "ArrowDown" ? index + 1
                            : e.key === "Home" ? 0
                                : e.key === "End" ? count - 1
                                    : null
                if (to === null) return
                e.preventDefault()
                onMove(Math.max(0, Math.min(count - 1, to)))
            }}
            aria-label={label}
            className="h-11 w-10 grid place-items-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 touch-none cursor-grab shrink-0"
        >
            <GripVertical className="w-5 h-5" />
        </button>
    )
}
