/* global Loom, LoomLabels, LoomSample */
(() => {
  'use strict'

  const $ = id => document.getElementById(id)
  const node = (name, cls, value) => {
    const el = document.createElement(name)
    if (cls) el.className = cls
    if (value !== undefined) el.textContent = value
    return el
  }
  const requestedLanguage = new URLSearchParams(location.search).get('lang')
  let lang = ['en','zh'].includes(requestedLanguage) ? Number(requestedLanguage === 'zh') : Number(/^zh/i.test(navigator.language))
  const t = (key, opts = {}) => LoomLabels[key][lang].replace(/\{(\w+)\}/g, (_, name) => opts[name])
  function label(el, key) {
    el.title = t(key)
    el.setAttribute('aria-label', el.title)
  }

  const paths = {
    folder: 'M2 7V5q0-2 2-2h5l3 3h8q2 0 2 2v2M2 7v12q0 2 2 2h15l3-11H5L2 20',
    save: 'M5 3h11l5 5v11q0 2-2 2H5q-2 0-2-2V5q0-2 2-2zm2 1v5h9V4M7 21v-7h10v7',
    lock: 'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2zm1 0V7a5 5 0 0 1 10 0v3m-5 5v2',
    download: 'M12 3v13m-5-5 5 5 5-5M4 16v3q0 2 2 2h12q2 0 2-2v-3',
    globe: 'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M2 12h20M12 2q-8 10 0 20Q20 12 12 2Z',
    help: 'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M9 9c0-4 7-4 7 0 0 3-4 2-4 5m0 3.6v.1',
    plus: 'M5 12h14m-7-7v14',
    replay: 'M4 10a8 8 0 1 1 1 7m-1-7V4m0 6h6M11 9l5 3-5 3Z',
    file: 'M12 16V4m-5 5 5-5 5 5M4 16v3q0 2 2 2h12q2 0 2-2v-3',
    swap: 'M3 8h17l-4-4M21 16H4l4 4',
    minus: 'M5 12h14',
    sync: 'M7 4v4m0 5v7m10-16v7m0 5v4M3 8h8v5H3zM13 11h8v5h-8z',
    sections: 'M12 3v18M8 7H3v10h5M16 7h5v10h-5',
    undo: 'M3 11a9 9 0 1 1 1 6M3 5v6h6',
    video: 'M4 5h10q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM16 10l6-4v12l-6-4',
    play: 'M7 4l12 8-12 8Z',
    pause: 'M6 5h4v14H6zm8 0h4v14h-4z',
    prev: 'M6 5v14m12-14-9 7 9 7Z',
    next: 'M18 5v14M6 5l9 7-9 7Z',
    full: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
    search: 'M17 10a7 7 0 1 1-14 0a7 7 0 1 1 14 0M15 15l6 6',
    left: 'M15 6l-6 6 6 6',
    right: 'M9 6l6 6-6 6',
    x: 'M6 6l12 12m0-12L6 18',
    paired: 'M9 14 15 8M7 10l-2 2a5 5 0 1 0 7 7l2-2M10 7l2-2a5 5 0 1 1 7 7l-2 2',
    grouped: 'M3 6h3c6 0 4 6 10 6h5m-4-4 4 4-4 4M3 18h3c6 0 4-6 10-6',
    orphan: 'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M12 7v6m0 4v.1',
    pencil: 'M4 16 16 4q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 6l4 4'
  }
  function icon(name, el = node('i')) {
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    const path = document.createElementNS(ns, 'path')
    el.dataset.i = name
    el.setAttribute('aria-hidden', 'true')
    svg.setAttribute('viewBox', '0 0 24 24')
    path.setAttribute('d', paths[name])
    path.setAttribute('fill', ['play', 'pause', 'prev', 'next'].includes(name) ? 'currentColor' : 'none')
    path.setAttribute('stroke', 'currentColor')
    path.setAttribute('stroke-width', '1.8')
    path.setAttribute('stroke-linecap', 'round')
    path.setAttribute('stroke-linejoin', 'round')
    svg.append(path)
    el.replaceChildren(svg)
    return el
  }

  const PAGE = 60
  const canvas = $('timeline')
  const video = $('video')
  const modal = $('modal')
  const content = $('content')
  const monitor = document.querySelector('.monitor')
  const backdrop = document.createElement('canvas')
  const emptyTrack = () => ({ name: '', cues: [], source: '' })
  const defaultPreferences = () => ({ format: 'srt', order: 'ab', keep: true })
  const original = () => ({ map: Loom.identity, offset: 0, anchors: null, sections: [] })
  let state = {}
  let filter = 'all', page = 0, filtered = [], corrected = [], rows = []
  let start = 0, duration = 0, position = 0, selected = -1, edits = false
  let playing = false, raf = 0, movie = '', movieLength = 0, marker = 0, noticeTimer
  let timelineGeometry = null, pending = Promise.resolve()
  const stem = () => (state.a.name || state.b.name).replace(/\.(srt|vtt)$/i, '')
  const hasMovie = () => !!movie && movieLength > 0
  const limit = () => hasMovie() ? movieLength : duration
  const compact = ms => Loom.time(ms, '.', true)
  const unpaired = r => !r.a || !r.b
  const grouped = r => r.countA > 1 || r.countB > 1
  const maxEnd = cues => cues.reduce((end, c) => Math.max(end, c.end), 0)
  const show = (id, content) => { $(id).textContent = content }
  function notify(key, args) {
    clearTimeout(noticeTimer)
    show('notice', t(key, args))
    $('notice').hidden = false
    noticeTimer = setTimeout(() => { $('notice').hidden = true }, 5500)
  }
  function dialog(title) {
    pause()
    $('notice').hidden = true
    show('dialogTitle', t(title))
    content.replaceChildren()
    if (!modal.open) modal.showModal()
    return content
  }
  $('close').onclick = () => modal.close()
  modal.onclick = e => {
    if (e.target !== modal) return
    const box = modal.getBoundingClientRect()
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) modal.close()
  }
  function actions(text, accept) {
    const wrap = node('div', 'actions')
    const cancel = node('button', 'quiet', t('cancel'))
    const submit = node('button', 'primary', text)
    cancel.onclick = () => modal.close()
    submit.id = 'accept'
    submit.onclick = accept
    wrap.append(cancel, submit)
    content.append(wrap)
    return submit
  }
  function confirmChange(action, entire = false) {
    if (!edits && !(entire && (movie || (!state.sample && rows.length)))) return action()
    dialog(entire ? 'lose' : 'edited').append(node('p', '', t(entire ? 'loseBody' : 'editedBody')))
    actions(t('discard'), () => { modal.close(); action() })
  }
  function inputLabel(title, field) {
    const label = node('label', '', title)
    label.append(field)
    return label
  }
  function translate() {
    document.documentElement.lang = lang ? 'zh-CN' : 'en'
    document.title = 'Subtitle Loom — ' + t('title')
    for (const el of document.querySelectorAll('[data-key]')) el.textContent = t(el.dataset.key)
    for (const el of document.querySelectorAll('[data-label]')) label(el, el.dataset.label)
    for (const id of ['help', 'new', 'export', 'sample']) label($(id), $(id).querySelector('span').dataset.key)
    $('search').placeholder = t('search')
    if (state.a) render()
  }
  $('lang').onclick = () => { lang = 1 - lang; translate() }
  $('help').onclick = () => {
    dialog('help')
    for (const [heading, body] of [['basics', 'basicsBody'], ['timingHelp', 'timingBody'], ['sections', 'sectionHelp'], ['reviewHelp', 'reviewBody'], ['projectHelp', 'projectBody']]) {
      content.append(node('strong', '', t(heading)), node('p', '', t(body)))
    }
  }

  // Validate the complete result before committing any change to the workspace.
  function recalculate(next, seekTo, dismissMovie = false) {
    install(Loom.prepare(next), seekTo, dismissMovie)
  }
  function install(project, seekTo, dismissMovie) {
    pause()
    if (dismissMovie) removeVideo(false)
    state = project.state
    corrected = project.corrected
    rows = project.rows
    start = Math.min(0, corrected[0]?.start || 0)
    duration = Math.max(maxEnd(state.a.cues), maxEnd(corrected), 0)
    edits = rows.some(row => row.edited)
    page = 0
    filter = 'all'
    $('search').value = ''
    selected = -1
    position = Math.min(limit(), Math.max(0, seekTo ?? rows[0]?.start ?? 0))
    if (hasMovie()) video.currentTime = position / 1000
    render()
  }
  function reset(sample) {
    const track = src => ({ name: src.name, source: src.body, cues: Loom.parse(src.body) })
    const a = sample ? track(LoomSample.a) : emptyTrack()
    const b = sample ? track(LoomSample.b) : emptyTrack()
    recalculate({ a, b, sample, preferences: defaultPreferences(), ...original() }, sample ? 10550 : 0, true)
  }
  $('sample').onclick = () => confirmChange(() => reset(true), true)
  $('new').onclick = () => confirmChange(() => reset(false), true)
  $('swap').onclick = () => confirmChange(() => {
    recalculate({ ...state, a: state.b, b: state.a, ...original() }, position)
  })
  function render() {
    show('title', state.sample ? t('sampleName') : stem() || t('untitled'))
    $('sampleBadge').hidden = !state.sample
    $('importHint').hidden = !state.sample
    for (const side of ['A', 'B']) {
      const track = state[side.toLowerCase()]
      const button = $('file' + side)
      button.classList.toggle('empty', !track.name)
      button.title = t('localFile', { side }) + (track.name ? ' · ' + track.name : '')
      show('name' + side, track.name || t('file'))
      show('count' + side, (track.name ? t('cues', { n: track.cues.length }) + ' · ' : '') +
        (track.name ? (/\.vtt$/i.test(track.name) ? 'VTT' : 'SRT') : 'SRT / VTT'))
      button.setAttribute('aria-label', button.title + ' · ' + $('count' + side).textContent)
      if (state.sample) button.setAttribute('aria-describedby', 'importHint')
      else button.removeAttribute('aria-describedby')
    }
    $('offset').value = state.offset
    for (const id of ['less', 'offset', 'more']) $(id).disabled = !state.b.cues.length
    $('anchors').disabled = state.a.cues.length < 2 || state.b.cues.length < 2
    $('anchors').classList.toggle('active', !!state.anchors)
    show('rate', state.anchors ? (state.map.rate * 100).toFixed(2) + '%' : '')
    const cuts = state.sections?.length || 0
    $('sections').disabled = !state.b.cues.length
    $('sections').classList.toggle('active', !!cuts)
    show('sectionCount', cuts || '')
    $('reset').disabled = !state.offset && !state.anchors && !cuts
    $('swap').disabled = $('export').disabled = $('saveProject').disabled = !rows.length
    $('screen').classList.toggle('sample', state.sample && !movie)
    $('movie').replaceChildren(icon(movie ? 'x' : 'video'), node('span', '', t(movie ? 'removeVideo' : 'video')))
    $('play').disabled = !limit()
    for (const id of ['prev', 'next']) $(id).disabled = !rows.length
    setPlayIcon()
    filterRows()
    drawBackdrop()
    updateTime(position, true)
  }

  async function openTrack(side, file) {
    if (!file) return
    try {
      if (file.size > Loom.MAX_BYTES) return notify('size')
      const source = Loom.decode(await file.arrayBuffer())
      const track = { name: file.name, source, cues: Loom.parse(source) }
      confirmChange(() => {
        const base = state.sample ? { a: emptyTrack(), b: emptyTrack(), preferences: defaultPreferences() } : state
        // A reference added for the first time does not replace the already timed B track.
        const firstA = side === 'a' && !base.a.cues.length && base.b.cues.length > 0
        try {
          recalculate({ ...base, [side]: track, sample: false, ...(firstA ? {} : original()) })
        } catch (err) { notify(err.code || 'fileFail', err) }
      })
      if (modal.open) await new Promise(resolve => modal.addEventListener('close', resolve, { once: true }))
    } catch (err) { notify(err.code && LoomLabels[err.code] ? err.code : 'fileFail', err) }
  }
  // Serialize reads to ensure rapidly dropped files cannot overwrite one another.
  function queueFile(side, file) {
    pending = pending.then(() => openTrack(side, file))
  }
  for (const key of ['A', 'B']) {
    const button = $('file' + key), picker = $('open' + key)
    button.onclick = () => picker.click()
    picker.onchange = () => { queueFile(key.toLowerCase(), picker.files[0]); picker.value = '' }
    button.ondragover = e => { e.preventDefault(); button.classList.add('over') }
    button.ondragleave = () => button.classList.remove('over')
    button.ondrop = e => {
      e.preventDefault()
      button.classList.remove('over')
      const files = e.dataTransfer.files
      queueFile(key.toLowerCase(), files[0])
      if (files[1]) queueFile(key === 'A' ? 'b' : 'a', files[1])
    }
  }
  for (const kind of ['dragover', 'drop']) {
    window.addEventListener(kind, e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() })
  }
  function timing(change) {
    $('offset').value = state.offset
    if (Math.abs(change.offset) > 3599999999) return notify('range')
    confirmChange(() => {
      try { recalculate({ ...state, ...change }, position) }
      catch (err) { notify(err.code || 'error') }
    })
  }
  $('less').onclick = () => timing({ offset: state.offset - 100 })
  $('more').onclick = () => timing({ offset: state.offset + 100 })
  $('reset').onclick = () => timing(original())
  $('offset').onchange = e => {
    const offset = e.target.valueAsNumber
    if (!e.target.validity.valid || !Number.isSafeInteger(offset)) {
      e.target.value = state.offset
      return notify('range')
    }
    if (offset !== state.offset) timing({ offset })
  }
  $('offset').onkeydown = e => { if (e.key === 'Enter') e.target.blur() }
  $('anchors').onclick = () => confirmChange(openAnchors)
  function chooseAnchor(side, field, parent) {
    const track = state[side].cues
    const picker = node('div', 'chooser')
    const back = node('button', 'quiet', t('returnSync'))
    back.prepend(icon('left'))
    const search = node('input')
    search.type = 'search'
    search.placeholder = t('cueSearch')
    label(search, 'cueSearch')
    const results = node('div', 'results')
    const summary = node('p')
    picker.append(back, node('strong', '', t('original', { side: side.toUpperCase() })), search, results, summary)
    parent.hidden = true
    content.append(picker)
    function close() {
      picker.remove()
      parent.hidden = false
      field.focus()
    }
    function refresh() {
      const query = search.value.toLowerCase().trim()
      const fragment = document.createDocumentFragment()
      let count = 0
      for (let i = 0; i < track.length; i++) {
        const cue = track[i]
        if (query && String(i + 1) !== query && !cue.text.toLowerCase().includes(query)) continue
        if (++count > 80) break
        const item = node('button', 'anchor-choice')
        item.append(node('small', '', '#' + (i + 1) + ' · ' + Loom.time(cue.start)), node('span', '', cue.text))
        item.onclick = () => {
          field.value = Loom.time(cue.start)
          field.dispatchEvent(new Event('input'))
          close()
        }
        fragment.append(item)
      }
      results.replaceChildren(fragment)
      summary.textContent = count > 80 ? t('firstResults') : count ? t('using', { n: count }) : t('none')
    }
    back.onclick = close
    search.oninput = refresh
    refresh()
    search.focus()
  }
  function openAnchors() {
    const a = state.a.cues, b = state.b.cues
    const initial = state.anchors || [b[0].start, a[0].start, b.at(-1).start, a.at(-1).start]
    const form = node('div', 'sync-form')
    dialog('two').append(form)
    form.append(node('p', '', t('note')))
    const fields = []
    for (const [i, key] of ['early', 'late'].entries()) {
      const grid = node('div', 'grid')
      form.append(node('strong', '', t(key)), grid)
      for (const [j, side] of ['before', 'after'].entries()) {
        const field = node('input')
        field.value = Loom.time(initial[i * 2 + j])
        field.id = side + i
        field.spellcheck = false
        const group = node('div', 'anchor-entry')
        const choose = node('button', 'choose', t('choose'))
        choose.prepend(icon('search'))
        choose.onclick = () => chooseAnchor(j ? 'a' : 'b', field, form)
        group.append(inputLabel(t(side), field), choose)
        grid.append(group)
        fields.push(field)
      }
    }
    const info = node('p', '', t('hint'))
    form.append(info)
    const submit = actions(t('apply'), () => {
      try {
        const anchors = fields.map(x => Loom.readTime(x.value))
        const map = Loom.fromAnchors(anchors.slice(0, 2), anchors.slice(2))
        recalculate({ ...state, anchors, map, offset: 0 }, position)
        modal.close()
      } catch (err) {
        info.textContent = t(err.code || 'anchors')
        info.className = 'warn'
      }
    })
    form.append(submit.parentNode)
  }

  $('sections').onclick = () => confirmChange(openSections)
  function openSections() {
    const draft = (state.sections || []).map(({ b, a, omit }) => ({
      b: Loom.time(b), a: Loom.time(a), omit: omit === null ? '' : Loom.time(omit)
    }))
    const form = node('div', 'sync-form')
    dialog('sections').append(form)
    const controls = node('div', 'section-nav')
    const active = node('select')
    active.id = 'cutIndex'
    label(active, 'sectionChoose')
    const add = node('button', '', t('sectionAdd'))
    add.id = 'addCut'
    add.prepend(icon('plus'))
    const remove = node('button', 'quiet', t('sectionRemove'))
    remove.id = 'removeCut'
    controls.append(active, add, remove)
    const edit = node('div', 'sync-form')
    const grid = node('div', 'grid')
    const fields = {}
    let index = 0, prepared = null
    function invalidate() {
      prepared = null
      info.textContent = ''
      info.className = ''
      info.hidden = true
    }
    function entry(key, title, side) {
      const group = node('div', 'anchor-entry')
      const field = node('input')
      field.spellcheck = false
      field.id = 'cut-' + key
      field.placeholder = '00:00.000'
      field.autocomplete = 'off'
      field.oninput = () => { draft[index][key] = field.value; invalidate() }
      fields[key] = field
      const choose = node('button', 'choose', t('choose'))
      choose.prepend(icon('search'))
      choose.onclick = () => chooseAnchor(side, field, form)
      choose.setAttribute('aria-label', t('choose') + ' · ' + t(title))
      choose.id = 'find-' + key
      group.append(inputLabel(t(title), field), choose)
      return group
    }
    grid.append(entry('b', 'sectionBefore', 'b'), entry('a', 'sectionAfter', 'a'))
    const optional = entry('omit', 'sectionOmitFrom', 'b')
    optional.classList.add('optional')
    edit.append(grid, optional, node('p', '', t('sectionRule')))
    const none = node('p', '', t('sectionEmpty'))
    const info = node('p')
    info.id = 'cutSummary'
    info.setAttribute('role', 'status')
    const preview = node('button', '', t('sectionCheck'))
    preview.id = 'previewCuts'
    form.append(node('p', '', t('sectionHelp')), controls, edit, none)
    if (state.offset) form.append(node('p', 'warn', t('sectionShift', { n: state.offset })))
    form.append(preview, info)

    function display() {
      active.hidden = edit.hidden = remove.hidden = !draft.length
      none.hidden = !!draft.length
      add.disabled = draft.length >= state.b.cues.length
      active.replaceChildren(...draft.map((_, i) => new Option(t('sectionCurrent', { i: i + 1, n: draft.length }), i)))
      if (draft.length) {
        active.value = index
        for (const key of Object.keys(fields)) fields[key].value = draft[index][key]
      }
      invalidate()
    }
    function addCut() {
      index = draft.length
      draft.push({ b: '', a: '', omit: '' })
      display()
      fields.b.focus()
    }
    active.onchange = () => {
      index = Number(active.value)
      for (const key of Object.keys(fields)) fields[key].value = draft[index][key]
    }
    remove.onclick = () => {
      draft.splice(index, 1)
      index = Math.max(0, Math.min(index, draft.length - 1))
      display()
      if (!draft.length) add.focus()
    }
    add.onclick = addCut

    function calculate() {
      if (prepared) return prepared
      info.hidden = false
      try {
        const sections = draft.map(item => ({
          b: Loom.readTime(item.b), a: Loom.readTime(item.a),
          omit: item.omit.trim() ? Loom.readTime(item.omit) : null
        }))
        prepared = Loom.prepare({ ...state, sections })
        info.className = 'result'
        info.textContent = t('sectionResult', {
          n: prepared.rows.length, missing: prepared.rows.filter(unpaired).length,
          omit: state.b.cues.length - prepared.corrected.length
        })
        return prepared
      } catch (error) {
        info.className = 'warn'
        info.textContent = t(error.code || 'sectionInvalid')
        return null
      }
    }
    preview.onclick = calculate
    const submit = actions(t('apply'), () => {
      const result = calculate()
      if (!result) return
      const point = result.state.sections[index]
      install(result, point ? point.a + state.offset : position, false)
      modal.close()
    })
    form.append(submit.parentNode)
    if (draft.length) display()
    else addCut()
  }

  function filterRows() {
    const query = $('search').value.toLowerCase().trim()
    filtered = []
    let joinCount = 0, missing = 0
    rows.forEach((row, i) => {
      if (unpaired(row)) missing++
      if (grouped(row)) joinCount++
      if (filter === 'joins' && !grouped(row)) return
      if (filter === 'review' && !unpaired(row)) return
      if (query && !row.a.toLowerCase().includes(query) && !row.b.toLowerCase().includes(query)) return
      filtered.push(i)
    })
    show('numReview', missing)
    $('numReview').classList.toggle('zero', missing === 0)
    show('numJoins', joinCount)
    show('numAll', rows.length)
    for (const button of $('filters').children) {
      button.setAttribute('aria-pressed', String(button.dataset.filter === filter))
    }
    renderRows()
  }
  function renderRows() {
    page = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE) - 1))
    const offset = page * PAGE
    const fragment = document.createDocumentFragment()
    if (!filtered.length) fragment.append(node('p', 'empty-view', t(rows.length ? 'none' : 'start')))
    for (const i of filtered.slice(offset, offset + PAGE)) {
      const row = rows[i]
      const el = node('div', 'row columns' + (i === selected ? ' current' : ''))
      el.classList.toggle('long-time', row.end >= 3600000 || row.start < 0)
      el.id = 'row' + i
      el.onclick = () => seek(row.start, i)
      const stamp = node('button', 'stamp')
      stamp.title = Loom.time(row.start) + ' → ' + Loom.time(row.end)
      stamp.setAttribute('aria-label', stamp.title)
      stamp.append(node('span', '', compact(row.start)), node('i'), node('span', '', compact(row.end)))
      el.append(node('span', 'num', String(i + 1).padStart(2, '0')), stamp)
      for (const k of ['a', 'b']) {
        const cell = node('div', 'text ' + k + (row[k] ? '' : ' missing'))
        cell.dataset.side = k.toUpperCase()
        const text = node('span', '', row[k] || '+ ' + t('add'))
        text.dir = 'auto'
        cell.append(text)
        if (!row[k]) cell.onclick = evt => { evt.stopPropagation(); editRow(i, k) }
        el.append(cell)
      }
      const status = node('span', 'status')
      if (unpaired(row)) {
        status.classList.add('orphan')
        status.append(icon('orphan'), t('only', { side: row.a ? 'A' : 'B' }))
      } else {
        if (grouped(row)) status.classList.add('group')
        status.append(icon(grouped(row) ? 'grouped' : 'paired'),
          (row.countA || 1) + ' : ' + (row.countB || 1))
      }
      const edit = node('button', 'edit icon quiet')
      edit.append(icon('pencil'))
      label(edit, 'edit')
      edit.onclick = evt => { evt.stopPropagation(); editRow(i) }
      el.append(status, edit)
      fragment.append(el)
    }
    $('rows').replaceChildren(fragment)
    show('total', t('total', { lo: filtered.length ? offset + 1 : 0, hi: Math.min(offset + PAGE, filtered.length), n: filtered.length }))
    $('back').disabled = page === 0
    $('forward').disabled = offset + PAGE >= filtered.length
    document.querySelector('.pager').hidden = filtered.length <= PAGE
  }
  for (const btn of $('filters').children) btn.onclick = () => { filter = btn.dataset.filter; page = 0; filterRows() }
  $('search').oninput = () => { page = 0; filterRows() }
  function paginate(delta) {
    page += delta
    renderRows()
    document.querySelector('.sheet').scrollIntoView()
  }
  $('back').onclick = () => paginate(-1)
  $('forward').onclick = () => paginate(1)

  function editRow(i, focus = 'a') {
    const row = rows[i]
    dialog('edit').append(node('p', '', Loom.time(row.start) + ' → ' + Loom.time(row.end)))
    const fields = {}
    for (const k of ['a', 'b']) {
      const field = node('textarea', k)
      field.dir = 'auto'
      field.value = row[k]
      field.id = 'edit' + k
      fields[k] = field
      content.append(inputLabel(t(k), field))
    }
    const error = node('p', 'warn')
    error.hidden = true
    content.append(error)
    actions(t('save'), () => {
      const a = Loom.clean(fields.a.value), b = Loom.clean(fields.b.value)
      if (!a && !b) {
        error.hidden = false
        error.textContent = t('needText')
        return
      }
      if (row.a !== a || row.b !== b) {
        edits = true
        Object.assign(row, { a, b, edited: true })
      }
      modal.close()
      filterRows()
      updateTime(position, true)
    })
    fields[focus].focus()
  }

  // Cache the expensive drawing. Playback only copies the backing store and
  // draws a playhead, independent of the number of cues on either track.
  function drawBackdrop() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    const dpr = window.devicePixelRatio || 1
    const left = 26, right = w - 6
    canvas.width = backdrop.width = Math.round(w * dpr)
    canvas.height = backdrop.height = Math.round(h * dpr)
    const ctx = backdrop.getContext('2d')
    ctx.scale(dpr, dpr)
    const span = Math.max(1000, Math.max(movieLength, duration) - start)
    const x = ms => left + (ms - start) / span * (right - left)
    timelineGeometry = { x, left, right, span, w, h, dpr }
    const top = 28, gap = 9, track = (h - top - gap - 6) / 2
    const ideal = 72 * span / (right - left)
    const decade = 10 ** Math.floor(Math.log10(ideal))
    const tick = [1, 2, 5, 10].find(n => n * decade >= ideal) * decade
    ctx.font = '11px Consolas, monospace'
    const firstTick = Math.ceil(start / (tick / 5))
    for (let i = firstTick; i * tick / 5 <= start + span; i++) {
      const mark = Math.round(i * tick / 5)
      const px = Math.round(x(mark))
      ctx.fillStyle = '#475058'
      if (i % 5 === 0) {
        ctx.fillRect(px, 16, 1, 8)
        ctx.fillStyle = '#a8b1be'
        const value = Loom.time(mark, tick < 1000 ? '.' : '', true)
        if (px + ctx.measureText(value).width < w) ctx.fillText(value, px, 11)
      } else ctx.fillRect(px, 20, 1, 4)
    }
    const tracks = [state.a.cues, corrected]
    for (let i = 0; i < tracks.length; i++) {
      const y = top + i * (track + gap)
      const color = i ? '#f7a574' : '#70dab1'
      ctx.fillStyle = '#101417'
      ctx.fillRect(left, y, right - left, track)
      ctx.fillStyle = color
      ctx.font = 'bold 14px Consolas, monospace'
      ctx.fillText(i ? 'B' : 'A', 5, y + track / 2 + 5)
      for (const cue of tracks[i]) {
        const px = x(cue.start)
        const size = Math.max(.8, x(cue.end) - px - 1)
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.roundRect(px, y + 2, size, track - 4, 3)
        ctx.fill()
        // Two short strokes mirror the length of the original caption.
        ctx.fillStyle = '#15222877'
        if (size > 11) {
          const len = Math.min(size - 7, 5 + cue.text.length * 1.05)
          ctx.fillRect(px + 3.5, y + track / 2 - 3.5, len, 2)
          ctx.fillRect(px + 3.5, y + track / 2 + 1.5, len * .68, 2)
        }
      }
    }
    // A dashed splice marker shows the corrected start of every section.
    ctx.save()
    ctx.strokeStyle = '#ffd380'
    ctx.fillStyle = '#ffd380'
    ctx.setLineDash([3, 3])
    for (const section of state.sections || []) {
      const px = Math.round(x(section.a + state.offset))
      ctx.fillRect(px - 3, top - 7, 6, 4)
      ctx.beginPath()
      ctx.moveTo(px + .5, top - 3)
      ctx.lineTo(px + .5, h - 2)
      ctx.stroke()
    }
    ctx.restore()
    if (start < 0) {
      ctx.fillStyle = '#32262fc4'
      ctx.fillRect(left, top, x(0) - left, h - top)
    }
    drawPlayhead()
  }
  function drawPlayhead() {
    if (!timelineGeometry) return
    const { dpr, x, h } = timelineGeometry
    const ctx = canvas.getContext('2d')
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(backdrop, 0, 0)
    if (!duration && !movie) return
    ctx.scale(dpr, dpr)
    const px = Math.round(x(position))
    ctx.fillStyle = '#fff'
    ctx.shadowBlur = 6
    ctx.shadowColor = '#12171d99'
    ctx.fillRect(px - 1, 17, 2, h - 19)
    ctx.beginPath()
    ctx.moveTo(px - 6, 14)
    ctx.lineTo(px + 6, 14)
    ctx.lineTo(px + 6, 19)
    ctx.lineTo(px, 25)
    ctx.lineTo(px - 6, 19)
    ctx.closePath()
    ctx.fill()
    ctx.shadowBlur = 0
  }
  function scrub(e) {
    if (!timelineGeometry) return
    const { left, right, span } = timelineGeometry
    const fraction = (e.clientX - canvas.getBoundingClientRect().left - left) / (right - left)
    seek(Math.max(0, Math.min(start + span * fraction, limit())))
  }
  canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); scrub(e) }
  canvas.onpointermove = e => { if (canvas.hasPointerCapture(e.pointerId)) scrub(e) }
  canvas.onkeydown = e => {
    const keys = { ArrowLeft: position - 1000, ArrowRight: position + 1000, Home: 0, End: limit() }
    if (Object.hasOwn(keys, e.key)) {
      e.preventDefault()
      e.stopPropagation()
      seek(Math.max(0, Math.min(keys[e.key], limit())))
    }
  }

  // Find the last cue that has started, then check its end. A later cue wins
  // when the source contains overlapping speech.
  function at(ms) {
    let lo = 0, hi = rows.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (rows[mid].start > ms) hi = mid
      else lo = mid + 1
    }
    return lo - 1
  }
  function updateTime(ms, force = false, prefer = -1) {
    position = Math.max(0, Math.min(Math.round(ms), limit()))
    const i = prefer >= 0 ? prefer : at(position)
    const active = rows[i]?.end > position ? i : -1
    if (force || active !== selected) {
      $('row' + selected)?.classList.remove('current')
      selected = active
      $('row' + active)?.classList.add('current')
      show('lineA', rows[active]?.a || '')
      show('lineB', rows[active]?.b || '')
    }
    show('current', compact(position))
    show('end', Loom.time(limit(), '', true))
    canvas.setAttribute('aria-valuemax', Math.max(1, limit()))
    canvas.setAttribute('aria-valuenow', position)
    canvas.setAttribute('aria-valuetext', compact(position))
    drawPlayhead()
  }
  function seek(ms, prefer = -1) {
    if (hasMovie() && ms > limit()) return notify('outside')
    updateTime(ms, false, prefer)
    if (hasMovie()) video.currentTime = position / 1000
    marker = performance.now() - position
    if (selected >= 0 && !$('row' + selected)) {
      const newPage = Math.floor(filtered.indexOf(selected) / PAGE)
      if (newPage >= 0 && newPage !== page) { page = newPage; renderRows() }
    }
  }
  function step(delta) {
    if (!rows.length) return
    const base = selected >= 0 ? selected : at(position)
    const direction = selected < 0 && delta < 0 ? 0 : delta
    const i = Math.max(0, Math.min(base + direction, rows.length - 1))
    seek(rows[i].start, i)
  }
  function setPlayIcon() {
    $('play').replaceChildren(icon(playing ? 'pause' : 'play'))
    label($('play'), playing ? 'pause' : 'play')
  }
  function pause() {
    playing = false
    cancelAnimationFrame(raf)
    video.pause()
    setPlayIcon()
  }
  function advance() {
    if (!playing) return
    updateTime(hasMovie() ? video.currentTime * 1000 : performance.now() - marker)
    if (position >= limit()) pause()
    else raf = requestAnimationFrame(advance)
  }
  function toggle() {
    if (playing) return pause()
    if (!limit()) return
    if (position >= limit()) seek(0)
    if (hasMovie()) video.play().catch(err => {
      if (err.name !== 'AbortError') { pause(); notify('movieFail') }
    })
    marker = performance.now() - position
    playing = true
    setPlayIcon()
    advance()
  }
  function expand() {
    const wide = monitor.classList.toggle('wide')
    $('full').setAttribute('aria-pressed', wide)
    for (const selector of ['header', '.project', '.desk', '.sheet']) document.querySelector(selector).inert = wide
    $('full').focus({ preventScroll: true })
  }
  $('play').onclick = toggle
  $('prev').onclick = () => step(-1)
  $('next').onclick = () => step(1)
  $('full').onclick = expand
  document.onkeydown = e => {
    if (modal.open || e.ctrlKey || e.altKey || e.metaKey) return
    if (e.key === 'Escape' && monitor.classList.contains('wide')) return expand()
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return
    if (e.code === 'Space' && e.target.tagName !== 'BUTTON') { e.preventDefault(); toggle() }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      step(e.key === 'ArrowLeft' ? -1 : 1)
    }
  }
  function removeVideo(refresh = true) {
    pause()
    if (movie) URL.revokeObjectURL(movie)
    movie = ''
    movieLength = 0
    video.hidden = true
    video.removeAttribute('src')
    video.load()
    if (refresh) render()
  }
  $('movie').onclick = () => movie ? removeVideo() : $('pickMovie').click()
  $('pickMovie').onchange = e => {
    const file = e.target.files[0]
    if (!file) return
    e.target.value = ''
    pause()
    movie = URL.createObjectURL(file)
    video.src = movie
    video.hidden = false
  }
  video.onloadedmetadata = () => {
    if (!movie) return
    if (!Number.isFinite(video.duration)) { removeVideo(); notify('movieFail'); return }
    movieLength = Math.round(video.duration * 1000)
    seek(position < movieLength ? position : 0)
    render()
  }
  video.onerror = () => { if (movie) { removeVideo(); notify('movieFail') } }
  video.onended = () => { updateTime(limit()); pause() }

  function downloadFile(name, text, type) {
    const link = node('a')
    const url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }))
    link.href = url
    link.download = name
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  $('saveProject').onclick = () => {
    try {
      downloadFile(stem() + '.loom.json', Loom.saveProject(state, rows, position), 'application/json')
      notify('projectSaved')
    } catch (err) { notify(err.code === 'projectSize' ? 'projectSize' : 'error') }
  }
  async function openProject(file) {
    if (file.size > Loom.MAX_PROJECT_BYTES) return notify('projectSize')
    let project
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      project = Loom.loadProject(text)
    } catch (err) {
      return notify(err.code === 'projectVersion' ? 'projectVersion' : 'projectInvalid')
    }
    confirmChange(() => {
      install(project, project.playhead, true)
      notify('projectOpened')
    }, true)
    if (modal.open) await new Promise(resolve => modal.addEventListener('close', resolve, { once: true }))
  }
  $('openProject').onclick = () => $('pickProject').click()
  $('pickProject').onchange = e => {
    const file = e.target.files[0]
    e.target.value = ''
    if (file) pending = pending.then(() => openProject(file))
  }
  function select(id, values, initial) {
    const el = node('select')
    el.id = id
    for (const [key, name] of values) el.add(new Option(name, key))
    el.value = initial
    return el
  }
  $('export').onclick = () => {
    dialog('export')
    const format = select('format', [['srt', 'SRT'], ['vtt', 'WebVTT']], state.preferences.format)
    const order = select('order', [['ab', t('ab')], ['ba', t('ba')]], state.preferences.order)
    const options = node('div', 'grid')
    options.append(inputLabel(t('format'), format), inputLabel(t('order'), order))
    const wrap = node('label', 'check')
    const keep = node('input')
    keep.type = 'checkbox'
    keep.id = 'keep'
    keep.checked = state.preferences.keep
    wrap.append(keep, t('keep'))
    const summary = node('p')
    const preview = node('pre')
    const warning = node('p', 'warn')
    warning.setAttribute('role', 'status')
    const useVtt = node('button', '', t('useVtt'))
    useVtt.id = 'useVtt'
    useVtt.onclick = () => {
      format.value = 'vtt'
      refresh()
      format.focus()
    }
    content.append(options, wrap, summary, preview, warning, useVtt)
    let result
    const button = actions('', () => {
      const type = format.value === 'vtt' ? 'text/vtt' : 'application/x-subrip'
      downloadFile(stem() + '.bilingual.' + format.value, result.text, type)
      modal.close()
    })
    function refresh() {
      state.preferences = { format: format.value, order: order.value, keep: keep.checked }
      result = Loom.output(rows, state.preferences)
      const warnings = []
      if (result.ambiguous) warnings.push(t('srtAmbiguous', { n: result.ambiguous }))
      useVtt.hidden = !result.ambiguous
      const omitted = state.b.cues.length - corrected.length
      if (omitted) warnings.push(t('omitted', { n: omitted }))
      for (const [prop, key] of [['skipped', 'skipped'], ['before', 'removed'], ['clipped', 'clipped'], ['overlap', 'overlap']]) {
        if (result[prop]) warnings.push(t(key, { n: result[prop] }))
      }
      if (result.text.length > 4000) warnings.push(t('truncated'))
      summary.textContent = t('summary', { n: result.count })
      warning.textContent = warnings.join(' ')
      warning.hidden = !warnings.length
      preview.textContent = result.count ? result.text.slice(0, 4000) : t('noResult')
      button.textContent = t('download', { ext: format.value.toUpperCase() })
      button.disabled = !result.count
    }
    format.onchange = order.onchange = keep.onchange = refresh
    refresh()
  }

  for (const el of document.querySelectorAll('[data-i]')) icon(el.dataset.i, el)
  translate()
  reset(true)
  new ResizeObserver(drawBackdrop).observe(canvas)
})()
