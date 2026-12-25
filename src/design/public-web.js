// Browser traffic has no direct route. Relay each HTTP request, including each
// redirect, through Node. Its CA store includes the managed workspace proxy.
import http from 'node:http'
import https from 'node:https'
import dns from 'node:dns'
import { BlockList, isIP } from 'node:net'
import { createGunzip, createInflate, createBrotliDecompress } from 'node:zlib'

const excluded = new BlockList()
for (const [address, length] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) excluded.addSubnet(address, length)
const global6 = new BlockList()
global6.addSubnet('2000::', 3, 'ipv6')
for (const [address, length] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  excluded.addSubnet(address, length, 'ipv6')
}
const publicIP = ip => isIP(ip) === 4 ? !excluded.check(ip)
  : global6.check(ip, 'ipv6') && !excluded.check(ip, 'ipv6')

const denied = 'Use a public web address on the default HTTP or HTTPS port.'
export function webHost(url) {
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  const privateHost = isIP(host) ? !publicIP(host) : !host.includes('.') || /\.(localhost|local|internal|home\.arpa)$/.test(host)
  if (privateHost || url.username || url.password || url.port || !/^https?:$/.test(url.protocol)) throw Error(denied)
  return host
}

async function resolveHost(host) {
  if (isIP(host)) return [{ address: host, family: isIP(host) }]
  // Separate lookups also avoid a seconds-long dual-stack resolver fallback
  // observed on cloud instances. Both families must be public.
  const addresses = (await Promise.all([4, 6].map(family =>
    dns.promises.lookup(host, { family, all: true }).catch(error => {
      if (error.code === 'ENOTFOUND') return []
      throw error
    })))).flat()
  if (!addresses.length || !addresses.every(({ address }) => publicIP(address))) throw Error(denied)
  return addresses
}

const decoders = { gzip: createGunzip, deflate: createInflate, br: createBrotliDecompress }
const limit = 10 * 1024 * 1024
const deadEnd = { server: 'http://127.0.0.1:1', bypass: '<-loopback>' }
export const guardedContext = { proxy: deadEnd, serviceWorkers: 'block', acceptDownloads: false }

export async function publicWeb(cdp, target, signal) {
  // Node's environment proxy support keeps HTTPS certificate verification and
  // the user's NO_PROXY list intact. Refuse to silently bypass an older proxy.
  if (!http.setGlobalProxyFromEnv && ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'].some(k => process.env[k])) {
    throw Error('Environment proxies need Node 22.21+ or 24.5+.')
  }
  const names = new Map()
  const resolve = host => {
    if (!names.has(host)) names.set(host, resolveHost(host))
    return names.get(host)
  }
  await resolve(webHost(target))
  const options = { proxyEnv: process.env, keepAlive: true, maxTotalSockets: 24, maxSockets: 8 }
  const agents = { 'http:': new http.Agent(options), 'https:': new https.Agent(options) }
  signal.addEventListener('abort', () => Object.values(agents).forEach(agent => agent.destroy()), { once: true })
  let count = 0, bytes = 0
  async function read({ url: address, method, headers }) {
    if (++count > 220 || bytes > 4 * limit || !['GET', 'HEAD', 'OPTIONS'].includes(method)) throw Error('Blocked request')
    const url = new URL(address), host = webHost(url), addresses = await resolve(host)
    // A direct connection may only use the already checked DNS result. An
    // environment proxy resolves independently and applies its own policy.
    const lookup = (h, opts, done) => {
      if (h !== url.hostname) return dns.lookup(h, opts, done)
      if (opts.all) done(null, addresses)
      else done(null, addresses[0].address, addresses[0].family)
    }
    const forwarded = Object.fromEntries(Object.entries(headers).filter(([k]) =>
      /^(accept|accept-language|user-agent|referer|origin|sec-fetch-\w+|access-control-request-\w+)$/i.test(k)))
    const transport = url.protocol === 'https:' ? https : http
    const res = await new Promise((accept, reject) => {
      const req = transport.request(url, { agent: agents[url.protocol], method, headers: forwarded, lookup, signal }, accept)
      req.on('error', reject)
      req.setTimeout(9500, () => req.destroy(Error('Server did not respond.')))
      req.end()
    })
    // Chromium expects decoded bytes when fulfilling a paused request.
    const encoding = res.headers['content-encoding']
    const unzip = Object.hasOwn(decoders, encoding) && decoders[encoding]()
    if (unzip) res.on('error', e => unzip.destroy(e)).pipe(unzip)
    const parts = []
    let size = 0
    try {
      for await (const chunk of unzip || res) {
        size += chunk.length
        bytes += chunk.length
        if (size > limit || bytes > 4 * limit) throw Error('Response too large.')
        parts.push(chunk)
      }
    } finally {
      res.destroy()
    }
    const responseHeaders = Object.entries(res.headers)
      .filter(([name]) => !/^(transfer-encoding|content-encoding|content-length|connection|set-cookie|alt-svc)$/.test(name))
      .map(([name, value]) => ({ name, value: String(value) }))
    return { responseCode: res.statusCode, responseHeaders, body: Buffer.concat(parts, size).toString('base64') }
  }

  // Unlike Playwright route(), Fetch pauses again on an HTTP redirect.
  cdp.on('Fetch.requestPaused', async ({ requestId, request, resourceType }) => {
    try {
      if (['Media', 'EventSource', 'Ping', 'WebSocket'].includes(resourceType)) throw Error('Skipped stream')
      const response = await read(request)
      await cdp.send('Fetch.fulfillRequest', { requestId, ...response })
    } catch {
      await cdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {})
    }
  })
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: 'http://*' }, { urlPattern: 'https://*' }] })
}
