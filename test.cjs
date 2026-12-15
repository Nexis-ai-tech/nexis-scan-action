const test = require('node:test')
const assert = require('node:assert/strict')
const { scan } = require('./index.cjs')
const host = 'nexis-ai.tech'
const id = '12345678-1234-1234-1234-123456789012'
const result = { domain: host, score: 0, scanned_at: '2026-12-15T00:00:00Z' }
const reply = (status, fields) => new Response(JSON.stringify({ ok:true, id, ...fields }), { status })
const done = (fields = {}) => reply(200, { status:'done', result, ...fields })

test('reject unsafe or placeholder inputs before sending', async () => {
  let calls = 0
  for (const value of ['', 'localhost','10.0.0.1','a.local','example.com','a.internal','https://a.com','a.com/a','a.com?q','a.com:443','a@b.com','a.com\n','a.com#x','a..com']) {
    assert.equal((await scan(value, () => calls++)).status, 'invalid')
  }
  assert.equal(calls, 0)
})
test('cached zero is a valid result', async () => {
  assert.deepEqual(await scan(host, () => done({cached:true})), {
    status:'done', score:0, cached:true, scanned_at:'2026-12-15T00:00:00.000Z'
  })
})
test('one POST, fixed origin, no redirect, bounded polling', async () => {
  const calls = [], waits = []
  const out = await scan(host, (url, opts) => {
    calls.push([url, opts.method, opts.body, opts.redirect])
    return calls.length === 1 ? reply(202,{status:'queued', retry_after:7, poll:'https://example.org'}) : done()
  }, ms => waits.push(ms))
  const base = 'https://agents.nexis-ai.tech/v1/scan'
  assert.deepEqual(calls, [[base,'POST',JSON.stringify({domain:host}),'error'],[base+'/'+id,'GET',undefined,'error']])
  assert.deepEqual(waits,[7000])
  assert.equal(out.status,'done')
})
test('never retry a limit or interpolate untrusted data', async () => {
  for (const [response, expected] of [
    [reply(429,{}),'limited'],[reply(503,{}),'unavailable'],
    [done({result:{...result,blocked:true}}),'blocked'],
    [done({result:{...result,score:null}}),'unavailable'],
    [done({result:{...result,domain:'other.org'}}),'unavailable'],
    [done({result:{...result,score:'1\\n::error::'}}),'unavailable'],
    [reply(202,{status:'queued',id:'../other'}),'unavailable'],
    [reply(202,{status:'queued',retry_after:300}),'pending']
  ]) {
    let count = 0
    assert.equal((await scan(host, () => { count++; return response })).status,expected)
    assert.equal(count,1)
  }
})
test('stop after twelve polls', async () => {
  let count = 0
  const out = await scan(host, () => { count++; return reply(202,{status:'running'}) }, () => {})
  assert.equal(count,13)
  assert.equal(out.status,'pending')
})

test('compare only fresh matching measurements after deployment', () => {
  const {compare} = require('./index.cjs')
  const before = {...result,rubric:3}
  const after = {...before,status:'done',score:85,scanned_at:'2026-12-17T00:00:00Z'}
  const check = (a={}, b={}, release='2026-12-16T00:00:00Z') =>
    compare(host,{...after,...a},JSON.stringify({...before,...b}),release,Date.parse('2026-12-18T00:00:00Z'))
  assert.deepEqual(check(),{comparison:'compared',delta:85})
  for (const args of [[{cached:true}],[{}, {domain:'other.org'}],[{rubric:2}],[{rubric:undefined}],
    [{status:'blocked'}],[{}, {score:null}],[{}, {}, after.scanned_at],[{}, {scanned_at:after.scanned_at}]])
    assert.equal(check(...args).delta,undefined)
})
test('rubric is numeric and safe for runner outputs', async () => {
  assert.equal((await scan(host, () => done({rubric:3}))).rubric,3)
  assert.equal((await scan(host, () => done({rubric:'3\nscore=99'}))).rubric,undefined)
})
