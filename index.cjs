'use strict'
const { appendFileSync } = require('node:fs')
const { setTimeout: wait } = require('node:timers/promises')
const endpoint = 'https://agents.nexis-ai.tech/v1/scan'
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

function valid(host) {
  return host.length <= 253 && /^[a-z0-9.-]+$/.test(host) &&
    host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) &&
    /\.[a-z]{2,63}$/.test(host) &&
    !/(^|\.)(localhost|internal|invalid|test|local|example|home|lan|corp|onion|arpa|example\.(com|org|net))$/.test(host)
}

async function scan(host, request = fetch, sleep = wait) {
  if (!valid(host)) return { status: 'invalid' }
  let id
  const deadline = Date.now() + 90000
  try {
    for (let n = 0; n <= 12; n++) {
      const remaining = deadline - Date.now()
      if (remaining <= 0) return { status: 'pending' }
      const res = await request(id ? endpoint + '/' + id : endpoint, {
        method: id ? 'GET' : 'POST', redirect: 'error', credentials: 'omit',
        headers: { 'User-Agent': 'NexisScanAction/1.0', 'Content-Type': 'application/json' },
        body: id ? undefined : JSON.stringify({ domain: host }),
        signal: AbortSignal.timeout(Math.min(remaining, 12000))
      })
      if (res.status === 429) return { status: 'limited' }
      if (![200, 202].includes(res.status)) break
      const data = await res.json()
      if (data.ok !== true || (id && data.id !== id)) break
      if (res.status === 202) {
        if (!['queued','running'].includes(data.status) || typeof data.id !== 'string' || !uuid.test(data.id)) break
        id = data.id
        const delay = Math.max(5, Number(data.retry_after ?? 5)) * 1000
        if (n === 12 || !Number.isFinite(delay) || Date.now() + delay >= deadline) return { status: 'pending' }
        await sleep(delay)
        continue
      }
      const r = data.result
      if (data.status !== 'done' || !r || r.domain?.replace(/^www\./, '') !== host.replace(/^www\./, '')) break
      if (r.blocked) return { status: 'blocked' }
      if (!Number.isFinite(r.score) || r.score < 0 || r.score > 100 || typeof r.scanned_at !== 'string') break
      return { status: 'done', ...(Number.isSafeInteger(data.rubric) && data.rubric > 0 ? {rubric:data.rubric} : {}), score: r.score, scanned_at: new Date(r.scanned_at).toISOString(), cached: data.cached === true }
    }
  } catch { /* Never copy response text or request errors into runner commands. */ }
  return { status: 'unavailable' }
}

function compare(host, result, baseline, deployed, now = Date.now()) {
  if (result.status !== 'done') return {comparison:'unmeasured'}
  const current = Date.parse(result.scanned_at)
  const release = deployed ? Date.parse(deployed) : null
  if (result.cached || !Number.isFinite(current) || current > now ||
      (deployed && (!Number.isFinite(release) || current <= release))) return {comparison:'unverified'}
  if (!baseline) return {comparison:'no_baseline'}
  let before
  try { before = JSON.parse(baseline) } catch { return {comparison:'invalid_baseline'} }
  if (!before || before.domain !== host || !Number.isSafeInteger(result.rubric) || before.rubric !== result.rubric ||
      !Number.isFinite(before.score) || before.score < 0 || before.score > 100 ||
      typeof before.scanned_at !== 'string' || !(Date.parse(before.scanned_at) < (release ?? current)))
    return {comparison:'incomparable'}
  return {comparison:'compared', delta:result.score-before.score}
}

async function main(env) {
  const host = (env.INPUT_DOMAIN || '').toLowerCase()
  const result = await scan(host)
  Object.assign(result, compare(host, result, env.INPUT_BASELINE, env.INPUT_DEPLOYED_AT))
  const { status, score, scanned_at, cached } = result
  let details = status === 'done'
    ? host + ' scored **' + score + '/100** at ' + scanned_at +
      (cached ? '. Cached for up to 24 hours. This may predate deployment.' : '. Check the scan time against deployment.')
    : 'No score. ' + ({
        invalid: 'Set domain to an authorized public hostname only.',
        limited: 'Free quota reached.', blocked: 'The site declined the scan.',
        pending: 'Still pending at the polling limit.', unavailable: 'Scan unavailable.'
      })[status]
  if (status === 'done') {
    details += result.comparison === 'compared' ? ' Change since baseline: **' + (result.delta > 0 ? '+' : '') + result.delta + ' points**.' : ' Comparison: ' + result.comparison + '.'
    if (result.rubric) result.baseline = JSON.stringify({domain:host, score, scanned_at, rubric:result.rubric})
  }
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT,
    Object.entries(result).map(([k,v]) => k + '=' + v + '\n').join(''))
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, '### Nexis AI readiness\n\n' + details + '\n')
  console.log((status === 'done' ? '' : '::warning::') + details)
}

module.exports = { scan, main, compare }
if (require.main === module) main(process.env).catch(() => {
  console.error('Could not write Nexis Scan outputs.')
  process.exitCode = 1
})
