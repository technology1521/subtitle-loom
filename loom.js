/* The browser and the Node tests run the same dependency-free subtitle engine. */
(function (root, factory) {
  'use strict'
  if (typeof module === 'object' && module.exports) module.exports = factory()
  else root.Loom = Object.freeze(factory())
})(globalThis, function () {
  'use strict'

  const MAX_CUES = 50000
  const MAX_BYTES = 16 * 1024 * 1024
  const MAX_PROJECT_BYTES = 128 * 1024 * 1024
  const MAX_TIME = 3599999999 // 999:59:59.999
  const identity = Object.freeze({ rate: 1, shift: 0 })

  class SubtitleError extends Error {
    constructor(code, line = 0) {
      super(line ? code + ' @ ' + line : code)
      this.code = code
      this.line = line
    }
  }

  function readTime(value) {
    const match = /^(?:(\d{1,3}):)?([0-5]?\d):([0-5]\d)[,.](\d{1,3})$/.exec(value.trim())
    if (!match) return NaN
    return ((Number(match[1] || 0) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000
      + Number(match[4].padEnd(3, '0'))
  }

  const pad = n => String(n).padStart(2, '0')
  function time(ms, separator = '.', compact = false) {
    const value = Math.round(Math.abs(ms))
    const h = Math.floor(value / 3600000)
    const m = Math.floor(value / 60000) % 60
    const s = Math.floor(value / 1000) % 60
    const stamp = (compact && !h ? '' : pad(h) + ':') + pad(m) + ':' + pad(s)
    return (ms < 0 ? '−' : '') + stamp + (separator ? separator + String(value % 1000).padStart(3, '0') : '')
  }

  function decode(buffer) {
    const bytes = new Uint8Array(buffer)
    if (bytes.byteLength > MAX_BYTES) throw new SubtitleError('size')
    const codec = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
    try {
      return new TextDecoder(codec, { fatal: true }).decode(bytes)
    } catch {
      throw new SubtitleError('encoding')
    }
  }

  // Decode caption formatting as text. No subtitle content is ever parsed as DOM.
  const entities = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: '\u00a0', lrm: '\u200e', rlm: '\u200f' }
  function plainText(value) {
    // An inline timestamp has minutes, seconds and milliseconds. Keep numbers such as <3>.
    return value.replace(/<\/?(?:[biucv]|font|ruby|rt|lang)\b[^>\n]*>|<(?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3}>/gi, '')
      .replace(/&([a-z]+|#\d+|#x[\da-f]+);/gi, (raw, name) => {
        if (Object.hasOwn(entities, name)) return entities[name]
        if (name[0] !== '#') return raw
        const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
        return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
          ? String.fromCodePoint(code) : raw
      })
  }

  function clean(text) {
    return text.replace(/\r\n?/g, '\n').split('\n').map(s => s.trim()).filter(Boolean).join('\n')
  }

  function parse(source) {
    if (source.includes('\0')) throw new SubtitleError('encoding')
    const lines = source.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n')
    const web = /^WEBVTT(?:[ \t]|$)/.test(lines[0].trim())
    const timing = /^\s*(\S+)\s*-->\s*(\S+)(?:\s+.*)?$/
    const cues = []
    let index = web ? 1 : 0
    if (web) {
      while (index < lines.length && lines[index].trim() && !lines[index].includes('-->')) index++
    }

    while (index < lines.length) {
      if (!lines[index].trim()) { index++; continue }
      if (web && /^(?:NOTE|STYLE|REGION)(?:[ \t]|$)/.test(lines[index].trim())) {
        while (index < lines.length && lines[index].trim()) index++
        continue
      }
      // One optional cue identifier, including nonnumeric WebVTT names.
      if (!lines[index].includes('-->') && lines[index + 1]?.includes('-->')) index++
      const mark = lines[index].match(timing)
      const line = index + 1
      if (!mark) throw new SubtitleError('timing', line)
      const start = readTime(mark[1])
      const end = readTime(mark[2])
      if (!Number.isFinite(start) || !Number.isFinite(end)) throw new SubtitleError('timing', line)
      if (end <= start) throw new SubtitleError('duration', line)
      index++
      const body = []
      while (index < lines.length && lines[index].trim()) {
        // Some SRT writers omit the blank line between consecutive cues.
        if (/^\s*\d+:\S+\s*-->/.test(lines[index]) ||
            (/^\s*\d+\s*$/.test(lines[index]) && /^\s*\d+:\S+\s*-->/.test(lines[index + 1]))) break
        body.push(lines[index++])
      }
      const text = clean(plainText(body.join('\n')))
      if (!text) throw new SubtitleError('emptyCue', line)
      if (cues.length >= MAX_CUES) throw new SubtitleError('count')
      cues.push({ start, end, text })
    }
    if (!cues.length) throw new SubtitleError('emptyFile')
    return cues.sort((a, b) => a.start - b.start || a.end - b.end)
  }

  // Both anchor pairs are [original B timestamp, desired A timestamp].
  function fromAnchors([b1, a1], [b2, a2]) {
    if (![a1, a2, b1, b2].every(t => Number.isInteger(t) && t >= 0 && t <= MAX_TIME)
        || a2 <= a1 || b2 <= b1) throw new SubtitleError('anchors')
    const rate = (a2 - a1) / (b2 - b1)
    return { rate, shift: a1 - b1 * rate }
  }

  // A section starts on an original B cue. It pins that start to A, then
  // retains the global playback rate until the next section. An optional
  // omission is a half-open range of original B starts, [omit, b).
  function validateSections(cues, sections) {
    if (!Array.isArray(sections) || sections.length > cues.length) throw new SubtitleError('sectionInvalid')
    if (!sections.length) return
    const starts = new Set(cues.map(cue => cue.start))
    const validTime = value => Number.isInteger(value) && value >= 0 && value <= MAX_TIME
    let lastB = -1, lastA = -1
    for (const section of sections) {
      if (!section || typeof section !== 'object' || Array.isArray(section) || Object.keys(section).length !== 3) {
        throw new SubtitleError('sectionInvalid')
      }
      const { b, a, omit } = section
      if (!validTime(b) || !validTime(a) || !starts.has(b) || b <= lastB || a <= lastA) {
        throw new SubtitleError('sectionInvalid')
      }
      if (omit !== null && (!validTime(omit) || !starts.has(omit) || omit <= lastB || omit >= b)) {
        throw new SubtitleError('sectionOmit')
      }
      lastB = b
      lastA = a
    }
  }

  function retime(cues, map = identity, offset = 0, sections = []) {
    validateSections(cues, sections)
    const result = []
    let index = 0, next = sections[0], origin = 0, target = map.shift
    const transform = ms => Math.round((ms - origin) * map.rate + target + offset)
    for (const [sourceIndex, cue] of cues.entries()) {
      if (next && cue.start >= next.b) {
        origin = next.b
        target = next.a
        next = sections[++index]
      }
      if (next && next.omit !== null && cue.start >= next.omit) continue
      const start = transform(cue.start)
      const end = transform(cue.end)
      if (end <= start || !Number.isSafeInteger(end) || Math.max(Math.abs(start), Math.abs(end)) > MAX_TIME) {
        throw new SubtitleError('range')
      }
      if (sections.length && start < result.at(-1)?.start) throw new SubtitleError('sectionOrder')
      const updated = { ...cue, start, end }
      if (sections.length) updated.sourceIndex = sourceIndex
      result.push(updated)
    }
    return result
  }

  // Sweep both timelines. Index only substantial intersections, without building
  // an N x M grid. Equal endpoints merely touch and don't make a match.
  function candidates(a, b) {
    const edges = Array.from({ length: a.length }, () => [])
    const events = []
    const active = [new Set(), new Set()]
    for (const [side, cues] of [a, b].entries()) {
      cues.forEach(({ start, end }, index) => {
        events.push({ at: start, side, index, open: 1 }, { at: end, side, index, open: 0 })
      })
    }
    events.sort((x, y) => x.at - y.at || x.open - y.open)
    let comparisons = 0
    for (const { side, index, open } of events) {
      if (!open) { active[side].delete(index); continue }
      for (const other of active[1 - side]) {
        if (++comparisons > 300000) throw new SubtitleError('dense')
        const i = side ? other : index
        const j = side ? index : other
        const x = a[i], y = b[j]
        const overlap = Math.min(x.end, y.end) - Math.max(x.start, y.start)
        const da = x.end - x.start, db = y.end - y.start
        if (overlap * 2 < Math.min(da, db)) continue
        edges[i].push({ j, overlap, splitB: overlap >= db * .6, splitA: overlap >= da * .6 })
      }
      active[side].add(index)
    }
    return edges
  }

  // Sparse dynamic program. A Fenwick tree stores the best non-crossing chain
  // ending before a given B index. Defer updates until this A row is complete.
  // Two extra states extend 1:N or N:1 runs, never a transitive chain of weak
  // overlaps linking a whole scene. Prefer full pairs on close calls.
  function bestGroups(a, b) {
    if (!a.length || !b.length) return []
    const edges = candidates(a, b)
    const tree = Array(b.length + 1)
    const better = (x, y) => !x || (y && y.score > x.score) ? y : x
    function prefix(n) {
      let best
      for (; n > 0; n -= n & -n) best = better(best, tree[n])
      return best
    }
    function update(n, state) {
      for (; n < tree.length; n += n & -n) tree[n] = better(tree[n], state)
    }
    function extend(group, i, j, gain) {
      return group && { ...group, i, j, score: group.score + gain }
    }

    let prior = new Map()
    for (let i = 0; i < a.length; i++) {
      const row = new Map()
      for (const { j, overlap, splitB, splitA } of edges[i].sort((x, y) => x.j - y.j)) {
        const prev = prefix(j)
        const pair = { i0: i, i, j0: j, j, prev, score: (prev?.score || 0) + overlap * 5 }
        const across = splitB && better(pair, extend(row.get(j - 1)?.across, i, j, overlap * 4))
        const down = splitA && better(pair, extend(prior.get(j)?.down, i, j, overlap * 4))
        row.set(j, { across, down, best: better(better(pair, across), down) })
      }
      for (const [j, { best }] of row) update(j + 1, best)
      prior = row
    }
    const groups = []
    for (let end = prefix(b.length); end; end = end.prev) groups.push(end)
    return groups.reverse()
  }

  function align(a, b) {
    const rows = []
    function append(i, countA, j, countB) {
      const left = a.slice(i, i + countA)
      const right = b.slice(j, j + countB)
      const timing = countA ? left : right
      // With omissions, consecutive displayed B cues can span gaps in the
      // source. Use their actual indices so saved edits cannot jump the cut.
      const bKey = right[0]?.sourceIndex === undefined ? j : right.map(cue => cue.sourceIndex).join('_')
      const id = (countA ? 'a' + i + '.' + countA : '') + (countB ? 'b' + bKey + '.' + countB : '')
      rows.push({
        id, countA, countB, start: timing[0].start,
        end: timing.reduce((max, cue) => Math.max(max, cue.end), -Infinity),
        a: left.map(c => c.text).join('\n'), b: right.map(c => c.text).join('\n')
      })
    }
    let i = 0, j = 0
    for (const group of bestGroups(a, b)) {
      while (i < group.i0) append(i++, 1, j, 0)
      while (j < group.j0) append(i, 0, j++, 1)
      append(i, group.i - i + 1, j, group.j - j + 1)
      i = group.i + 1
      j = group.j + 1
    }
    while (i < a.length) append(i++, 1, j, 0)
    while (j < b.length) append(i, 0, j++, 1)
    return rows.sort((x, y) => x.start - y.start || x.end - y.end)
  }

  function output(rows, { format = 'srt', order = 'ab', keep = true } = {}) {
    const vtt = format === 'vtt'
    const sep = vtt ? '.' : ','
    const blocks = []
    let clipped = 0, before = 0, overlap = 0, skipped = 0, ambiguous = 0, end = 0
    for (const row of rows) {
      let body = Array.from(order, key => row[key]).filter(Boolean).join('\n')
      if (!body || (!keep && order.length === 2 && (!row.a || !row.b))) { skipped++; continue }
      if (row.end <= 0) { before++; continue }
      const start = Math.max(row.start, 0)
      if (start !== row.start) clipped++
      if (start < end) overlap++
      end = Math.max(end, row.end)
      if (vtt) body = body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      // Keep SRT output literal. Count cues that would be interpreted differently on import.
      else if (/[<&]/.test(body) && plainText(body) !== body) ambiguous++
      const number = vtt ? '' : (blocks.length + 1) + '\n'
      blocks.push(number + time(start, sep) + ' --> ' + time(row.end, sep) + '\n' + body)
    }
    const text = (vtt ? 'WEBVTT\n\n' : '') + blocks.join('\n\n') + '\n'
    return { text: vtt ? text : text.replace(/\n/g, '\r\n'), count: blocks.length, clipped, before, overlap, skipped, ambiguous }
  }

  // A project keeps the original files untouched. Only edited rows need a
  // second copy of their text. Stable IDs refer to source ranges, not visible
  // row numbers, which can change when the sheet is sorted or filtered.
  function saveProject(state, rows, playhead) {
    const track = file => file.cues.length ? { name: file.name, source: file.source } : null
    const data = {
      kind: 'subtitle-loom', version: 1, sample: state.sample,
      tracks: { a: track(state.a), b: track(state.b) },
      offset: state.offset, anchors: state.anchors, playhead,
      edits: rows.filter(row => row.edited).map(({ id, a, b }) => ({ id, a, b })),
      preferences: state.preferences
    }
    if (state.sections?.length) {
      data.version = 2
      data.sections = state.sections
    }
    const text = JSON.stringify(data) + '\n'
    if (new TextEncoder().encode(text).length > MAX_PROJECT_BYTES) throw new SubtitleError('projectSize')
    return text
  }

  function prepare(state) {
    const corrected = retime(state.b.cues, state.map, state.offset, state.sections)
    return { state, corrected, rows: align(state.a.cues, corrected) }
  }

  // Finish parsing, matching and attaching edits before the caller changes
  // the workspace. Refuse to guess when an edit no longer has a matching row.
  function loadProject(text) {
    const check = valid => { if (!valid) throw new SubtitleError('projectInvalid') }
    function record(value, keys) {
      check(value && typeof value === 'object' && !Array.isArray(value))
      check(Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)))
    }
    function track(value) {
      if (value === null) return { name: '', cues: [], source: '' }
      record(value, ['name', 'source'])
      check(typeof value.name === 'string' && value.name.length > 0 && value.name.length <= 1024)
      check(typeof value.source === 'string' && value.source.length <= MAX_BYTES)
      return { name: value.name, source: value.source, cues: parse(value.source) }
    }
    check(typeof text === 'string')
    if (text.length > MAX_PROJECT_BYTES) throw new SubtitleError('projectSize')
    let data
    try { data = JSON.parse(text.replace(/^\ufeff/, '')) }
    catch { throw new SubtitleError('projectInvalid') }
    check(data?.kind === 'subtitle-loom')
    if (data.version !== 1 && data.version !== 2) throw new SubtitleError('projectVersion')
    const keys = ['kind', 'version', 'sample', 'tracks', 'offset', 'anchors', 'playhead', 'edits', 'preferences']
    if (data.version === 2) keys.push('sections')
    record(data, keys)
    const { sample, tracks, offset, anchors, playhead, edits, preferences } = data
    record(tracks, ['a', 'b'])
    record(preferences, ['format', 'order', 'keep'])
    check(['srt', 'vtt'].includes(preferences.format) && ['ab', 'ba'].includes(preferences.order)
      && typeof preferences.keep === 'boolean')
    check(typeof sample === 'boolean' && (tracks.a || tracks.b))
    check(Number.isInteger(offset) && Math.abs(offset) <= MAX_TIME && (tracks.b || offset === 0))
    check(Number.isSafeInteger(playhead) && playhead >= 0)
    check(Array.isArray(edits) && edits.length <= MAX_CUES * 2)
    const a = track(tracks.a), b = track(tracks.b)
    let map = identity
    if (anchors !== null) {
      check(Array.isArray(anchors) && anchors.length === 4 && a.cues.length >= 2 && b.cues.length >= 2)
      map = fromAnchors(anchors.slice(0, 2), anchors.slice(2))
    }
    const state = { a, b, sample, map, offset, anchors, preferences }
    if (data.version === 2) {
      check(Array.isArray(data.sections) && data.sections.length > 0)
      state.sections = data.sections
    }
    const prepared = prepare(state)
    const byId = new Map(prepared.rows.map(row => [row.id, row]))
    for (const edit of edits) {
      record(edit, ['id', 'a', 'b'])
      const row = byId.get(edit.id)
      check(row && !row.edited && typeof edit.a === 'string' && typeof edit.b === 'string')
      check((edit.a || edit.b) && clean(edit.a) === edit.a && clean(edit.b) === edit.b)
      Object.assign(row, { a: edit.a, b: edit.b, edited: true })
    }
    return { ...prepared, playhead }
  }

  return {
    MAX_BYTES, MAX_CUES, MAX_PROJECT_BYTES, identity, readTime, time, decode, parse, clean,
    fromAnchors, retime, align, output, prepare, saveProject, loadProject
  }
})
