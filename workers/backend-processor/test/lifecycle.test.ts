import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ProcessorLifecycle } from '../src/lifecycle.js';
test('idle processor stops after a minute and activity extends the idle window', () => {
  const life = new ProcessorLifecycle(345 * 60_000, 60_000, 0);
  assert.equal(life.shouldExit(false, 59_999), false);
  life.activity(50_000);
  assert.equal(life.shouldExit(false, 60_000), false);
  assert.equal(life.shouldExit(false, 110_000), true);
  assert.equal(life.shouldExit(true, 110_000), false);
});
test('stops claiming before the ceiling and interrupts unfinished work at the ceiling', () => {
  const life = new ProcessorLifecycle(345 * 60_000, 60_000, 0);
  assert.equal(life.canClaim(339 * 60_000), true);
  assert.equal(life.canClaim(340 * 60_000), false);
  assert.equal(life.shouldExit(true, 344 * 60_000), false);
  assert.equal(life.shouldExit(true, 345 * 60_000), true);
});
test('invalid timing cannot bypass the six-hour bound', () => {
  assert.throws(() => new ProcessorLifecycle(Infinity, 60_000));
  assert.throws(() => new ProcessorLifecycle(360 * 60_000, 60_000));
  assert.throws(() => new ProcessorLifecycle(345 * 60_000, 0));
});
