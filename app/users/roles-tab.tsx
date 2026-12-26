"use client"

import { useEffect, useState } from "react"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Plus, Pencil, Trash2 } from "lucide-react"
import { useTranslation } from "@/hooks/use-translation"
import { notify } from "@/components/ui/sonner"
import { useDiscardGuard } from "@/components/confirm-provider"
import { PAGE_KEYS, type PageKey } from "@/lib/access"
import type { AccessRoleRow } from "./staff-tab"

type Draft = { id: string | null; name: string; pages: PageKey[]; canApprove: boolean; canManageStaff: boolean }
const EMPTY: Draft = { id: null, name: "", pages: [], canApprove: false, canManageStaff: false }

/**
 * The owner's roles: which screens each one opens, and which manager powers it
 * has. Owner only; the API refuses anyone else (app/api/access-roles).
 */
export function RolesTab() {
    const { t } = useTranslation()
    const [roles, setRoles] = useState<AccessRoleRow[]>([])
    const [loaded, setLoaded] = useState(false)
    const [open, setOpen] = useState(false)
    const { requestClose, markDirty } = useDiscardGuard(open, setOpen)
    const [draft, setDraft] = useState<Draft>(EMPTY)
    const [saving, setSaving] = useState(false)

    const load = () =>
        fetch("/api/access-roles")
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => d && setRoles(d.roles))
            .catch(() => {})
            .finally(() => setLoaded(true))
    useEffect(() => { load() }, [])

    const pageLabel: Record<PageKey, string> = {
        dashboard: t.dashboard, orders: t.bill_history, reports: t.reports, menu: t.menu,
        warehouse: t.inventory, promotions: t.promotions, settings: t.settings,
    }

    const edit = (r: AccessRoleRow | null) => {
        setDraft(r ? { id: r.id, name: r.name, pages: r.pages, canApprove: r.canApprove, canManageStaff: r.canManageStaff } : EMPTY)
        setOpen(true)
    }
    const change = (next: Partial<Draft>) => { markDirty(); setDraft((d) => ({ ...d, ...next })) }
    const togglePage = (k: PageKey, on: boolean) =>
        change({ pages: on ? [...draft.pages, k] : draft.pages.filter((p) => p !== k) })

    const errorText = (code?: string) =>
        code === "NAME_TAKEN" ? t.role_name_taken : code === "ROLE_IN_USE" ? t.role_in_use : t.role_save_failed

    const save = async () => {
        setSaving(true)
        try {
            const res = await fetch(draft.id ? `/api/access-roles/${draft.id}` : "/api/access-roles", {
                method: draft.id ? "PUT" : "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: draft.name, pages: draft.pages, canApprove: draft.canApprove, canManageStaff: draft.canManageStaff }),
            })
            if (!res.ok) return notify.error(errorText((await res.json().catch(() => ({}))).error))
            setOpen(false)
            load()
        } finally { setSaving(false) }
    }

    const remove = async (r: AccessRoleRow) => {
        const res = await fetch(`/api/access-roles/${r.id}`, { method: "DELETE" })
        if (!res.ok) return notify.error(errorText((await res.json().catch(() => ({}))).error))
        load()
    }

    const summary = (r: AccessRoleRow) => {
        const parts = r.pages.map((k) => pageLabel[k])
        if (r.canApprove) parts.push(t.role_tick_approve)
        if (r.canManageStaff) parts.push(t.role_tick_manage_staff)
        return `${t.role_opens}: ${parts.length ? parts.join(", ") : t.role_till_only}`
    }

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-500 leading-[1.7]">{t.role_changes_note}</p>
                <Button className="h-11" onClick={() => edit(null)}>
                    <Plus className="w-4 h-4 mr-2" />{t.add_role}
                </Button>
            </div>

            <Card className="overflow-hidden p-0">
                {!loaded && <div className="h-24 animate-pulse bg-slate-50" />}
                {roles.map((r) => (
                    <div key={r.id} className="flex items-center gap-3 px-4 py-3 border-b border-slate-100 last:border-0">
                        <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="font-bold text-slate-900">{r.name}</h3>
                                {(r.canApprove || r.canManageStaff) && (
                                    <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">{t.role_powers}</Badge>
                                )}
                                <span className="text-xs text-slate-500">{r.userCount} {t.role_people_count}</span>
                            </div>
                            <p className="text-sm text-slate-600 leading-[1.7] mt-0.5">{summary(r)}</p>
                            {r.isDefault && <p className="text-xs text-slate-500 leading-[1.7]">{t.role_default_note}</p>}
                        </div>
                        <Button variant="outline" size="sm" className="h-9 shrink-0" onClick={() => edit(r)}>
                            <Pencil className="w-4 h-4 mr-2" />{t.edit}
                        </Button>
                        {!r.isDefault && r.userCount === 0 && (
                            <Button variant="ghost" size="sm" className="h-9 shrink-0 text-slate-500" aria-label={t.delete} onClick={() => remove(r)}>
                                <Trash2 className="w-4 h-4" />
                            </Button>
                        )}
                    </div>
                ))}
            </Card>

            <Dialog open={open} onOpenChange={requestClose}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>{draft.id ? t.edit_role : t.add_role}</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-5">
                        <div className="space-y-2">
                            <Label htmlFor="roleName">{t.role_name}</Label>
                            <Input id="roleName" className="h-11" maxLength={40} value={draft.name}
                                onChange={(e) => change({ name: e.target.value })} />
                        </div>
                        <fieldset className="space-y-1">
                            <legend className="text-sm font-bold text-slate-700 mb-2">{t.role_screens}</legend>
                            {PAGE_KEYS.map((k) => (
                                <label key={k} className="flex min-h-11 items-center justify-between gap-3 cursor-pointer">
                                    <span className="leading-[1.7]">{pageLabel[k]}</span>
                                    <Switch checked={draft.pages.includes(k)} onCheckedChange={(on) => togglePage(k, on)} />
                                </label>
                            ))}
                        </fieldset>
                        <fieldset className="space-y-1">
                            <legend className="text-sm font-bold text-slate-700 mb-2">{t.role_powers}</legend>
                            <label className="flex min-h-11 items-center justify-between gap-3 cursor-pointer">
                                <span className="leading-[1.7]">{t.role_tick_approve}</span>
                                <Switch checked={draft.canApprove} onCheckedChange={(on) => change({ canApprove: on })} />
                            </label>
                            <label className="flex min-h-11 items-center justify-between gap-3 cursor-pointer">
                                <span className="leading-[1.7]">{t.role_tick_manage_staff}</span>
                                <Switch checked={draft.canManageStaff} onCheckedChange={(on) => change({ canManageStaff: on })} />
                            </label>
                        </fieldset>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" className="h-11" onClick={() => requestClose(false)}>{t.cancel}</Button>
                        <Button className="h-11" disabled={saving || !draft.name.trim()} onClick={save}>{t.save}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    )
}
