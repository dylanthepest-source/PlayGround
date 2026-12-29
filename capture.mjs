import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const output = process.env.CAPTURE_DIR
const rawUrl = process.env.CAPTURE_URL
const runtime = join(process.env.HOME || '/home/runner', '.local/share/omgithub-playwright')
const require = createRequire(join(runtime, 'package.json'))
const transient = (message, cause) => Object.assign(new Error(message, cause ? { cause } : undefined), { exitCode: 75 })
const defect = message => Object.assign(new Error(message), { exitCode: 1 })

let url
try {
  url = new URL(rawUrl)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('URL must use HTTP or HTTPS.')
  if (!output) throw new Error('CAPTURE_DIR is required.')
  mkdirSync(output, { recursive: true })
} catch (error) {
  console.error(error.message)
  process.exit(1)
}

let chromium, config
try {
  ;({ chromium } = require('playwright'))
  const configPath = join(runtime, process.platform === 'darwin' ? 'metal.json' : 'linux.json')
  config = require('node:fs').readFileSync(configPath, 'utf8')
  config = JSON.parse(config)
  if (process.platform === 'linux') {
    const display = require('node:fs').readFileSync(join(runtime, 'display'), 'utf8').trim()
    process.env.DISPLAY ||= `:${display}`
  }
} catch (error) {
  console.error(`Browser setup failed: ${error.message}`)
  process.exit(75)
}

let browser
let exitCode = 0
try {
  browser = await chromium.launch({ ...config.browser.launchOptions, timeout: 30000 }).catch(error => { throw transient(`Browser launch failed: ${error.message}`, error) })
  for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 }).catch(error => { throw transient(`Could not create ${name} page: ${error.message}`, error) })
    const pageErrors = []
    page.on('pageerror', error => pageErrors.push(error.message))
    let response
    try {
      response = await page.goto(rawUrl, { waitUntil: 'load', timeout: 45000 })
    } catch (error) {
      throw transient(`Navigation failed for ${name}: ${error.message}`, error)
    }
    if (!response) throw transient(`No document response received for ${name}.`)
    if (response.status() >= 500) throw transient(`Preview returned HTTP ${response.status()} for ${name}.`)
    if (!response.ok()) throw defect(`Preview returned HTTP ${response.status()} for ${name}.`)

    try {
      await page.locator('body').waitFor({ state: 'visible', timeout: 15000 })
      await page.waitForFunction(() => {
        const canvas = document.querySelector('#c')
        if (!canvas || canvas.width < 2 || canvas.height < 2 || !document.querySelector('.hud')) return false
        try {
          const context = canvas.getContext('2d')
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
          let varied = false
          const first = `${pixels[0]},${pixels[1]},${pixels[2]}`
          for (let i = 4; i < pixels.length; i += Math.max(4, Math.floor(pixels.length / 128))) {
            if (`${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}` !== first) { varied = true; break }
          }
          return varied && document.fonts.status === 'loaded'
        } catch { return false }
      }, undefined, { timeout: 15000 })
    } catch (error) {
      if (pageErrors.length) throw defect(`JavaScript rendering error on ${name}: ${pageErrors.join('; ')}`)
      throw defect(`Expected game content did not render on ${name}: ${error.message}`)
    }
    if (pageErrors.length) throw defect(`JavaScript error on ${name}: ${pageErrors.join('; ')}`)

    try {
      await page.screenshot({ path: join(output, `final-${name}.png`), timeout: 30000 })
      console.log(`Captured ${name} (${width}x${height}) at ${join(output, `final-${name}.png`)}`)
    } catch (error) {
      if (error.name === 'TimeoutError' || !browser.isConnected()) throw transient(`Screenshot capture failed for ${name}: ${error.message}`, error)
      throw defect(`Screenshot capture failed for ${name}: ${error.message}`)
    } finally {
      await page.close().catch(() => {})
    }
  }
} catch (error) {
  console.error(error.message || error)
  exitCode = error.exitCode || 1
} finally {
  if (browser) {
    try { await browser.close() }
    catch (error) {
      console.error(`Browser cleanup failed: ${error.message}`)
      if (!exitCode) exitCode = 75
    }
  }
}
process.exitCode = exitCode
