import { realpath } from 'node:fs/promises'
import { basename, dirname, resolve, relative, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

// Local HTML and its sibling assets get a page-scoped origin. No listening
// file server, no Chromium file: permissions, and no access outside the root.
export const fixtureOrigin = 'http://magpie.test'
export async function openFile(page, input, options, query = '') {
  const file = /^file:/i.test(input) ? fileURLToPath(input) : input
  const path = await realpath(file)
  const root = dirname(path)
  const pattern = fixtureOrigin + '/**'
  await page.unroute(pattern)
  await page.route(pattern, async route => {
    try {
      const request = route.request()
      if (!['GET', 'HEAD'].includes(request.method())) throw Error()
      const name = decodeURIComponent(new URL(request.url()).pathname.slice(1))
      const asset = await realpath(resolve(root, name))
      const local = relative(root, asset)
      if (isAbsolute(local) || local.startsWith('..')) throw Error()
      await route.fulfill({ path: asset })
    } catch {
      await route.fulfill({ status: 404, body: '' }).catch(() => {})
    }
  })
  const url = new URL('/' + encodeURIComponent(basename(path)), fixtureOrigin)
  url.search = query
  return page.goto(url.href, options)
}
