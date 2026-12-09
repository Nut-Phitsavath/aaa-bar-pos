"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ArrowLeft, GripVertical, Minus, Plus, Trash2, Users, X } from "lucide-react"
import { useTranslation } from "@/hooks/use-translation"
import { notify } from "@/components/ui/sonner"
import { useConfirm } from "@/components/confirm-provider"
import { canEditFloorPlan } from "@/lib/access"
import { formatMoney } from "@/lib/currency"
// Reordering inside one area without moving the areas themselves.
import { moveInArea } from "@/lib/floor-order"
import { lightDrag } from "@/hooks/light-drag"

type Table = {
    id: string
    name: string
    area: string
    seats: number
    /** A room sold on a floor. Null on an ordinary table. */
    minSpend: number | null
    displayOrder: number
    sessions: { id: string }[]
}

/**
 * The floor plan, as something you can edit.
 *
 * Deliberately not an edit mode on the floor plan itself: that screen is
 * tapped all night by people opening tables, and a rename button living
 * beside "open table" is a mis-tap that renames a table mid-service. This is
 * a separate room you have to walk into.
 *
 * Areas down the left, the chosen area's tables as tiles like the floor staff
 * see, and the table being edited in a side panel (a sheet on a phone). A tile
 * dragged onto another area moves there.
 */
export default function ManageTablesPage() {
    const { t } = useTranslation()
    const router = useRouter()
    const confirm = useConfirm()

    const [tables, setTables] = useState<Table[]>([])
    const [loaded, setLoaded] = useState(false)
    const [allowed, setAllowed] = useState<boolean | null>(null)
    const [saving, setSaving] = useState(false)
    // What the server last confirmed, by table id. A move diffs against this
    // so one that lands back where it started writes nothing.
    const persisted = useRef(new Map<string, number>())
    const tileGrid = useRef<HTMLDivElement | null>(null)
    const pane = useRef<HTMLElement | null>(null)
    const rail = useRef<HTMLElement | null>(null)

    const [selectedArea, setSelectedArea] = useState<string | null>(null)
    const [isOpen, setIsOpen] = useState(false)
    const [editing, setEditing] = useState<Table | null>(null)
    const [form, setForm] = useState({ name: "", area: "INDOOR", newArea: "", addingArea: false, seats: 4, minSpend: "" })

    const load = useCallback(async () => {
        try {
            const res = await fetch("/api/tables")
            if (res.ok) {
                const rows: Table[] = await res.json()
                persisted.current = new Map(rows.map((x) => [x.id, x.displayOrder]))
                setTables(rows)
            }
        } catch (e) { console.error(e) }
        finally { setLoaded(true) }
    }, [])

    useEffect(() => {
        fetch("/api/auth/me")
            .then((r) => r.json())
            .then((d) => setAllowed(!!d?.user?.access && canEditFloorPlan(d.user.access)))
            .catch(() => setAllowed(false))
        load()
    }, [load])

    const areaLabel = useCallback((value: string) => {
        if (value === "INDOOR") return t.area_indoor
        if (value === "OUTDOOR") return t.area_outdoor
        if (value === "VIP") return t.area_vip
        if (value === "COUNTER") return t.area_counter
        return value
    }, [t])

    const areas = useMemo(
        () => Array.from(new Set(tables.map((tbl) => tbl.area))),
        [tables]
    )
    const area = selectedArea && areas.includes(selectedArea) ? selectedArea : areas[0] ?? null
    const inArea = tables.filter((x) => x.area === area)
    const seatsIn = (a: string) => tables.filter((x) => x.area === a).reduce((sum, x) => sum + x.seats, 0)

    const openNew = () => {
        setEditing(null)
        setForm({ name: "", area: area || "INDOOR", newArea: "", addingArea: false, seats: 4, minSpend: "" })
        setIsOpen(true)
    }

    const openEdit = (table: Table) => {
        setEditing(table)
        setForm({ name: table.name, area: table.area, newArea: "", addingArea: false, seats: table.seats, minSpend: table.minSpend ? String(table.minSpend) : "" })
        setIsOpen(true)
    }

    const save = async () => {
        const target = form.addingArea ? form.newArea.trim() : form.area
        if (!form.name.trim() || !target) return
        setSaving(true)
        try {
            const res = await fetch(editing ? `/api/tables/${editing.id}` : "/api/tables", {
                method: editing ? "PUT" : "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: form.name.trim(),
                    area: target,
                    seats: form.seats,
                    minSpend: form.minSpend,
                    // New tables, and tables moved to another area, land at the
                    // end of it rather than on top of whatever is already there.
                    displayOrder: editing && editing.area === target
                        ? editing.displayOrder
                        : tables.filter((x) => x.area === target).length,
                }),
            })
            if (res.ok) {
                setIsOpen(false)
                setSelectedArea(target)
                notify.success(t.table_saved)
                load()
            } else {
                const err = await res.json().catch(() => ({}))
                notify.error(err.error === "TABLE_HAS_OPEN_SESSION" ? t.table_has_open_session : t.save_failed)
            }
        } catch (e) { console.error(e) }
        finally { setSaving(false) }
    }

    const remove = async (table: Table) => {
        if (table.sessions.length > 0) {
            notify.warn(t.table_has_open_session)
            return
        }
        const ok = await confirm({
            title: t.remove_table_confirm,
            description: `${table.name} — ${t.remove_table_desc}`,
            confirmLabel: t.remove,
            destructive: true,
        })
        if (!ok) return
        const res = await fetch(`/api/tables/${table.id}`, { method: "DELETE" })
        if (res.ok) {
            setIsOpen(false)
            notify.success(t.table_saved)
            load()
        } else {
            const err = await res.json().catch(() => ({}))
            notify.refused(err.error === "TABLE_HAS_OPEN_SESSION" ? t.table_has_open_session : t.delete_failed)
        }
    }

    /**
     * Write what actually changed, once.
     *
     * Diffed against what the server last confirmed, so a move that lands back
     * where it started writes nothing. No reload afterwards: the optimistic
     * state already IS the new order. A failure reloads, because then the
     * screen is the thing that is wrong.
     */
    const persistRows = useCallback(async (rows: Table[]) => {
        const changed = rows.filter((x) => persisted.current.get(x.id) !== x.displayOrder)
        if (changed.length === 0) return

        setSaving(true)
        try {
            const results = await Promise.all(changed.map((x) =>
                fetch(`/api/tables/${x.id}`, {
                    method: "PUT", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ displayOrder: x.displayOrder }),
                })))
            if (results.some((r) => !r.ok)) throw new Error("save failed")
            for (const x of changed) persisted.current.set(x.id, x.displayOrder)
        } catch {
            notify.error(t.save_failed)
            load()
        } finally {
            setSaving(false)
        }
    }, [load, t])

    /** A drop, an arrow key or Home/End: a finished move, saved straight away. */
    const moveWithin = (from: number, to: number) => {
        if (!area) return
        // Computed here rather than read back from state: setTables has not
        // rendered yet, so persisting from the closure would write the old order.
        const full = moveInArea(tables, area, from, to)
        if (full === tables) return
        setTables(full)
        persistRows(full)
    }

    /** A tile dropped on another area: it joins the end of that area. */
    const moveToArea = async (table: Table, dest: string) => {
        const res = await fetch(`/api/tables/${table.id}`, {
            method: "PUT", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ area: dest, displayOrder: tables.filter((x) => x.area === dest).length }),
        })
        if (res.ok) {
            notify.success(t.moved_to_area.replace("{table}", table.name).replace("{area}", areaLabel(dest)))
        } else {
            const err = await res.json().catch(() => ({}))
            notify.error(err.error === "TABLE_HAS_OPEN_SESSION" ? t.table_has_open_session : t.save_failed)
        }
        load()
    }

    const startDrag = (e: React.PointerEvent, table: Table) => {
        const grid = tileGrid.current
        const item = (e.currentTarget as HTMLElement).closest<HTMLElement>("[data-tile]")
        if (!grid || !item) return
        lightDrag(e, {
            item,
            list: grid,
            items: [...grid.querySelectorAll<HTMLElement>("[data-tile]")],
            mode: "grid",
            scroller: pane.current,
            zones: [...(rail.current?.querySelectorAll<HTMLElement>("[data-area]") ?? [])].filter((z) => z.dataset.area !== area),
            onDrop: moveWithin,
            onZone: (zone) => moveToArea(table, zone.dataset.area!),
        })
    }

    if (allowed === false) {
        return (
            <div className="min-h-screen grid place-items-center bg-slate-50 p-6">
                <div className="text-center">
                    <p className="text-slate-600 font-semibold">{t.only_admin_edits}</p>
                    <Button variant="outline" className="h-11 mt-4" onClick={() => router.push("/tables")}>
                        <ArrowLeft className="w-4 h-4 mr-2" />{t.back}
                    </Button>
                </div>
            </div>
        )
    }

    const editingOccupied = !!editing && editing.sessions.length > 0
    const areaChoices = Array.from(new Set([...areas, "INDOOR"]))

    return (
        <div className="h-screen flex flex-col bg-slate-50">
            <header className="bg-white border-b border-slate-200 shrink-0">
                <div className="px-4 md:px-6 py-3 flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3 min-w-0">
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-11 w-11 shrink-0"
                            aria-label={t.back}
                            onClick={() => router.push("/tables")}
                        >
                            <ArrowLeft className="w-5 h-5" />
                        </Button>
                        <div className="min-w-0">
                            <h1 className="text-xl md:text-2xl font-bold text-slate-900 leading-tight">{t.floor_plan}</h1>
                            <p className="hidden sm:block text-sm text-slate-600 mt-0.5">{t.floor_plan_desc}</p>
                        </div>
                    </div>
                    <Button className="h-11 bg-amber-600 hover:bg-amber-700 text-amber-950 font-bold" onClick={openNew}>
                        <Plus className="w-4 h-4 mr-2" />
                        {t.add_table}
                    </Button>
                </div>
            </header>

            {!loaded ? (
                <div className="flex-1 grid place-items-center text-slate-400">{t.loading}</div>
            ) : tables.length === 0 && !isOpen ? (
                // A new till has no tables. The edit panel lives in the layout
                // below, so opening it must show that layout, or Add table
                // does nothing on the very first table.
                <div className="flex-1 grid place-items-center text-slate-500">{t.no_tables_yet}</div>
            ) : (
                <div className="relative flex-1 min-h-0 flex flex-col md:flex-row">
                    {/* Areas: a rail on wide screens, a swipe row on a phone. */}
                    <nav
                        ref={rail}
                        aria-label={t.areas_title}
                        className="shrink-0 bg-white border-b md:border-b-0 md:border-e border-slate-200 md:w-52 xl:w-64 flex md:flex-col gap-1 p-2 md:p-3 overflow-x-auto md:overflow-y-auto [scrollbar-width:none] md:[scrollbar-width:thin]"
                    >
                        <p className="hidden md:block px-2.5 pb-1 text-xs font-bold text-slate-500">{t.areas_title}</p>
                        {areas.map((a) => (
                            <button
                                key={a}
                                data-area={a}
                                onClick={() => { setSelectedArea(a); setIsOpen(false) }}
                                aria-current={a === area}
                                className={`shrink-0 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 px-3 py-2 rounded-lg text-start border-2 border-transparent transition-colors data-[drop-over]:border-dashed data-[drop-over]:border-amber-600 data-[drop-over]:bg-amber-50 ${a === area
                                    ? "bg-amber-100"
                                    : "hover:bg-slate-50"}`}
                            >
                                <span className="font-bold truncate">{areaLabel(a)}</span>
                                <span className="font-extrabold text-slate-600 tabular-nums">{tables.filter((x) => x.area === a).length}</span>
                                <span className="hidden md:block col-span-2 text-xs text-slate-500">{t.seats_n.replace("{n}", String(seatsIn(a)))}</span>
                            </button>
                        ))}
                    </nav>

                    <section ref={pane} className="flex-1 min-w-0 min-h-0 overflow-y-auto px-4 md:px-7 py-4 md:py-6 flex flex-col gap-3.5">
                        {area && (
                            <>
                                <div className="flex flex-wrap items-baseline gap-x-3.5">
                                    <h2 className="text-2xl font-bold leading-snug">{areaLabel(area)}</h2>
                                    <span className="text-slate-500 font-semibold tabular-nums">
                                        {t.tables_n.replace("{n}", String(inArea.length))} · {t.seats_n.replace("{n}", String(seatsIn(area)))}
                                    </span>
                                </div>
                                <p className="hidden md:flex items-center gap-1.5 -mt-1.5 text-sm text-slate-500">
                                    <GripVertical className="w-4 h-4 text-slate-400 shrink-0" aria-hidden />
                                    {t.reorder_hint}
                                </p>
                                <div ref={tileGrid} className="relative grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
                                    {inArea.map((table, i) => {
                                        const on = isOpen && editing?.id === table.id
                                        return (
                                            <div
                                                key={table.id}
                                                data-tile
                                                role="button"
                                                tabIndex={0}
                                                onClick={() => openEdit(table)}
                                                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openEdit(table) } }}
                                                aria-label={`${t.edit_table} ${table.name}`}
                                                className={`relative grid grid-cols-[auto_minmax(0,1fr)] grid-rows-[auto_1fr_auto] gap-x-1.5 gap-y-1 min-h-29 rounded-2xl border-[1.5px] bg-white p-3 text-start cursor-pointer transition-[border-color,box-shadow] ${on
                                                    ? "border-amber-600 shadow-[0_0_0_3px_var(--color-amber-200)]"
                                                    : "border-slate-200 hover:border-slate-300"}`}
                                            >
                                                <button
                                                    onPointerDown={(e) => startDrag(e, table)}
                                                    onClick={(e) => e.stopPropagation()}
                                                    onKeyDown={(e) => {
                                                        const to =
                                                            e.key === "ArrowUp" || e.key === "ArrowLeft" ? i - 1
                                                                : e.key === "ArrowDown" || e.key === "ArrowRight" ? i + 1
                                                                    : e.key === "Home" ? 0
                                                                        : e.key === "End" ? inArea.length - 1
                                                                            : null
                                                        if (to === null) return
                                                        e.preventDefault()
                                                        e.stopPropagation()
                                                        moveWithin(i, Math.max(0, Math.min(inArea.length - 1, to)))
                                                    }}
                                                    aria-label={`${table.name} · ${i + 1}/${inArea.length}`}
                                                    className="row-span-2 -ms-1 -mt-1 h-10 w-7 grid place-items-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 touch-none cursor-grab"
                                                >
                                                    <GripVertical className="w-4.5 h-4.5" />
                                                </button>
                                                <span className="text-[22px] font-black leading-tight truncate">{table.name}</span>
                                                <span className="flex items-center gap-1.5 text-sm text-slate-500">
                                                    <Users className="w-3.5 h-3.5" aria-hidden />
                                                    {t.seats_n.replace("{n}", String(table.seats))}
                                                </span>
                                                <span className="col-span-2 self-end flex flex-wrap gap-1.5">
                                                    {table.sessions.length > 0 && (
                                                        <span className="rounded-md bg-amber-100 px-2 text-xs font-bold text-slate-800 leading-[1.7]">{t.occupied}</span>
                                                    )}
                                                    {table.minSpend ? (
                                                        <span className="rounded-md bg-slate-100 px-2 text-xs font-bold text-slate-700 leading-[1.7] tabular-nums">
                                                            {t.min_spend_chip.replace("{amount}", formatMoney(table.minSpend))}
                                                        </span>
                                                    ) : null}
                                                </span>
                                            </div>
                                        )
                                    })}
                                    <button
                                        onClick={openNew}
                                        className="min-h-29 rounded-2xl border-[1.5px] border-dashed border-slate-300 text-slate-600 font-bold flex items-center justify-center gap-2 hover:border-amber-600 hover:bg-amber-50"
                                    >
                                        <Plus className="w-4 h-4" />{t.add_table}
                                    </button>
                                </div>
                            </>
                        )}
                    </section>

                    {/* Edit beside the tiles on a wide screen, over them on a
                        tablet, a sheet from the bottom on a phone. */}
                    {isOpen && (
                        <aside
                            aria-label={editing ? t.edit_table : t.add_table}
                            className="absolute md:static z-30 inset-x-0 bottom-0 max-h-[85%] md:max-h-none rounded-t-2xl md:rounded-none shadow-[0_-12px_30px_rgba(20,24,29,0.2)] md:shadow-none max-lg:md:absolute max-lg:md:inset-y-0 max-lg:md:right-0 max-lg:md:left-auto max-lg:md:shadow-[-12px_0_30px_rgba(20,24,29,0.14)] md:w-90 bg-white md:border-s border-slate-200 flex flex-col animate-in slide-in-from-bottom-6 md:slide-in-from-bottom-0 md:slide-in-from-right-6 duration-300"
                        >
                            <div className="flex items-center gap-2.5 ps-5 pe-3 pt-4 pb-2">
                                <h2 className="text-lg font-bold truncate">{editing ? `${t.edit_table} · ${editing.name}` : t.add_table}</h2>
                                <Button variant="ghost" size="icon" className="ms-auto h-10 w-10" aria-label={t.cancel} onClick={() => setIsOpen(false)}>
                                    <X className="w-5 h-5" />
                                </Button>
                            </div>
                            <div className="flex-1 overflow-y-auto px-5 pb-5 grid gap-4.5 content-start">
                                <div className="grid gap-1.5">
                                    <Label htmlFor="tableName">{t.table_name}</Label>
                                    <Input
                                        id="tableName"
                                        className="h-12 text-base"
                                        placeholder={t.table_name_placeholder}
                                        value={form.name}
                                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                                    />
                                </div>
                                <div className="grid gap-1.5">
                                    <Label>{t.area_label}</Label>
                                    <div className="flex flex-wrap gap-1.5">
                                        {areaChoices.map((a) => (
                                            <button
                                                key={a}
                                                onClick={() => setForm({ ...form, area: a, addingArea: false })}
                                                aria-pressed={!form.addingArea && form.area === a}
                                                className="h-10 px-3 rounded-lg border-[1.5px] border-slate-200 text-sm font-semibold text-slate-700 aria-pressed:border-amber-600 aria-pressed:bg-amber-50 aria-pressed:text-slate-900"
                                            >
                                                {areaLabel(a)}
                                            </button>
                                        ))}
                                        <button
                                            onClick={() => setForm({ ...form, addingArea: true })}
                                            aria-pressed={form.addingArea}
                                            className="h-10 px-3 rounded-lg border-[1.5px] border-dashed border-slate-300 text-sm font-semibold text-slate-600 aria-pressed:border-amber-600 aria-pressed:bg-amber-50"
                                        >
                                            {t.new_area}
                                        </button>
                                    </div>
                                    {form.addingArea && (
                                        <Input
                                            className="h-11"
                                            autoFocus
                                            placeholder={t.new_area_name}
                                            value={form.newArea}
                                            onChange={(e) => setForm({ ...form, newArea: e.target.value })}
                                            maxLength={24}
                                        />
                                    )}
                                </div>
                                <div className="grid gap-1.5">
                                    <Label>{t.seats_count}</Label>
                                    {/* Steppers, not a number field: the till has no keyboard. */}
                                    <div className="flex items-center w-max rounded-lg border-2 border-slate-200">
                                        <Button variant="ghost" className="h-12 w-13" aria-label={`${t.seats_count} −`} disabled={form.seats <= 0} onClick={() => setForm({ ...form, seats: form.seats - 1 })}>
                                            <Minus className="w-5 h-5" />
                                        </Button>
                                        <span className="min-w-13 text-center text-xl font-bold tabular-nums">{form.seats}</span>
                                        <Button variant="ghost" className="h-12 w-13" aria-label={`${t.seats_count} +`} disabled={form.seats >= 99} onClick={() => setForm({ ...form, seats: form.seats + 1 })}>
                                            <Plus className="w-5 h-5" />
                                        </Button>
                                    </div>
                                </div>
                                {/* Blank on every table but the rooms that are sold on
                                    a floor, so the hint says what blank means rather
                                    than leaving a manager guessing whether 0 is it. */}
                                <div className="grid gap-1.5">
                                    <Label htmlFor="tableMinSpend">{t.min_spend}</Label>
                                    <Input
                                        id="tableMinSpend"
                                        className="h-12 text-base tabular-nums"
                                        inputMode="numeric"
                                        placeholder="—"
                                        value={form.minSpend}
                                        onChange={(e) => setForm({ ...form, minSpend: e.target.value.replace(/\D/g, "") })}
                                        maxLength={9}
                                    />
                                    <p className="text-xs text-slate-500">{t.min_spend_hint}</p>
                                </div>
                            </div>
                            <div className="border-t border-slate-200 px-5 pt-3.5 pb-4.5 grid gap-2.5">
                                <div className="flex gap-2.5">
                                    <Button variant="outline" className="flex-1 h-11" onClick={() => setIsOpen(false)}>{t.cancel}</Button>
                                    <Button
                                        className="flex-1 h-11 bg-amber-600 hover:bg-amber-700 text-amber-950 font-bold"
                                        onClick={save}
                                        disabled={saving || !form.name.trim() || (form.addingArea && !form.newArea.trim())}
                                    >
                                        {saving ? t.processing : t.save}
                                    </Button>
                                </div>
                                {editing && (
                                    <>
                                        <Button
                                            variant="outline"
                                            className="h-11 border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                            disabled={editingOccupied}
                                            onClick={() => remove(editing)}
                                        >
                                            <Trash2 className="w-4 h-4" />{t.remove_table}
                                        </Button>
                                        {editingOccupied && (
                                            <p className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs text-slate-600">{t.table_has_open_session}</p>
                                        )}
                                    </>
                                )}
                            </div>
                        </aside>
                    )}
                </div>
            )}
        </div>
    )
}
