// The Browser action, used as a project does: from a script outside its folder.
import { createRequire } from 'node:module'

const { chromium } = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch()
const page = await browser.newPage()
await page.setContent('<h1>It works</h1>')
const text = await page.locator('h1').innerText()
await browser.close()
if (text !== 'It works') throw new Error(`Read: ${text}`)
console.log('Browser action: OK')
