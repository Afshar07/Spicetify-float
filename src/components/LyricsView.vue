<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { keyTargetKey } from '../composables/keyTarget'
import { useLyrics } from '../composables/useLyrics'
import { usePlayback } from '../composables/usePlayback'
import { ELayout, ELyricsStatus } from '../types/float'

const props = defineProps<{ layout: ELayout; lyricsOnly?: boolean }>()

const { track, seekTo } = usePlayback()
const { lyrics, lines, status, activeIndex, isCorrected, pin, pinAdjacent, resetTiming } = useLyrics()
const keyTarget = inject(keyTargetKey)

const scroller = ref<HTMLElement | null>(null)
/** False while the user scrolls by hand; the view stops following the song. */
const following = ref(true)
/** The lyric area was focused by clicking a line, so it needs no focus ring. */
const focusedByClick = ref(false)

const isSynced = computed(() => status.value === ELyricsStatus.Synced)
const isEstimated = computed(() => status.value === ELyricsStatus.Estimated)
/** Whether there is a current line to highlight and follow. */
const isTimed = computed(() => isSynced.value || isEstimated.value)

const message = computed(() => {
  switch (status.value) {
    case ELyricsStatus.Idle:
      return 'Play something to see its lyrics.'
    case ELyricsStatus.Loading:
      return 'Finding lyrics…'
    case ELyricsStatus.Unavailable:
      return 'Lyrics aren’t available for this track.'
    default:
      return ''
  }
})

const footnote = computed(() => {
  if (isSynced.value) return 'Synced to playback'
  if (isEstimated.value) return 'Estimated · click a line or press ↓ as it starts'
  return status.value === ELyricsStatus.Unsynced ? 'These lyrics aren’t time-synced' : ''
})

function lineClass(index: number): string {
  if (!isTimed.value) return 'is-near'
  const distance = Math.abs(index - Math.max(activeIndex.value, 0))
  if (index === activeIndex.value) return 'is-current'
  return distance <= 1 ? 'is-near' : ''
}

function prefersReducedMotion(): boolean {
  const view = scroller.value?.ownerDocument.defaultView
  return !!view?.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Keeps the current line vertically centered in the lyric viewport. */
function centerActiveLine(smooth: boolean): void {
  const container = scroller.value
  if (!container) return
  const line = container.querySelector<HTMLElement>('[data-current]')
  const top = line ? line.offsetTop - (container.clientHeight - line.offsetHeight) / 2 : 0
  container.scrollTo({ top, behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' })
}

function pauseFollowing(): void {
  if (isTimed.value) following.value = false
}

function resumeFollowing(): void {
  following.value = true
  centerActiveLine(true)
}

function onScrollKey(event: KeyboardEvent): void {
  // In estimated mode the up and down arrows time lines instead of scrolling.
  if (isEstimated.value && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) return
  if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) pauseFollowing()
}

/** Shows the newly pinned line, even if the user had scrolled away. */
async function followPinnedLine(): Promise<void> {
  following.value = true
  await nextTick()
  centerActiveLine(true)
}

/** Synced: jump to the line. Estimated: the line starts now. */
function selectLine(index: number, startMs: number): void {
  // Left on the clicked line, focus would draw a ring there at the next key
  // press, and Space or Enter would select that old line again.
  focusedByClick.value = true
  scroller.value?.focus({ preventScroll: true })
  if (isEstimated.value) {
    pin(index)
    followPinnedLine()
  } else if (isSynced.value) {
    seekTo(startMs)
    following.value = true
  }
}

/** Down: the next line starts now. Up: the previous one does. */
function onTimingKey(event: Event): void {
  const key = event as KeyboardEvent
  if (!isEstimated.value || key.defaultPrevented) return
  if (key.ctrlKey || key.metaKey || key.altKey || key.shiftKey) return
  if (key.key !== 'ArrowDown' && key.key !== 'ArrowUp') return
  // Also stops the arrows scrolling the lyrics or moving the seek bar.
  key.preventDefault()
  // A held key must not run through the song.
  if (key.repeat) return
  pinAdjacent(key.key === 'ArrowDown' ? 1 : -1)
  followPinnedLine()
}

onMounted(() => keyTarget?.addEventListener('keydown', onTimingKey))
onBeforeUnmount(() => keyTarget?.removeEventListener('keydown', onTimingKey))

watch(activeIndex, () => {
  if (following.value) centerActiveLine(true)
}, { flush: 'post' })

// New lyrics or a different layout: jump straight to the right place.
watch([lyrics, () => props.layout], async () => {
  following.value = true
  await nextTick()
  centerActiveLine(false)
}, { flush: 'post' })

// Mode switches change the viewport without remounting or refetching lyrics.
watch(() => props.lyricsOnly, async () => {
  await nextTick()
  if (following.value) centerActiveLine(false)
}, { flush: 'post' })

onMounted(() => centerActiveLine(false))
</script>

<template>
  <section class="fl-lyrics" aria-label="Lyrics">
    <header class="fl-lyrics__head">
      <div class="fl-lyrics__heading">
        <span v-if="lyrics?.source === 'lrclib'" class="fl-lyrics__source" aria-label="Lyrics from LRCLIB">
          LRCLIB
        </span>
        <span class="fl-caption">Lyrics</span>
      </div>
      <div v-if="isTimed" class="fl-lyrics__tools">
        <button
          v-if="isEstimated && isCorrected"
          type="button"
          class="fl-lyrics__resume"
          @click="resetTiming"
        >
          Reset
        </button>
        <span
          v-if="following"
          class="fl-lyrics__live"
          :class="{ 'fl-lyrics__live--estimated': isEstimated }"
        >
          {{ isEstimated ? 'Estimated' : 'Live' }}
        </span>
        <button v-else type="button" class="fl-lyrics__resume" @click="resumeFollowing">
          Resume live
        </button>
      </div>
    </header>

    <div
      v-if="lyrics"
      ref="scroller"
      class="fl-lyrics__scroll"
      :class="{ 'is-click-focus': focusedByClick }"
      tabindex="0"
      :aria-label="track ? `Lyrics for ${track.title}` : 'Lyrics'"
      @wheel.passive="pauseFollowing"
      @touchmove.passive="pauseFollowing"
      @keydown="onScrollKey"
      @blur="focusedByClick = false"
    >
      <ol class="fl-lyrics__lines">
        <li
          v-for="(line, index) in lines"
          :key="index"
          :data-current="index === activeIndex ? '' : undefined"
        >
          <button
            type="button"
            dir="auto"
            class="fl-line"
            :class="lineClass(index)"
            tabindex="-1"
            :disabled="!isTimed"
            :title="isEstimated ? 'This line starts now' : undefined"
            :aria-current="index === activeIndex ? 'true' : undefined"
            @click="selectLine(index, line.startMs)"
          >
            {{ line.text || '♪' }}
          </button>
        </li>
      </ol>
    </div>
    <p v-else class="fl-lyrics__message" role="status">{{ message }}</p>

    <p class="fl-lyrics__foot" :class="{ 'fl-lyrics__foot--hint': isEstimated }">{{ footnote }}</p>
  </section>
</template>
