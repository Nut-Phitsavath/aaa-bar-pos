"use client"

import { gridDropIndex, listDropIndex, type Box } from "@/lib/drop-index"

/** How close to a scroller's edge the pointer gets before it scrolls itself. */
const EDGE_PX = 56
/** Pixels per frame at the very edge, eased by depth into the zone. */
const SCROLL_MAX = 16

/**
 * Drag one row or tile to a new place, without lag.
 *
 * Replaces Motion's Reorder, which re-measured and re-laid-out every row on
 * every frame of the drag - the stutter staff felt on the menu. Here the boxes
 * are measured once at pick-up, only the held element moves (by transform),
 * and a gold marker shows where it will land. Nothing else reflows until the
 * drop, when the caller reorders its state once.
 *
 * `zones` are other drop targets (the floor plan's areas): releasing over one
 * calls `onZone` instead of reordering.
 *
 * Imperative on purpose: React state per pointermove is exactly the re-render
 * this exists to avoid.
 */
export function lightDrag(
    e: React.PointerEvent,
    opts: {
        item: HTMLElement
        list: HTMLElement
        items: HTMLElement[]
        mode: "list" | "grid"
        /** What scrolls while dragging; the list itself if omitted. */
        scroller?: HTMLElement | null
        zones?: HTMLElement[]
        onDrop: (from: number, to: number) => void
        onZone?: (zone: HTMLElement) => void
    },
) {
    if (e.button !== 0) return
    e.preventDefault()
    const { item, list, items, mode, zones = [], onDrop, onZone } = opts
    const scroller = opts.scroller ?? list
    const from = items.indexOf(item)
    if (from < 0) return

    const start = { x: e.clientX, y: e.clientY }
    const scroll0 = scroller.scrollTop
    const frame = list.getBoundingClientRect()
    const screen: Box[] = items.map((el) => {
        const r = el.getBoundingClientRect()
        return { left: r.left, top: r.top, width: r.width, height: r.height }
    })
    // The same boxes in the list's own coordinates, for placing the marker.
    const local = screen.map((b) => ({ ...b, left: b.left - frame.left, top: b.top - frame.top + list.scrollTop }))

    const marker = document.createElement("div")
    marker.setAttribute("aria-hidden", "true")
    marker.className = "absolute z-20 rounded-full bg-amber-600 pointer-events-none shadow-[0_0_0_3px_rgba(211,157,64,0.25)]"
    list.appendChild(marker)

    const lifted = { z: item.style.zIndex, shadow: item.style.boxShadow, transition: item.style.transition }
    item.style.zIndex = "30"
    item.style.transition = "none"
    item.style.boxShadow = "0 14px 30px rgba(20,24,29,0.22), 0 2px 6px rgba(20,24,29,0.12)"
    item.style.cursor = "grabbing"

    let to = from
    let zone: HTMLElement | null = null
    let pointer = { ...start }
    let raf = 0

    const place = () => {
        const scrolled = scroller.scrollTop - scroll0
        item.style.transform = `translate(${pointer.x - start.x}px, ${pointer.y - start.y + scrolled}px) scale(1.02)`

        zone = zones.find((z) => {
            const r = z.getBoundingClientRect()
            return pointer.x >= r.left && pointer.x <= r.right && pointer.y >= r.top && pointer.y <= r.bottom
        }) ?? null
        zones.forEach((z) => z.toggleAttribute("data-drop-over", z === zone))
        marker.hidden = !!zone
        if (zone) return

        // The pointer in pick-up coordinates, so the boxes measured then still apply.
        const y = pointer.y + scrolled
        if (mode === "list") {
            to = listDropIndex(screen, from, y)
            const others = local.filter((_, i) => i !== from)
            const edge = others[to]?.top ?? (others.length ? others[others.length - 1].top + others[others.length - 1].height : 0)
            Object.assign(marker.style, { left: "8px", right: "8px", top: `${edge - 2}px`, height: "4px", width: "auto" })
        } else {
            const hit = gridDropIndex(screen, from, pointer.x, y)
            to = hit.index
            const b = local[hit.near]
            Object.assign(marker.style, {
                top: `${b.top}px`, height: `${b.height}px`, width: "4px", right: "auto",
                left: `${hit.after ? b.left + b.width + 4 : b.left - 8}px`,
            })
        }
    }

    const edgeScroll = () => {
        const r = scroller.getBoundingClientRect()
        let speed = 0
        if (pointer.y < r.top + EDGE_PX) speed = -SCROLL_MAX * (1 - Math.max(0, pointer.y - r.top) / EDGE_PX)
        else if (pointer.y > r.bottom - EDGE_PX) speed = SCROLL_MAX * (1 - Math.max(0, r.bottom - pointer.y) / EDGE_PX)
        if (speed) { scroller.scrollTop += speed; place() }
        raf = requestAnimationFrame(edgeScroll)
    }

    const move = (ev: PointerEvent) => { pointer = { x: ev.clientX, y: ev.clientY }; place() }
    // Cleans up on any ending - release, cancel, or a pointerup off the element -
    // so the lift shadow can never be left behind (the old Motion bug).
    const end = (ev: PointerEvent) => {
        cancelAnimationFrame(raf)
        window.removeEventListener("pointermove", move)
        window.removeEventListener("pointerup", end)
        window.removeEventListener("pointercancel", end)
        marker.remove()
        zones.forEach((z) => z.removeAttribute("data-drop-over"))
        Object.assign(item.style, { zIndex: lifted.z, boxShadow: lifted.shadow, transition: lifted.transition, transform: "", cursor: "" })
        if (ev.type === "pointercancel") return
        if (zone) onZone?.(zone)
        else if (to !== from) onDrop(from, to)
    }

    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", end)
    window.addEventListener("pointercancel", end)
    place()
    raf = requestAnimationFrame(edgeScroll)
}
