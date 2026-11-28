import { computed, ref, shallowRef, watch } from 'vue'
import { fetchLyrics } from '../services/lyrics'
import {
  adjacentLine,
  estimateLines,
  loadAnchors,
  pinLine,
  saveAnchors,
} from '../services/timing'
import { ELyricsStatus, type ILineAnchor, type ILyrics } from '../types/float'
import { usePlayback } from './usePlayback'

/** After this long without a pin, stepping starts from the highlighted line again. */
const STEP_MEMORY_MS = 30000
/** In an uncorrected song, Down this early marks the first line. */
const OPENING_MS = 30000

// Remembers the last result so collapsing and expanding does not refetch.
let cache: { uri: string; lyrics: ILyrics | null } | null = null

/** Loads lyrics for the current track and tracks the active line. */
export function useLyrics() {
  const { track, progressMs, durationMs, refreshProgress } = usePlayback()
  const lyrics = shallowRef<ILyrics | null>(null)
  const status = ref<ELyricsStatus>(ELyricsStatus.Idle)

  /** Pinned lines of the displayed track; used only for estimated timing. */
  const anchors = shallowRef<ILineAnchor[]>([])
  let lyricsUri = ''
  /** The line pinned most recently, which keyboard stepping continues from. */
  let lastPin: ILineAnchor | null = null

  function apply(uri: string, result: ILyrics | null): void {
    lyricsUri = uri
    lastPin = null
    anchors.value = result && !result.synced ? loadAnchors(uri, result.lines) : []
    lyrics.value = result
    if (!result) status.value = ELyricsStatus.Unavailable
    else if (result.synced) status.value = ELyricsStatus.Synced
    else status.value = durationMs.value > 0 ? ELyricsStatus.Estimated : ELyricsStatus.Unsynced
  }

  watch(
    track,
    async (current) => {
      if (!current) {
        lyrics.value = null
        status.value = ELyricsStatus.Idle
        return
      }
      if (cache?.uri === current.uri) {
        apply(current.uri, cache.lyrics)
        return
      }
      lyrics.value = null
      status.value = ELyricsStatus.Loading
      const result = await fetchLyrics(current)
      cache = { uri: current.uri, lyrics: result }
      // Ignore the answer if the track changed while we were waiting.
      if (track.value?.uri === current.uri) apply(current.uri, result)
    },
    { immediate: true },
  )

  /** Lines with the start times to follow, whether real or estimated. */
  const lines = computed(() => {
    const current = lyrics.value
    if (!current) return []
    if (status.value !== ELyricsStatus.Estimated) return current.lines
    return estimateLines(current.lines, durationMs.value, anchors.value)
  })

  /** Index of the line being sung, or -1 before the first line / untimed. */
  const activeIndex = computed(() => {
    if (status.value !== ELyricsStatus.Synced && status.value !== ELyricsStatus.Estimated) return -1
    const position = progressMs.value
    for (let index = lines.value.length - 1; index >= 0; index--) {
      if (position >= (lines.value[index]?.startMs ?? Infinity)) return index
    }
    return -1
  })

  function setAnchors(next: ILineAnchor[]): void {
    const current = lyrics.value
    // The track may have changed while its old lyrics were still on screen.
    if (!current || status.value !== ELyricsStatus.Estimated || track.value?.uri !== lyricsUri) return
    anchors.value = next
    saveAnchors(lyricsUri, current.lines, next)
  }

  /** Corrects the estimate: the given line starts at the current position. */
  function pin(index: number): void {
    if (status.value !== ELyricsStatus.Estimated || track.value?.uri !== lyricsUri) return
    const ms = Math.floor(refreshProgress())
    lastPin = { index, ms }
    setAnchors(pinLine(anchors.value, index, ms))
  }

  /**
   * Pins the line after (or before) the last pinned one. The highlight is not
   * used while stepping because the estimate may already have moved ahead.
   */
  function pinAdjacent(step: 1 | -1): void {
    if (status.value !== ELyricsStatus.Estimated) return
    const position = refreshProgress()
    const sinceLast = lastPin ? position - lastPin.ms : -1
    // Seeking back or pausing the stepping for a while makes the memory stale.
    const continuing = sinceLast >= 0 && sinceLast <= STEP_MEMORY_MS
    // The estimate may highlight the first lines before the vocals have begun.
    const opening = step === 1 && !anchors.value.length && position <= OPENING_MS
    let from = continuing ? lastPin!.index : activeIndex.value
    if (opening) from = -1
    const index = adjacentLine(lines.value, from, step)
    if (index !== null) pin(index)
  }

  function resetTiming(): void {
    lastPin = null
    setAnchors([])
  }

  const isCorrected = computed(() => anchors.value.length > 0)

  return { lyrics, lines, status, activeIndex, isCorrected, pin, pinAdjacent, resetTiming }
}
