"use client"

import { usePathname } from "next/navigation"
import { Sidebar } from "@/components/sidebar"
import { useSidebar } from "@/components/sidebar-provider"
import { ChunkReloadGuard } from "@/components/chunk-reload-guard"
import { ConfirmProvider } from "@/components/confirm-provider"
import { Toaster } from "@/components/ui/sonner"
import { cn } from "@/lib/utils"

export function ClientLayout({ children, isMonitor }: { children: React.ReactNode; isMonitor?: boolean }) {
    const pathname = usePathname()
    const { isCollapsed } = useSidebar()

    // Same exclusion logic as Sidebar
    const excludedPaths = ['/role-select', '/pin-login', '/receipt', '/customer-view', '/kitchen']
    const isSidebarVisible = !isMonitor && !excludedPaths.some(path => pathname.startsWith(path))

    return (
        <ConfirmProvider>
            <div className={cn("flex min-h-screen", isMonitor && "no-sidebar-context")}>
            <ChunkReloadGuard />
                {isSidebarVisible && <Sidebar />}
                <main className={cn(
                    // min-w-0: a wide table scrolls inside its own box instead of
                    // pushing the whole page sideways past the screen edge.
                    "flex-1 min-w-0 min-h-screen transition-all duration-300",
                    !isMonitor && "bg-slate-50/50",
                    isSidebarVisible ? (isCollapsed ? "pl-[80px]" : "pl-[260px]") : "pl-0",
                    // The till takes the whole width of a phone; its back arrow leads to the floor.
                    pathname.startsWith('/pos') && "till-compact:pl-0"
                )}>
                    {children}
                </main>
            </div>
            <Toaster />
        </ConfirmProvider>
    )
}
