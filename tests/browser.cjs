'use strict'

// Optional UI acceptance check. The editor itself does not need Playwright.
const { chromium } = require('playwright')
const { readFile } = require('node:fs/promises')
const { resolve } = require('node:path')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const loom = require('../loom.js')

async function smoke() {
  const browser = await chromium.launch({ channel: process.env.LOOM_BROWSER || undefined })
  try {
    const context = await browser.newContext({ locale: 'en-US', offline: true })
    const page = await context.newPage()
    const failures = []
    page.on('pageerror', error => failures.push(error.message))
    page.on('request', request => { if (/^https?:/.test(request.url())) failures.push(request.url()) })
    page.on('console', msg => { if (msg.type() === 'error') failures.push(msg.text()) })
    page.setDefaultTimeout(5000)
    const $ = selector => page.locator(selector)
    const click = selector => $(selector).click()
    const count = async (selector, expected) => assert.equal(await $(selector).innerText(), String(expected))
    async function download(filename, trigger = '#accept') {
      const ready = page.waitForEvent('download')
      await click(trigger)
      const result = await ready
      assert.equal(result.suggestedFilename(), filename)
      return readFile(await result.path(), 'utf8')
    }

    await page.goto(pathToFileURL(resolve(__dirname, '../index.html')).href)
    await count('#numReview', 5)
    await click('#anchors')
    await $('#before1').fill('00:00:00.400')
    await click('#accept')
    assert.equal(await $('.warn').count(), 1)
    await $('.choose').nth(2).click()
    await $('.chooser input').fill('16')
    await click('.anchor-choice')
    await click('#accept')
    await count('#numReview', 2)
    await count('#numAll', 15)
    await count('#numJoins', 3)
    await click('[data-filter=review]')
    assert.equal(await $('.row').count(), 2)
    await click('#row4 .missing')
    await $('#editb').fill('Foghorn')
    await click('#accept')
    assert.equal(await $('.row').count(), 1)
    await click('#less')
    assert.equal(await $('#dialogTitle').innerText(), 'Recalculate the cue sheet?')
    await click('#close')
    assert.equal(await $('#offset').inputValue(), '0')
    await click('#export')
    await $('#order').selectOption('ba')
    await $('#format').selectOption('vtt')
    await $('#keep').uncheck()
    const vtt = await download('last-ferry.en.bilingual.vtt')
    assert.equal(loom.parse(vtt).length, 14)
    assert.match(vtt, /Foghorn\n\[ship horn\]/)

    const saved = await download('last-ferry.en.loom.json', '#saveProject')
    assert.match(await $('#notice').innerText(), /before sharing/)
    await page.reload()
    await count('#numReview', 5)
    async function openProject(text) {
      const chooser = page.waitForEvent('filechooser')
      await click('#openProject')
      await (await chooser).setFiles({
        name: 'work.loom.json', mimeType: 'application/json', buffer: Buffer.from(text)
      })
    }
    await openProject(saved)
    await page.waitForFunction(() => document.querySelector('#numReview').innerText === '1')
    assert.equal(await $('#row4 .b').innerText(), 'Foghorn')
    assert.equal(await $('#rate').innerText(), '98.04%')
    await click('#export')
    assert.equal(await $('#format').inputValue(), 'vtt')
    assert.equal(await $('#order').inputValue(), 'ba')
    assert.equal(await $('#keep').isChecked(), false)
    assert.equal(await download('last-ferry.en.bilingual.vtt'), vtt)

    const invalid = JSON.parse(saved)
    invalid.edits[0].id = 'missing-row'
    await openProject(JSON.stringify(invalid))
    await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('unchanged'))
    assert.equal(await $('dialog[open]').count(), 0)
    assert.equal(await download('last-ferry.en.loom.json', '#saveProject'), saved)
    await openProject(saved)
    await $('#accept').waitFor()
    await click('#close')
    assert.equal(await $('#row4 .b').innerText(), 'Foghorn')

    await click('#new')
    await click('#accept')
    await count('#numAll', 0)
    await click('#sample')
    await $('#openA').setInputFiles({
      name: 'test.srt', mimeType: 'text/plain', buffer: Buffer.from('1\n00:00:01,000 --> 00:00:04,000\nHello!')
    })
    await page.waitForFunction(() => document.getElementById('nameA').innerText === 'test.srt')
    await count('#numAll', 1)
    await $('#openB').setInputFiles({
      name: 'test.vtt', mimeType: 'text/vtt', buffer: Buffer.from('WEBVTT\n\n00:03.000 --> 00:06.000\nBonjour!')
    })
    await page.waitForFunction(() => document.getElementById('nameB').innerText === 'test.vtt')
    await count('#numReview', 2)
    await $('#offset').fill('-2000')
    await $('#offset').press('Enter')
    await count('#numReview', 0)
    await click('#play')
    await page.waitForFunction(() => +document.querySelector('#timeline').getAttribute('aria-valuenow') > 1100)
    await click('#play')
    await click('#full')
    await page.keyboard.press('Escape')
    await click('#export')
    const srt = await download('test.bilingual.srt')
    assert.equal(srt, '1\r\n00:00:01,000 --> 00:00:04,000\r\nHello!\r\nBonjour!\r\n')

    const project = await download('test.loom.json', '#saveProject')
    await page.reload()
    await openProject(project)
    await page.waitForFunction(() => document.querySelector('#offset').value === '-2000')
    assert.equal(await $('#nameA').innerText(), 'test.srt')
    assert.equal(await $('#nameB').innerText(), 'test.vtt')
    await click('#export')
    assert.equal(await download('test.bilingual.srt'), srt)

    for (const locale of ['en', 'zh-CN']) {
      if (locale === 'zh-CN') await click('#lang')
      assert.equal(await $('html').getAttribute('lang'), locale)
      for (const width of [320, 390, 768, 900, 1440]) {
        await page.setViewportSize({ width, height: 820 })
        const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
        assert.ok(fits, locale + ' overflow at ' + width + ' px')
      }
    }
    assert.deepEqual(failures, [])
    console.log('Offline editor passed sync, review, playback, local project restore, invalid file recovery, both languages and identical exports.')
  } finally {
    await browser.close()
  }
}

smoke().catch(error => { console.error(error); process.exitCode = 1 })
