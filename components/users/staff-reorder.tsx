"use client"

import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { GripVertical, Check, ChevronUp, ChevronDown } from "lucide-react"
import { useTranslation } from "@/hooks/use-translation"
import { toast } from "sonner"
import { moveInList } from "@/lib/floor-order"
import { lightDrag } from "@/hooks/light-drag"
import { Handle } from "@/components/menu/reorder-panel"

type Person = { id: string; name: string; role: string }

/**
 * Ordering the PIN screen's list: the menu's reorder list (same handle, drag,
 * arrows and keys), one column, saving on every move.
 */
export function StaffReorder({ people, onDone }: { people: Person[]; onDone: () => void }) {
    const { t } = useTranslation()
    const [rows, setRows] = useState(people)
    const [picked, setPicked] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const saved = useRef(people.map((p) => p.id).join())
    const list = useRef<HTMLDivElement | null>(null)

    const move = async (from: number, to: number) => {
        const next = moveInList(rows, from, to)
        if (next === rows) return
        setRows(next)
        const ids = next.map((p) => p.id)
        if (ids.join() === saved.current) return
        setBusy(true)
        try {
            const res = await fetch("/api/users/order", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ids }),
            })
            if (!res.ok) { toast.error(t.save_failed); return }
            saved.current = ids.join()
            toast.success(t.order_saved, { id: "staff-order" })
        } finally { setBusy(false) }
    }

    const dragFrom = (e: React.PointerEvent) => {
        const item = (e.currentTarget as HTMLElement).closest<HTMLElement>("[data-row]")
        if (!list.current || !item) return
        lightDrag(e, { item, list: list.current, items: [...list.current.querySelectorAll<HTMLElement>("[data-row]")], mode: "list", onDrop: move })
    }

    return (
        <div className="space-y-4">
            <div className="flex items-center gap-3 flex-wrap rounded-xl border border-slate-200 bg-white ps-4 pe-3 py-2.5">
                <GripVertical className="w-5 h-5 text-amber-700 shrink-0" aria-hidden />
                <p className="font-extrabold text-slate-900">{t.reorder_mode}</p>
                <p className="hidden sm:block text-sm text-slate-500 min-w-0 flex-1">{t.menu_reorder_hint}</p>
                <Button className="ms-auto h-11 bg-slate-900 hover:bg-slate-800 font-bold" onClick={onDone} disabled={busy}>
                    <Check className="w-4 h-4 mr-2" />
                    {t.done}
                </Button>
            </div>

            <div ref={list} className="relative rounded-xl border border-slate-200 bg-white">
                {rows.map((p, i) => {
                    const on = picked === p.id
                    return (
                        <div
                            key={p.id}
                            data-row
                            onClick={() => setPicked(on ? null : p.id)}
                            className={`relative flex items-center gap-2 min-h-15 pe-3 ps-1.5 border-b border-slate-100 last:border-0 cursor-pointer ${on
                                ? "bg-amber-50 shadow-[inset_0_0_0_2px_var(--color-amber-400)] z-[1]"
                                : "bg-white hover:bg-slate-50"}`}
                        >
                            <Handle
                                label={`${p.name} · ${i + 1}/${rows.length}`}
                                index={i}
                                count={rows.length}
                                onMove={(to) => move(i, to)}
                                onPointerDown={dragFrom}
                            />
                            <p className="min-w-0 flex-1 font-bold text-base text-slate-900 truncate">{p.name}</p>
                            <span className="text-xs font-semibold text-slate-500 shrink-0">{p.role}</span>
                            {on && (
                                <span className="flex gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                    <Button variant="outline" size="icon" className="h-11 w-11 border-amber-300" aria-label={t.move_up} disabled={i === 0} onClick={() => move(i, i - 1)}>
                                        <ChevronUp className="w-5 h-5" />
                                    </Button>
                                    <Button variant="outline" size="icon" className="h-11 w-11 border-amber-300" aria-label={t.move_down} disabled={i === rows.length - 1} onClick={() => move(i, i + 1)}>
                                        <ChevronDown className="w-5 h-5" />
                                    </Button>
                                </span>
                            )}
                        </div>
                    )
                })}
            </div>
        </div>
    )
}
