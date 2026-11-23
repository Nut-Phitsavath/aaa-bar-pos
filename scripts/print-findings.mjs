// Prints the bug and your-call findings from the last situations run.
import { readFileSync } from 'node:fs'

const report = JSON.parse(readFileSync('e2e/situations/findings.json', 'utf8'))
const counts = { bug: 0, 'your-call': 0, fine: 0 }

function walk(suite) {
    for (const spec of suite.specs ?? []) {
        for (const t of spec.tests) {
            const notes = t.annotations ?? t.results?.at(-1)?.annotations ?? []
            const shown = notes.filter(a => a.type in counts)
            shown.forEach(a => counts[a.type]++)
            const status = t.results?.at(-1)?.status
            const loud = shown.filter(a => a.type !== 'fine')
            if (loud.length || status !== 'passed') {
                console.log(`\n${spec.title}${status === 'passed' ? '' : `  [${status}]`}`)
                for (const a of loud) console.log(`  ${a.type.padEnd(9)} ${a.description}`)
            }
        }
    }
    for (const s of suite.suites ?? []) walk(s)
}

report.suites.forEach(walk)
console.log(`\nbug: ${counts.bug}  your-call: ${counts['your-call']}  fine: ${counts.fine}`)
