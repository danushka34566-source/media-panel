import { act, fireEvent, render } from '@testing-library/react';
import IdleSessionLogout from '@/auth/IdleSessionLogout';
import { leaveExpiredWebSession } from '@/auth/web-session-document';
import * as policy from '@/auth/web-session-policy';
jest.mock('../src/auth/web-session-policy', () => ({ ...jest.requireActual('../src/auth/web-session-policy'),
  isWebUserActivity: jest.fn((event: Event) => event.isTrusted),
}));
jest.mock('../src/app/AppState', () => ({ useAppState: () => ({ isUserSignedIn: true, userId: 'alice' }) }));
jest.mock('../src/app/path', () => ({ PATH_SIGN_IN: '/sign-in' }));
jest.mock('../src/auth/web-session-document', () => ({ leaveExpiredWebSession: jest.fn() }));
const base = Date.parse('2026-01-01T00:00:00Z');
const id = '00000000-0000-4000-8000-000000000001';
let lastActivity: number, expires: number, minutes: number, desktop: boolean;
let fetchMock: jest.SpyInstance;
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const state = () => ({ id, createdAt: base, lastActivityAt: lastActivity,
  expiresAt: expires, idleTimeoutMinutes: minutes, serverNow: Date.now() });
const postCount = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST').length;
beforeEach(() => {
  jest.useFakeTimers(); jest.setSystemTime(base); localStorage.clear();
  lastActivity = base; expires = base+3*86400_000; minutes=15; desktop=false;
  jest.mocked(policy.isWebUserActivity).mockImplementation(event => event.isTrusted);
  Object.defineProperty(document,'hidden',{ configurable:true,value:false });
  jest.mocked(leaveExpiredWebSession).mockReset();
  fetchMock = jest.spyOn(globalThis,'fetch').mockImplementation(async (_url, init) => {
    if (desktop) return { ok:true,status:200,json:async()=>({kind:'desktop'}) } as Response;
    if (Date.now() >= Math.min(expires,minutes===0?Infinity:lastActivity+minutes*60_000))
      return { ok:false,status:401,json:async()=>({}) } as Response;
    if (init?.method==='POST') {
      const input=JSON.parse(String(init.body)); lastActivity=Math.max(lastActivity,Date.now()-input.elapsedMs);
    }
    return { ok:true,status:200,json:async()=>({kind:'web',session:state()}) } as Response;
  });
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

it('retains the original inactivity deadline across page remounts and browser reopening', async () => {
  const first=render(<IdleSessionLogout />); await settle();
  await advance(14*60_000); first.unmount();
  const second=render(<IdleSessionLogout />); await settle();
  expect(postCount()).toBe(0); expect(localStorage.length).toBe(0);
  await advance(60_000);
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1); second.unmount();
});
it('expires immediately on return from a suspended page without crediting focus as activity', async () => {
  const view=render(<IdleSessionLogout />); await settle();
  Object.defineProperty(document,'hidden',{ configurable:true,value:true }); fireEvent(document,new Event('visibilitychange'));
  jest.setSystemTime(base+16*60_000);
  Object.defineProperty(document,'hidden',{ configurable:true,value:false }); fireEvent(document,new Event('visibilitychange'));
  await settle();
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1); expect(postCount()).toBe(0); view.unmount();
});
it('conceals a known expired page immediately even when its next network check would hang', async () => {
  const view=render(<IdleSessionLogout />); await settle();
  fetchMock.mockImplementationOnce(()=>new Promise(()=>{}));
  jest.setSystemTime(base+16*60_000); fireEvent(window,new Event('focus'));
  expect(leaveExpiredWebSession).toHaveBeenCalledWith(window.location.href);
  view.unmount();
});
it('does not let an in-flight session request delay the inactivity deadline', async () => {
  const view=render(<IdleSessionLogout />); await settle();
  await advance(14*60_000+59_000);
  fetchMock.mockImplementationOnce(()=>new Promise(()=>{}));
  fireEvent(window,new Event('focus')); await settle();
  expect(leaveExpiredWebSession).not.toHaveBeenCalled();
  await advance(1000);
  expect(leaveExpiredWebSession).toHaveBeenCalledWith(window.location.href);
  view.unmount();
});
it('ignores synthetic activity and batches genuine input without renewing on polling', async () => {
  const view=render(<IdleSessionLogout />); await settle();
  fireEvent.wheel(window); await settle(); expect(postCount()).toBe(0);
  jest.mocked(policy.isWebUserActivity).mockReturnValue(true);
  fireEvent.wheel(window); await settle(); expect(postCount()).toBe(1);
  for (let index=0;index<20;index++) { await advance(100); fireEvent.wheel(window); }
  expect(postCount()).toBe(1);
  await advance(13_000); expect(postCount()).toBe(2);
  await advance(60_000); expect(postCount()).toBe(2);
  expect(lastActivity).toBe(base+2000); view.unmount();
});
it('does not renew from hidden-page input and respects the absolute deadline during activity', async () => {
  expires=base+60_000;
  jest.mocked(policy.isWebUserActivity).mockReturnValue(true);
  const view=render(<IdleSessionLogout />); await settle();
  for(let index=0;index<5;index++){await advance(10_000);fireEvent.keyDown(window,{key:'a'});await settle();}
  Object.defineProperty(document,'hidden',{configurable:true,value:true});
  const prior=postCount(); fireEvent.wheel(window); await settle(); expect(postCount()).toBe(prior);
  await advance(10_000); expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1); view.unmount();
});
it('honors recent activity from another tab while keeping sessions and accounts separate', async () => {
  const view=render(<IdleSessionLogout />); await settle();
  await advance(14*60_000); lastActivity=Date.now();
  localStorage.setItem(`media-panel:web-session-activity:${id}`,String(lastActivity));
  await advance(2*60_000); expect(leaveExpiredWebSession).not.toHaveBeenCalled();
  localStorage.setItem('media-panel:web-session-activity:other-session',String(base+99*86400_000));
  await advance(13*60_000); expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1); view.unmount();
});
it('works with blocked local storage and enforces a shortened preference on an existing tab', async () => {
  jest.spyOn(Storage.prototype,'getItem').mockImplementation(()=>{throw new Error('blocked');});
  jest.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('blocked');});
  const view=render(<IdleSessionLogout />); await settle();
  await advance(6*60_000); minutes=5; fireEvent(window,new Event(policy.WEB_SESSION_POLICY_CHANGED));
  await settle(); expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1); view.unmount();
});
it('leaves the expired document without waiting for another server write', async () => {
  minutes=5;
  const view=render(<IdleSessionLogout />); await settle(); await advance(5*60_000);
  expect(leaveExpiredWebSession).toHaveBeenCalledWith(window.location.href);
  await advance(15_000); expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1);
  expect(postCount()).toBe(0); view.unmount();
});
it('leaves desktop sessions to the native app policy', async () => {
  desktop=true; const view=render(<IdleSessionLogout />); await settle();
  await advance(4*86400_000); fireEvent.wheel(window); await settle();
  expect(leaveExpiredWebSession).not.toHaveBeenCalled(); expect(postCount()).toBe(0);
  expect(fetchMock).toHaveBeenCalledTimes(1); view.unmount();
});
it('keeps a disabled inactivity session through long idle periods but still enforces its absolute expiry', async () => {
  minutes=0;
  const view=render(<IdleSessionLogout />); await settle();
  jest.setSystemTime(base+2*86400_000); fireEvent(window,new Event('focus')); await settle();
  expect(leaveExpiredWebSession).not.toHaveBeenCalled(); expect(postCount()).toBe(0);
  jest.setSystemTime(expires); fireEvent(window,new Event('focus')); await settle();
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1); view.unmount();
});
it('does not mistake a temporary session-check failure for a logout', async () => {
  const view=render(<IdleSessionLogout />); await settle(); fetchMock.mockRejectedValueOnce(new Error('offline'));
  await advance(30_000); expect(leaveExpiredWebSession).not.toHaveBeenCalled();
  await advance(15_000); expect(leaveExpiredWebSession).not.toHaveBeenCalled(); expect(lastActivity).toBe(base); view.unmount();
});
