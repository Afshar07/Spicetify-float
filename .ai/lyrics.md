# Lyrics pipeline

## Source map

- `src/services/lyrics.ts`: Spotify/LRCLIB requests and Spotify, LRC, plain parsing.
- `src/composables/useLyrics.ts`: loading states, last-result cache, active line.
- `src/services/timing.ts`: estimated line times and saved corrections.
- `src/components/LyricsView.vue`: following, scrolling, line selection, messages.
- Contracts: `ITrack`, `ILyrics`, `ILyricLine`, `ILineAnchor`, `ELyricsStatus` in `src/types/float.ts`.

## Provider and privacy contracts

- Only `spotify:track:` URIs are eligible; podcasts and local files return no lyrics.
- Query Spotify first through `Spicetify.Platform.RequestBuilder`, then fall back
  to direct Spotify fetch with the session access token when necessary.
- Spotify endpoint: `https://spclient.wg.spotify.com/color-lyrics/v2`.
  This is an internal integration, not a stable public API.
- If Spotify lacks synced lyrics, query `https://lrclib.net/api/get` with title,
  primary artist, album, and rounded duration in seconds. If that yields no
  synced lyrics, query `/api/search` with title and primary artist only. Accept
  results whose normalized title matches, whose artist contains the primary
  artist, and whose duration is within 2 s; try the closest duration first.
- Never send Spotify tokens to LRCLIB, persist them, or log them. Changes to
  third-party data sharing require explicit review and updated user-facing docs.
- Prefer synced Spotify, then synced LRCLIB, then available unsynced Spotify
  or LRCLIB text (exact record before search matches). Provider failures resolve to missing lyrics, not playback failure.

## Parsing and state

- Trim blank edges while retaining internal blank pause lines.
- Spotify lines use millisecond timestamps; `UNSYNCED` lines use estimated timing.
- LRC supports multiple timestamps per line and sorts parsed lines by start time.
  Plain lyrics remain unsynced.
- LRCLIB results carry `source: 'lrclib'`, retained in the last-result cache;
  other results leave it unset. The header shows an LRCLIB badge before Lyrics
  only when the displayed result comes from LRCLIB (synced or unsynced).
  There is deliberately no Spotify badge or `'spotify'` source value.
  Provider selection is unchanged: merely attempting LRCLIB must not show its
  badge if the result ultimately displayed comes from Spotify.
- `useLyrics` caches only the last track result (including null), keyed by URI.
  It ignores a response for display if the current track URI has changed.
  Requests are not currently aborted; do not document this as cancellation.
- States: idle, loading, synced, estimated, unsynced, unavailable. Lyrics without
  timestamps are `estimated` when the track length is known, otherwise
  `unsynced`. Active index is -1 before the first line and for unsynced lyrics.
- Estimates share time between lines by text length, inside an assumed intro and
  outro. Clicking an estimated line pins it to the current position (no seek);
  newer pins replace conflicting ones. `float:timing` in localStorage keeps pins
  per track URI with a text signature, for at most 200 tracks. Reset removes them.
- Clicking a line moves focus to the lyric area (without a focus ring), so later
  keys neither outline the old line nor activate it.
- In estimated mode, Down/Up pin the next/previous non-empty line. Stepping
  continues from the last pinned line for 30 s of playback, otherwise (or after
  seeking back) from the highlighted line. In a song with no pins, Down within
  the first 30 s pins the first line. Held keys do not repeat.
- `FloatApp.vue` provides the shortcut target through `composables/keyTarget.ts`;
  `LyricsView` listens on it.
- Lyrics load when the expanded lyrics component mounts, not in the compact dock.

## View behavior and verification

- Center the active synced line while following. Manual wheel/touch/scroll keys
  suspend following; Resume live restores it. Selecting a synced line seeks.
- Each line uses `dir="auto"` so right-to-left text aligns and punctuates
  correctly.
- The header shows Estimated in place of Live, plus Reset once a line is pinned.
  The correction hint is visible in wide and narrow layouts.
- New lyrics or layout changes reset following. Reduced-motion preference
  disables smooth centering. Estimated and unsynced lines do not seek.
- The Lyrics heading is always present. Live appears only for synced lyrics
  while following, and becomes Resume live after manual scrolling; neither
  indicator identifies a provider.
- For the source badge, check LRCLIB synced/plain results, Spotify results,
  loading/unavailable states, track changes, and cached collapse/re-expand.
- Check synced, unsynced, unavailable, no-track, and loading states; rapid track
  changes; collapse/re-expand cache reuse; manual scrolling/resume; and reduced
  motion. External provider availability needs real runtime verification.
