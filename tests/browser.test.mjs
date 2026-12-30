// The Browser action, used as a project does: from a script outside its folder.
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')
const browser = await chromium.launch()
const page = await (await browser.newContext()).newPage()
await page.setContent('<h1>It works</h1><button></button>')
const text = await page.locator('h1').innerText()
const { violations } = await new AxeBuilder({ page }).withRules('button-name').analyze()
await browser.close()
if (text !== 'It works') throw new Error(`Read: ${text}`)
if (violations.length !== 1) throw new Error('The button without a name was not found')
console.log('Browser action: OK')
