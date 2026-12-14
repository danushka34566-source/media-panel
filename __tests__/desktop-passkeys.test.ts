/** @jest-environment node */
import { EventEmitter } from 'node:events';

const { installPasskeySelector } = require('../desktop/passkeys.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture() {
  const session = new EventEmitter();
  const frame = { url: 'https://panel.example/sign-in' };
  const details = { frame, relyingPartyId: 'panel.example', accounts: [{ credentialId: 'key-one', name: 'one@example.test' }] };
  const window = {};
  let context: { origin: string; window: object } | undefined = { origin: 'https://panel.example', window };
  const getContext = () => context;
  const chooseAccount = jest.fn(async () => 'key-two');
  installPasskeySelector(session, { getContext, chooseAccount });
  const complete = jest.fn();
  const request = () => session.emit('select-webauthn-account', {}, details, complete);
  return { session, details, chooseAccount, complete, request, getContext, setContext: (next: typeof context) => { context = next; } };
}

it('completes a single discoverable credential and installs one listener per session', async () => {
  const f = fixture();
  installPasskeySelector(f.session, { getContext: f.getContext, chooseAccount: f.chooseAccount });
  f.request();await tick();
  expect(f.session.listenerCount('select-webauthn-account')).toBe(1);
  expect(f.complete).toHaveBeenCalledTimes(1);
  expect(f.complete).toHaveBeenCalledWith('key-one');
  expect(f.chooseAccount).not.toHaveBeenCalled();
});

it('lets the user select between accounts and rejects an unlisted choice', async () => {
  const f = fixture();
  f.details.accounts.push({ credentialId: 'key-two', name: 'two@example.test' });
  f.request();await tick();
  expect(f.complete).toHaveBeenLastCalledWith('key-two');
  f.chooseAccount.mockResolvedValue('unlisted');
  f.request();await tick();
  expect(f.complete).toHaveBeenLastCalledWith(undefined);
});

it.each(['missing context','wrong origin','wrong relying party','missing frame','empty accounts'])('cancels %s exactly once', async reason => {
  const f = fixture();
  if (reason === 'missing context') f.setContext(undefined);
  if (reason === 'wrong origin') f.details.frame.url = 'https://another.example/sign-in';
  if (reason === 'wrong relying party') f.details.relyingPartyId = 'another.example';
  if (reason === 'missing frame') (f.details as any).frame = null;
  if (reason === 'empty accounts') f.details.accounts = [];
  f.request();await tick();
  expect(f.complete).toHaveBeenCalledTimes(1);
  expect(f.complete).toHaveBeenCalledWith(undefined);
});

it.each(['cancel','failure','locked','navigation'])('settles a pending selection after %s', async reason => {
  const f = fixture();
  f.details.accounts.push({ credentialId: 'key-two', name: 'two@example.test' });
  f.chooseAccount.mockImplementation(async () => {
    if (reason === 'failure') throw new Error('fixture failure');
    if (reason === 'locked') f.setContext(undefined);
    if (reason === 'navigation') f.details.frame.url = 'https://panel.example/';
    return reason === 'cancel' ? undefined as any : 'key-two';
  });
  f.request();await tick();
  expect(f.complete).toHaveBeenCalledTimes(1);
  expect(f.complete).toHaveBeenCalledWith(undefined);
});
