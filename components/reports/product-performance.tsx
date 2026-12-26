"use client"

import { useState } from "react"
import { ArrowDown, ArrowUp, Search } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useTranslation } from "@/hooks/use-translation"
import { formatMoney } from "@/lib/currency"

type Named = { name: string; localName: string | null; category: string }
type Sold = Named & { sold: number; revenue: number }
type Unsold = Named & { price: number }
type Measure = "sold" | "revenue"

/**
 * Every product once: most or least sold first, by quantity or by money, and
 * the ones nobody bought. Unnumbered, because a rank reads as a quantity sold.
 */
export function ProductPerformance({ sold, unsold }: { sold: Sold[]; unsold: Unsold[] }) {
    const { t, lang } = useTranslation()
    const [view, setView] = useState<"best" | "least" | "unsold">("best")
    const [by, setBy] = useState<Measure>("sold")
    const [search, setSearch] = useState("")

    const found = (p: Named) => `${p.name} ${p.localName ?? ""}`.toLowerCase().includes(search.trim().toLowerCase())
    const names = (p: Named) => (lang === "lo" && p.localName ? [p.localName, p.name] : [p.name, p.localName])
    const least = view === "least"
    const rows = sold.filter(found).sort((a, b) => (least ? a[by] - b[by] : b[by] - a[by]))
    const missing = unsold.filter(found)
    const most = Math.max(...sold.map((p) => p[by]), 1)
    const takings = sold.reduce((n, p) => n + p.revenue, 0)
    const share = (revenue: number) => (takings ? `${Math.round((revenue / takings) * 1000) / 10}%` : "-")
    const sum = (key: Measure) => rows.reduce((n, p) => n + p[key], 0)

    const order = (key: Measure) => (by !== key ? "none" : least ? "ascending" : "descending")
    const sortButton = (key: Measure, label: string, only = "") => (
        <button
            type="button"
            onClick={() => (by === key ? setView(least ? "best" : "least") : setBy(key))}
            className={`ms-auto flex h-11 items-center gap-1 px-2 font-bold leading-[1.7] ${only} ${by === key ? "text-slate-900" : "text-slate-600 hover:text-slate-900"}`}
        >
            {by === key && (least ? <ArrowUp aria-hidden className="h-4 w-4" /> : <ArrowDown aria-hidden className="h-4 w-4" />)}
            {label}
        </button>
    )
    const strong = (key: Measure) => (by === key ? "font-bold text-slate-900" : "text-slate-700")
    const name = (p: Named) => {
        const [first, second] = names(p)
        return (
            <>
                <p className="font-bold leading-[1.7] text-slate-900">{first}</p>
                <p className="text-xs leading-[1.7] text-slate-600">{[second, p.category].filter(Boolean).join(" · ")}</p>
            </>
        )
    }

    return (
        <Card>
            <CardHeader className="gap-4">
                <CardTitle className="leading-[1.7]">{t.all_menu_performance}</CardTitle>
                <div className="flex flex-wrap items-center gap-3">
                    <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
                        {([["best", t.best_sellers_caps], ["least", t.low_performance], ["unsold", `${t.trash_items} (${unsold.length})`]] as const).map(([key, label]) => (
                            <button
                                key={key}
                                type="button"
                                aria-pressed={view === key}
                                onClick={() => setView(key)}
                                className={`min-h-11 rounded-md px-4 text-sm font-bold leading-[1.7] ${view === key ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                    <div className="relative w-full sm:ms-auto sm:w-64">
                        <Search aria-hidden className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                        <Input aria-label={t.search_menu_items} placeholder={t.search_menu_items} className="h-11 pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
                    </div>
                </div>
            </CardHeader>
            <CardContent>
                {view === "unsold" ? (
                    missing.length ? (
                        <ul className="grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
                            {missing.map((p) => (
                                <li key={p.name} className="flex items-center justify-between gap-4 border-b py-2">
                                    <div className="min-w-0">{name(p)}</div>
                                    <span className="shrink-0 tabular-nums text-slate-700">{p.price ? formatMoney(p.price) : "-"}</span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="py-12 text-center leading-[1.7] text-slate-600">{unsold.length ? t.no_product_matches : t.great_all_items_sold}</p>
                    )
                ) : !rows.length ? (
                    <p className="py-12 text-center leading-[1.7] text-slate-600">{sold.length ? t.no_product_matches : t.no_sales_data}</p>
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>{t.item}</TableHead>
                                {/* On a phone the money goes under the quantity: a third column would be off the edge. */}
                                <TableHead className="h-auto p-0 text-right" aria-sort={order("sold")}>
                                    {sortButton("sold", t.qty)}
                                    {sortButton("revenue", t.revenue, "sm:hidden")}
                                </TableHead>
                                <TableHead className="hidden p-0 text-right sm:table-cell" aria-sort={order("revenue")}>{sortButton("revenue", t.revenue)}</TableHead>
                                <TableHead className="hidden text-right sm:table-cell">% {t.of_takings}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {rows.map((p) => (
                                <TableRow key={p.name}>
                                    <TableCell className="w-full whitespace-normal">
                                        {name(p)}
                                        <div aria-hidden className="mt-1 h-1.5 max-w-xl overflow-hidden rounded-full bg-slate-100">
                                            <div className="h-full rounded-full bg-amber-500" style={{ width: `${(Math.max(p[by], 0) / most) * 100}%` }} />
                                        </div>
                                    </TableCell>
                                    <TableCell className="text-right text-base tabular-nums whitespace-nowrap">
                                        <span className={strong("sold")}>{p.sold}</span>
                                        <span className={`block text-sm sm:hidden ${strong("revenue")}`}>{formatMoney(p.revenue)}</span>
                                    </TableCell>
                                    <TableCell className={`hidden text-right text-base tabular-nums whitespace-nowrap sm:table-cell ${strong("revenue")}`}>{formatMoney(p.revenue)}</TableCell>
                                    <TableCell className="hidden text-right tabular-nums text-slate-700 sm:table-cell">{share(p.revenue)}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                        <TableFooter>
                            <TableRow>
                                <TableCell className="font-bold leading-[1.7]">{t.total_caps}</TableCell>
                                <TableCell className="text-right font-bold tabular-nums whitespace-nowrap">
                                    {sum("sold")}
                                    <span className="block text-sm sm:hidden">{formatMoney(sum("revenue"))}</span>
                                </TableCell>
                                <TableCell className="hidden text-right font-bold tabular-nums whitespace-nowrap sm:table-cell">{formatMoney(sum("revenue"))}</TableCell>
                                <TableCell className="hidden text-right tabular-nums sm:table-cell">{share(sum("revenue"))}</TableCell>
                            </TableRow>
                        </TableFooter>
                    </Table>
                )}
            </CardContent>
        </Card>
    )
}
