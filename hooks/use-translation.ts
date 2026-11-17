"use client"

import { translations } from "@/lib/translations"
import { useLanguage } from "@/components/language-provider"

export function useTranslation() {
    const { lang } = useLanguage()

    const dict = translations[lang] as Record<string, string>

    const t = new Proxy(dict, {
        get(target, prop) {
            // Handle Symbol properties safely
            if (typeof prop === "symbol") {
                return Reflect.get(target, prop)
            }

            return target[prop as keyof typeof target] ?? `ERROR: ${prop}`
        },
    })

    return { t, lang }
}
