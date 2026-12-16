'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const loom = require('../loom.js')
require('../sample.js')

const cue = (start, end, text = 'Line') => ({ start, end, text })
const pairs = rows => rows.map(r => [r.a, r.b])
const sample = key => loom.parse(globalThis.LoomSample[key].body)
const error = (code, line) => err => err.code === code && (line === undefined || err.line === line)

test('imports SRT with a BOM, CRLF, non-sequential numbering, italics and multiline text', () => {
  const srt = '\ufeff21\r\n01:00:00,540 --> 01:00:01,000\r\n<i>Hello</i>\r\n你好\r\n\r\n' +
    '4\r\n00:05:07,1 --> 00:05:07,53\r\n&lt;rain&gt; &amp; fog'
  assert.deepEqual(loom.parse(srt), [
    cue(307100, 307530, '<rain> & fog'), cue(3600540, 3601000, 'Hello\n你好')
  ])
})

test('imports VTT metadata, comments, identifier, settings, voice spans, short times and entities', () => {
  const vtt = [
    'WEBVTT - Example', 'Language: en', '',
    'STYLE', '::cue { color: green }', '',
    'REGION', 'id:r1', '',
    'NOTE offscreen', 'test', '',
    'clip 42', '01:02.500 --> 01:03.700 align:start line:2 position:30%',
    '<v Alice><c.blue>Fish &amp; chips</c> &#x266A;</v>', '<01:03.400>Yes.&#33;'
  ].join('\n')
  assert.deepEqual(loom.parse(vtt), [cue(62500, 63700, 'Fish & chips ♪\nYes.!')])
})

test('keeps bracketed numbers and removes only complete inline timestamps and formatting', () => {
  const body = 'Use <3> or <181>.\n<00:01.200><b>Now</b> <01:02:03.004><i>then</i>.'
  const text = 'Use <3> or <181>.\nNow then.'
  for (const header of ['1\n', 'WEBVTT\n\n']) {
    const file = header + '00:00:01.000 --> 01:02:04.000\n'
    assert.equal(loom.parse(file + body)[0].text, text)
    const literal = '<3> <1.2> <12:34> <10:60.000> <60:10.000> <10:20.12> <1:02.123>'
    assert.equal(loom.parse(file + literal)[0].text, literal)
  }
})

test('counts only exported SRT cues whose literal tags or entities would change on import', () => {
  const a = [cue(0, 500, 'Use <3> or <181> & tea &unknown;'), cue(500, 900, 'Type <i> &amp;'),
    cue(1000, 1500, 'Write &#x41;'), cue(2000, 2500, 'Show <00:02.200>')]
  const b = [cue(0, 500, '站台 <3>'), cue(500, 900, '输入 &lt;')]
  const rows = loom.align(a, b)
  const srt = loom.output(rows)
  assert.equal(srt.ambiguous, 3)
  assert.match(srt.text, /Type <i> &amp;\r\n输入 &lt;/)
  assert.equal(loom.output(rows, { keep: false, order: 'ba' }).ambiguous, 1)
  assert.equal(loom.output(loom.align([], [cue(-900, -100, '<i>')])).ambiguous, 0)
  const vtt = loom.output(rows, { format: 'vtt' })
  assert.equal(vtt.ambiguous, 0)
  assert.deepEqual(loom.parse(vtt.text).map(c => c.text), rows.map(r => [r.a, r.b].filter(Boolean).join('\n')))
})

test('handles adjacent SRT cues without blank separators and without final newline', () => {
  const text = '1\n00:00:00,000 --> 00:00:01,000\nLeft\n2\n00:00:01,000 --> 00:00:02,000\nRight'
  assert.deepEqual(loom.parse(text), [cue(0, 1000, 'Left'), cue(1000, 2000, 'Right')])
})

test('returns actionable line numbers for broken files instead of silently dropping cues', () => {
  assert.throws(() => loom.parse('WEBVTT\n\n'), error('emptyFile'))
  assert.throws(() => loom.parse('1\n00:60:00,000 --> 01:00:01,000\nX'), error('timing', 2))
  assert.throws(() => loom.parse('00:02.000 --> 00:02.000\nX'), error('duration', 1))
  assert.throws(() => loom.parse('x\n00:02.000 --> 00:03.100\n\n'), error('emptyCue', 2))
  assert.throws(() => loom.parse('00:02.000 --> 00:03.100\nX\n\nnot a cue'), error('timing', 4))
})

test('decodes UTF-8 and either byte order of UTF-16 with BOM, rejects broken input', () => {
  const text = '波止場 ⛴️'
  assert.equal(loom.decode(Buffer.from(text)), text)
  assert.equal(loom.decode(Buffer.from('\ufeff' + text, 'utf16le')), text)
  assert.equal(loom.decode(Buffer.from('\ufeff' + text, 'utf16le').swap16()), text)
  assert.throws(() => loom.decode(new Uint8Array([0xf0, 0xf1])), error('encoding'))
  assert.throws(() => loom.decode(new Uint8Array(loom.MAX_BYTES + 1)), error('size'))
})

test('time format round-trips down to a millisecond and supports three-digit hour marks', () => {
  for (const ms of [0, 1, 99, 1000, 59999, 3600000, 3661001, 3599999999]) {
    for (const separator of [',', '.']) assert.equal(loom.readTime(loom.time(ms, separator)), ms)
  }
  for (const bad of ['1', '00:60.000', '-01:00.000', '01:02:03:04', 'NaN', '60:59.000']) {
    assert.ok(Number.isNaN(loom.readTime(bad)))
  }
})

test('matches by overlap even when two lines are split and the next has no counterpart', () => {
  const a = [cue(0, 3000, 'A'), cue(3100, 3900, 'B'), cue(4100, 6000, 'C')]
  const b = [cue(40, 1000, 'x'), cue(1100, 2870, 'y'), cue(4110, 6120, 'z')]
  assert.deepEqual(pairs(loom.align(a, b)), [['A', 'x\ny'], ['B', ''], ['C', 'z']])
  const reverse = loom.align(b, a)
  assert.deepEqual(pairs(reverse), [['x\ny', 'A'], ['', 'B'], ['z', 'C']])
  assert.deepEqual([reverse[0].start, reverse[0].end], [40, 2870])
})

test('does not let a slight boundary overlap fuse an entire scene', () => {
  const a = [cue(0, 1000, 'A'), cue(1000, 2000, 'B'), cue(2000, 3000, 'C')]
  const b = [cue(450, 1450, 'X'), cue(1450, 2450, 'Y'), cue(2450, 3450, 'Z')]
  assert.deepEqual(pairs(loom.align(a, b)), [['A', 'X'], ['B', 'Y'], ['C', 'Z']])
})

test('equal endpoints and tiny intersections remain unpaired', () => {
  const a = [cue(0, 1000, 'A')]
  for (const start of [510, 980, 1000, 1050]) {
    assert.deepEqual(pairs(loom.align(a, [cue(start, 2000, 'X')])), [['A', ''], ['', 'X']])
  }
})

test('prefers the stronger match when adjacent intervals compete', () => {
  const a = [cue(0, 500, 'short'), cue(500, 2600, 'main')]
  const b = [cue(250, 2600, 'x')]
  assert.deepEqual(pairs(loom.align(a, b)), [['short', ''], ['main', 'x']])
})

test('linear correction hits both anchors, handles extrapolation and preserves originals', () => {
  const input = [cue(550, 1000), cue(2100, 2300), cue(3200, 4300)]
  const map = loom.fromAnchors([1000, 0], [3200, 2000])
  const timed = loom.retime(input, map, 125)
  assert.equal(timed[0].end, 125)
  assert.equal(timed[1].start, 1125)
  assert.equal(timed[2].start, 2125)
  assert.equal(timed[2].end, 3125)
  assert.equal(input[0].start, 550)
})

test('rejects reversed, repeated or nonnumeric anchors and out-of-range transforms', () => {
  for (const late of [[0, 500], [110, 100], [500, NaN]]) {
    assert.throws(() => loom.fromAnchors([0, 100], late), error('anchors'))
  }
  assert.throws(() => loom.retime([cue(0, 10)], { rate: 0.001, shift: 0 }), error('range'))
  assert.throws(() => loom.retime([cue(0, 10)], loom.identity, 3599999999), error('range'))
})

test('the ferry sample repairs drift, preserving the horn and laugh as unpaired', () => {
  const a = sample('a'), b = sample('b')
  const before = loom.align(a, b)
  const map = loom.fromAnchors([b[0].start, a[0].start], [b.at(-1).start, a.at(-1).start])
  const after = loom.align(a, loom.retime(b, map))
  const single = rows => rows.filter(row => !row.a || !row.b)
  assert.equal(single(before).length, 5)
  assert.equal(after.length, 15)
  assert.deepEqual(pairs(single(after)), [['[ship horn]', ''], ['', '（轻笑）']])
  assert.equal(after.filter(r => r.countA > 1 || r.countB > 1).length, 3)
  assert.equal(loom.output(after).overlap, 0)
  assert.equal(loom.output(after, { keep: false }).count, 13)
})

test('exports SRT with normalized numbering, exact order and CRLF', () => {
  const rows = loom.align([cue(200, 1400, 'Hello'), cue(3000, 4000, 'Bye')], [cue(0, 1550, '你好')])
  const result = loom.output(rows, { keep: false, order: 'ba' })
  assert.equal(result.text, '1\r\n00:00:00,200 --> 00:00:01,400\r\n你好\r\nHello\r\n')
  assert.equal(result.skipped, 1)
  assert.deepEqual(loom.parse(result.text), [cue(200, 1400, '你好\nHello')])
})

test('exports escaped plain-text VTT that reimports with literal symbols intact', () => {
  const text = '2 < 3 & 4 > 1\n<i>literal</i>'
  const rows = loom.align([cue(0, 1000, text)], [])
  const out = loom.output(rows, { format: 'vtt' })
  assert.match(out.text, /^WEBVTT\n\n00:00:00\.000 --> 00:00:01\.000\n2 &lt; 3 &amp; 4 &gt; 1/)
  assert.deepEqual(loom.parse(out.text), [cue(0, 1000, text)])
})

test('reports negative and overlapping cues without changing in-memory review rows', () => {
  const rows = loom.align([], [cue(-800, 0), cue(-100, 100), cue(50, 600)])
  const result = loom.output(rows)
  assert.deepEqual([result.before, result.clipped, result.overlap, result.count], [1, 1, 1, 2])
  assert.equal(loom.parse(result.text)[0].start, 0)
  assert.equal(rows[1].start, -100)
})

test('every input line survives alignment exactly once in varied scenes', () => {
  let seed = 1521
  function random(max) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed % max
  }
  function track(name) {
    let pos = 0
    return Array.from({ length: 1 + random(40) }, (_, i) => {
      pos += random(4000)
      return cue(pos, pos + random(4200) + 1, name + i)
    })
  }
  for (let n = 0; n < 200; n++) {
    const a = track('a'), b = track('b')
    const rows = loom.align(a, b)
    assert.ok(rows.every((row, i) => !i || row.start >= rows[i - 1].start))
    for (const [key, source] of [['a', a], ['b', b]]) {
      const actual = rows.flatMap(r => r[key] ? r[key].split('\n') : [])
      assert.deepEqual(actual.sort(), source.map(c => c.text).sort())
    }
  }
})

test('aligns a feature-length timeline without requiring a quadratic matrix', () => {
  const a = Array.from({ length: 5000 }, (_, i) => cue(i * 2000, i * 2000 + 1600, String(i)))
  const b = loom.retime(a, loom.identity, 100)
  const rows = loom.align(a, b)
  assert.equal(rows.length, a.length)
  assert.ok(rows.every(r => r.a === r.b))
})

function ferryProject() {
  const track = key => ({ name: LoomSample[key].name, source: LoomSample[key].body, cues: sample(key) })
  const anchors = [972, 600, 49932, 48600]
  const state = {
    a: track('a'), b: track('b'), sample: true, anchors, offset: 40,
    map: loom.fromAnchors(anchors.slice(0, 2), anchors.slice(2)),
    preferences: { format: 'vtt', order: 'ba', keep: false }
  }
  const { rows } = loom.prepare(state)
  Object.assign(rows[1], { a: 'The rain stopped.', b: '雨停了。', edited: true })
  Object.assign(rows[4], { b: '（汽笛）', edited: true })
  return { state, rows, playhead: 14300 }
}

test('reopening a project preserves the two source files, sync, edits and exact export', () => {
  const { state, rows, playhead } = ferryProject()
  const saved = loom.saveProject(state, rows, playhead)
  const restored = loom.loadProject(saved)
  assert.equal(restored.playhead, playhead)
  assert.deepEqual(restored.state, state)
  assert.deepEqual(restored.rows, rows)
  assert.equal(loom.output(restored.rows, restored.state.preferences).text, loom.output(rows, state.preferences).text)
  assert.equal(loom.saveProject(restored.state, restored.rows, restored.playhead), saved)
  assert.match(restored.state.a.source, /The rain had finally stopped/)
})

test('a project may cover one track and a hand-written second language', () => {
  const { state } = ferryProject()
  Object.assign(state, { sample: false, map: loom.identity, offset: 0, anchors: null, b: { name: '', source: '', cues: [] } })
  const { rows } = loom.prepare(state)
  Object.assign(rows[0], { b: '我们乘上了最后一班渡轮。', edited: true })
  const restored = loom.loadProject(loom.saveProject(state, rows, 0))
  assert.deepEqual(restored.state.b.cues, [])
  assert.equal(restored.rows[0].b, rows[0].b)
})

test('project validation rejects incompatible versions, broken sources, timing and stale edits', () => {
  const { state, rows, playhead } = ferryProject()
  const saved = loom.saveProject(state, rows, playhead)
  assert.throws(() => loom.loadProject(saved.slice(0, -5)), error('projectInvalid'))
  assert.throws(() => loom.loadProject('null'), error('projectInvalid'))
  assert.throws(() => loom.loadProject('{"kind":"subtitle-loom","version":20}'), error('projectVersion'))
  for (const mutate of [
    x => { x.tracks.a.source = '00:01.000 --> 00:00.100\nA' },
    x => { x.tracks.b = null },
    x => { x.anchors[2] = x.anchors[0] },
    x => { x.anchors[1] = 'invalid' },
    x => { x.offset = -1.5 },
    x => { x.edits[1].id = 'missing' },
    x => { x.edits[0].b = 2 },
    x => { x.edits.push(x.edits[0]) },
    x => { x.edits[0].a = x.edits[0].b = '' },
    x => { x.preferences.format = 'other' },
    x => { x.preferences.keep = 'false' },
    x => { x.preferences.order = 'aa' }
  ]) {
    const invalid = JSON.parse(saved)
    mutate(invalid)
    assert.throws(() => loom.loadProject(JSON.stringify(invalid)))
  }
})

function platformProject() {
  const { readFileSync } = require('node:fs')
  const { join } = require('node:path')
  function track(name) {
    const source = readFileSync(join(__dirname, '../examples', name), 'utf8')
    return { name, source, cues: loom.parse(source) }
  }
  return {
    a: track('platform-short.en.srt'), b: track('platform-long.zh.vtt'),
    sample: false, map: loom.identity, offset: 0, anchors: null,
    sections: [{ b: 13000, a: 7000, omit: 7000 }, { b: 19000, a: 17000, omit: null }],
    preferences: { format: 'srt', order: 'ab', keep: true }
  }
}

test('a six-second cut and four-second pause use independent offsets and skip only the marked B starts', () => {
  const state = platformProject()
  const original = JSON.stringify(state)
  const { corrected, rows } = loom.prepare(state)
  assert.equal(JSON.stringify(state), original)
  assert.deepEqual(corrected.map(cue => cue.start), [1000, 4000, 7000, 10000, 17000, 20000])
  assert.deepEqual(corrected.map(cue => cue.sourceIndex), [0, 1, 4, 5, 6, 7])
  assert.ok(rows.every(row => row.countA === 1 && row.countB === 1))
  assert.equal(rows[2].b, '接着，我听见了汽笛声。')
  assert.equal(rows[4].b, '楼上亮起了一盏灯。')
  for (const format of ['srt', 'vtt']) {
    const out = loom.output(rows, { format, keep: true })
    assert.equal(out.count, 6)
    assert.doesNotMatch(out.text, /表盘|指针/)
    assert.equal(loom.parse(out.text)[5].text, 'Someone was still here.\n还有人留在这里。')
  }
})

test('section pins keep drift correction and the global fine adjustment, including a crossing cue', () => {
  const cues = [cue(0, 1500), cue(1000, 1800), cue(2000, 2400), cue(3000, 4500)]
  const map = loom.fromAnchors([0, 40], [1000, 1140])
  const result = loom.retime(cues, map, 10, [{ b: 2000, a: 1800, omit: 1000 }])
  assert.deepEqual(result.map(({ start, end }) => [start, end]), [[50, 1700], [1810, 2250], [2910, 4560]])
  assert.equal(loom.retime(cues, map, 10).length, 4)
})

test('section projects preserve original tracks, omitted text, edits and both output formats', () => {
  const state = platformProject()
  const { rows } = loom.prepare(state)
  Object.assign(rows[4], { edited: true, b: '楼上有灯亮了。' })
  const saved = loom.saveProject(state, rows, 17000)
  assert.equal(JSON.parse(saved).version, 2)
  const restored = loom.loadProject(saved)
  assert.equal(restored.playhead, 17000)
  assert.deepEqual(restored.state, state)
  assert.equal(restored.rows[4].b, '楼上有灯亮了。')
  assert.match(restored.state.b.source, /我敲了敲表盘/)
  for (const format of ['srt', 'vtt']) {
    assert.deepEqual(loom.output(restored.rows, { format }), loom.output(rows, { format }))
  }
  const original = loom.prepare({ ...state, sections: [] })
  assert.equal(original.corrected.length, 8)
  assert.equal(JSON.parse(loom.saveProject(original.state, original.rows, 0)).version, 1)
})

test('invalid section boundaries, skipped sections and reversed cue order are rejected', () => {
  const state = platformProject()
  const saved = loom.saveProject(state, loom.prepare(state).rows, 0)
  for (const change of [
    x => { x.sections = [] }, x => { x.sections = null }, x => { x.sections[0] = null },
    x => { x.sections[1].b = 13000 }, x => { x.sections[1].a = 7000 },
    x => { x.sections[1].omit = 13000 }, x => { x.sections[0].omit = 13000 },
    x => { x.sections[0].b = 13001 }, x => { x.sections[0].a = -10 },
    x => { x.sections[0].a = '7000' }, x => { x.sections[0].extra = true },
    x => { x.sections[0].omit = null }, x => { x.sections[1].a = 9000 },
    x => { x.version = 1 }, x => { delete x.sections }
  ]) {
    const invalid = JSON.parse(saved)
    change(invalid)
    assert.throws(() => loom.loadProject(JSON.stringify(invalid)))
  }
})
