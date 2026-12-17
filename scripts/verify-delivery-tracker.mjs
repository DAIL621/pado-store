import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';

const exports = {};
const source = fs.readFileSync('lib/shipping/delivery-tracker.ts', 'utf8');
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports, fetch, AbortSignal, URL, Date });
const { verifiedDeliveryTime: verify, DeliveryTracker } = exports;
const now = Date.parse('2026-12-17T12:00:00Z');
const shipped = '2026-12-16T05:00:00Z';
const evidence = { trackingNumber: '602108551896', lastEvent: { status: { code: 'DELIVERED' }, time: '2026-12-17T11:00:00Z' } };
assert.equal(verify(evidence, '6021-0855-1896', shipped, now), '2026-12-17T11:00:00.000Z');
assert.equal(verify(evidence, '000000000000', shipped, now), null);
assert.equal(verify(null, '602108551896', shipped, now), null);
assert.equal(verify(evidence, '602108551896', null, now), null);
for (const code of ['OUT_FOR_DELIVERY', 'IN_TRANSIT', 'UNKNOWN', 'EXCEPTION', 'ATTEMPT_FAIL']) {
  assert.equal(verify({ ...evidence, lastEvent: { ...evidence.lastEvent, status: { code } } }, '602108551896', shipped, now), null);
}
for (const time of [null, 'invalid', '2020-01-01', '2099-01-01']) {
  assert.equal(verify({ ...evidence, lastEvent: { ...evidence.lastEvent, time } }, '602108551896', shipped, now), null);
}
assert.throws(() => new DeliveryTracker('', ''));
let calls = 0;
const client = new DeliveryTracker('test', 'test', async (url, options) => {
  calls++;
  assert.equal(url, 'https://apis.tracker.delivery/graphql');
  assert.equal(JSON.parse(options.body).variables.trackingNumber, '602108551896');
  return new Response(JSON.stringify({ data: { track: evidence } }));
});
assert.equal((await client.track('test-carrier', '6021-0855-1896')).lastEvent.status.code, 'DELIVERED');
assert.equal(calls, 1);
await assert.rejects(() => new DeliveryTracker('test', 'test', async () => new Response(JSON.stringify({ errors: [{}], data: { track: evidence } }))).track('test', '602108551896'));
await assert.rejects(() => new DeliveryTracker('test', 'test', async () => new Response('', { status: 429 })).track('test', '602108551896'));
console.log('PASS: delivery evidence validation, normalized request, missing credentials, API errors (no live requests or order writes)');
