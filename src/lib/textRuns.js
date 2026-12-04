export const TEXT_MARKER = '@@gawon-note@@'

export function plainText(runs) {
  return runs.map((run) => run.text).join('')
}

export function serializeRuns(runs) {
  return TEXT_MARKER + JSON.stringify({ runs })
}

export function parseRuns(content) {
  if (typeof content === 'string' && content.startsWith(TEXT_MARKER)) {
    try {
      const parsed = JSON.parse(content.slice(TEXT_MARKER.length))
      if (Array.isArray(parsed.runs)) {
        return parsed.runs
          .filter((run) => run && typeof run.text === 'string')
          .map((run) => ({ by: typeof run.by === 'string' ? run.by : '', text: run.text }))
      }
    } catch {
      return content ? [{ by: '', text: content }] : []
    }
  }
  return content ? [{ by: '', text: content }] : []
}

export function applyEdit(runs, nextText, author) {
  const prev = plainText(runs)
  const chars = []
  for (const run of runs) {
    for (const ch of run.text) chars.push({ ch, by: run.by })
  }

  let start = 0
  while (start < prev.length && start < nextText.length && prev[start] === nextText[start]) {
    start += 1
  }
  let prevEnd = prev.length
  let nextEnd = nextText.length
  while (prevEnd > start && nextEnd > start && prev[prevEnd - 1] === nextText[nextEnd - 1]) {
    prevEnd -= 1
    nextEnd -= 1
  }

  const inserted = [...nextText.slice(start, nextEnd)].map((ch) => ({ ch, by: author }))
  const merged = chars.slice(0, start).concat(inserted, chars.slice(prevEnd))
  const nextRuns = []
  for (const item of merged) {
    const last = nextRuns[nextRuns.length - 1]
    if (last && last.by === item.by) last.text += item.ch
    else nextRuns.push({ by: item.by, text: item.ch })
  }
  return nextRuns
}
