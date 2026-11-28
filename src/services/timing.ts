/**
 * Estimated timing for lyrics without timestamps. Time is shared between lines
 * by their length; lines the user pins to a playback position correct it.
 */
import type { ILineAnchor, ILyricLine } from '../types/float'

const STORAGE_KEY = 'float:timing'
/** Oldest corrections are dropped beyond this many tracks. */
const MAX_TRACKS = 200
/** Added to each line's length: short lines and pauses still take time. */
const LINE_WEIGHT = 8
/** Assumed intro and outro, as a share of the track and at most this long. */
const EDGE_RATIO = 0.05
const MAX_EDGE_MS = 15000

interface IStoredTiming {
  signature: string
  anchors: ILineAnchor[]
}

/**
 * Adds a pinned line. Earlier pins that would put lines out of order are
 * dropped, so the newest correction always wins.
 */
export function pinLine(anchors: ILineAnchor[], index: number, ms: number): ILineAnchor[] {
  const kept = anchors.filter(
    (anchor) =>
      (anchor.index < index && anchor.ms < ms) || (anchor.index > index && anchor.ms > ms),
  )
  return [...kept, { index, ms }].sort((a, b) => a.index - b.index)
}

/** The nearest line with text before or after `from`, or null if there is none. */
export function adjacentLine(lines: ILyricLine[], from: number, step: 1 | -1): number | null {
  for (let index = from + step; index >= 0 && index < lines.length; index += step) {
    if (lines[index]?.text.trim()) return index
  }
  return null
}

/** Gives every line a start time, passing exactly through the pinned lines. */
export function estimateLines(
  lines: ILyricLine[],
  durationMs: number,
  anchors: ILineAnchor[],
): ILyricLine[] {
  // weightBefore[i] is the combined weight of all lines ahead of line i.
  const weightBefore: number[] = []
  let total = 0
  for (const line of lines) {
    weightBefore.push(total)
    total += line.text.length + LINE_WEIGHT
  }

  const pins = anchors.filter((a) => a.index >= 0 && a.index < lines.length && a.ms <= durationMs)
  const first = pins[0]
  const last = pins[pins.length - 1]
  const edge = Math.min(durationMs * EDGE_RATIO, MAX_EDGE_MS)
  // Both ends stay clear of the outermost pins so lines never pile up there.
  let startMs = edge
  if (first) startMs = first.index === 0 ? first.ms : Math.min(edge, first.ms / 2)
  const endMs = Math.max(durationMs - edge, last ? (last.ms + durationMs) / 2 : 0)

  const points = [
    { weight: 0, ms: startMs },
    ...pins.map((pin) => ({ weight: weightBefore[pin.index] ?? 0, ms: pin.ms })),
    { weight: total, ms: endMs },
  ]

  let segment = 0
  return lines.map((line, index) => {
    const weight = weightBefore[index] ?? 0
    while (segment < points.length - 2 && (points[segment + 1]?.weight ?? Infinity) <= weight) {
      segment++
    }
    const from = points[segment]!
    const to = points[segment + 1]!
    const share = (weight - from.weight) / (to.weight - from.weight || 1)
    return { text: line.text, startMs: Math.round(from.ms + share * (to.ms - from.ms)) }
  })
}

/** Changes when the text does, so pins are never applied to different lyrics. */
function signatureOf(lines: ILyricLine[]): string {
  let hash = 5381
  for (const char of lines.map((line) => line.text).join('\n')) {
    hash = (hash * 33 + char.codePointAt(0)!) >>> 0
  }
  return `${lines.length}:${hash}`
}

function readAll(): Record<string, IStoredTiming> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    return stored && typeof stored === 'object' ? (stored as Record<string, IStoredTiming>) : {}
  } catch {
    return {}
  }
}

export function loadAnchors(uri: string, lines: ILyricLine[]): ILineAnchor[] {
  const entry = readAll()[uri]
  if (entry?.signature !== signatureOf(lines) || !Array.isArray(entry.anchors)) return []
  return entry.anchors
    .filter((a) => Number.isInteger(a?.index) && Number.isFinite(a?.ms) && a.ms >= 0)
    .reduce<ILineAnchor[]>((pins, a) => pinLine(pins, a.index, a.ms), [])
}

/** Saves a track's pins; an empty list removes them. */
export function saveAnchors(uri: string, lines: ILyricLine[], anchors: ILineAnchor[]): void {
  const all = readAll()
  // Re-inserting moves the track to the end, so the first keys are the oldest.
  delete all[uri]
  if (anchors.length) all[uri] = { signature: signatureOf(lines), anchors }
  const keys = Object.keys(all)
  keys.slice(0, Math.max(0, keys.length - MAX_TRACKS)).forEach((key) => delete all[key])
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all))
  } catch {
    // Storage can be unavailable; the pins still apply until the track changes.
  }
}
