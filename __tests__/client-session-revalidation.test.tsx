import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import AppStateProvider from '@/app/AppStateProvider';
import { useAppState } from '@/app/AppState';
import SignInOrUploadClient from '@/admin/SignInOrUploadClient';
import type { Session } from 'next-auth';
import { usePersonalFavoriteIds } from '@/auth/usePersonalFavorite';

jest.mock('../src/app/media-navigation-animation', () => ({createMediaNavigationAnimation:()=>({set:jest.fn()})}));
jest.mock('../src/media/useMediaDisplayPreferences', () => ({__esModule:true,default:()=>({isWideGrid:false,setIsWideGrid:jest.fn(),videoPreviewMode:'hover',setVideoPreviewMode:jest.fn()})}));
jest.mock('../src/auth/actions', () => ({signOutAction:jest.fn()}));
jest.mock('../src/admin/actions', () => ({getAdminDataAction:jest.fn()}));
let mockEmailHint:string|undefined;
jest.mock('../src/auth', () => ({storeAuthEmailCookie:jest.fn(),clearAuthEmailCookie:jest.fn(),getAuthEmailCookie:()=>mockEmailHint}));
jest.mock('../src/utility/timezone', () => ({storeTimezoneCookie:jest.fn()}));
jest.mock('../src/utility/useSupportsHover', () => ({__esModule:true,default:()=>false}));
jest.mock('../src/toast', () => ({toastSuccess:jest.fn(),toastWarning:jest.fn()}));
jest.mock('../src/components/ConfirmModal', () => ({__esModule:true,default:()=>null}));
jest.mock('../src/components/LinkWithStatus', () => ({__esModule:true,default:({href,children}:any)=><a href={href}>{children}</a>}));
jest.mock('../src/media/MediaUploadWithStatus', () => ({__esModule:true,default:()=><button>Upload media</button>}));
jest.mock('../src/i18n/state/client', () => ({useAppText:()=>({utility:{loading:'Checking session'},auth:{signIn:'Sign in'},onboarding:{setupFirstMedia:'Upload your first media',setupSignIn:'Sign in to upload'}})}));
jest.mock('../src/app/path', () => ({PATH_ROOT:'/',PATH_SIGN_IN:'/sign-in',PATH_VERIFY_LOGIN:'/verify-login',isPathProtected:()=>false,isPathSignIn:(path:string)=>path==='/sign-in',isPathAuthentication:(path:string)=>['/sign-in','/verify-login','/sign-up','/verify-email','/setup','/password-reset'].includes(path)}));
const mockRouter = {refresh:jest.fn(),replace:jest.fn()};
let mockPathname = '/';
jest.mock('next/navigation', () => ({usePathname:()=> mockPathname,useRouter:()=>mockRouter}));
beforeEach(()=>{mockPathname='/';mockEmailHint=undefined;jest.clearAllMocks();delete window.nileframeDesktopSession;});
const session = {user:{id:'admin',email:'admin@example.test',role:'admin',status:'active',twoFactorPending:false},expires:'2099-01-01'} as Session;
function Probe(){const state=useAppState();return <><output>{JSON.stringify({signedIn:state.isUserSignedIn,email:state.userEmail,canUpload:state.canUpload})}</output><button onClick={state.retryAuthCheck}>Refresh session</button><SignInOrUploadClient shouldResize={false} onLastUpload={async()=>undefined}/></>;}
function mount(initialAuth?:Session|null){return render(<SWRConfig value={{provider:()=>new Map(),dedupingInterval:0,shouldRetryOnError:false,revalidateOnFocus:false}}><AppStateProvider initialAuth={initialAuth}><Probe/></AppStateProvider></SWRConfig>);}
const response = (data:unknown) => Promise.resolve({ok:true,headers:new Headers(),json:async()=>data});

it('preserves a confirmed login across a failed session request and clears it only on a signed-out response',async()=>{
  let fail=false;let data:Session|null=session;
  global.fetch=jest.fn(()=>{if(fail)return Promise.reject(new Error('Network disconnected'));return response(data);}) as any;
  const {container}=mount();
  await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('"signedIn":true'));
  fail=true;fireEvent.click(screen.getByRole('button',{name:'Refresh session'}));
  await waitFor(()=>expect(global.fetch).toHaveBeenCalledTimes(2));
  expect(screen.getByRole('status').textContent).toContain('"email":"admin@example.test"');
  expect(screen.queryByRole('link',{name:'Sign in'})).toBeNull();expect(container.querySelector('input[type=password]')).toBeNull();
  fail=false;data=null;fireEvent.click(screen.getByRole('button',{name:'Refresh session'}));
  await screen.findByRole('link',{name:'Sign in'});
  expect(screen.getByRole('status').textContent).toContain('"signedIn":false');
  expect(screen.queryByRole('button',{name:'Upload media'})).toBeNull();
});

it('offers retry instead of a login form when the first session check fails',async()=>{
  global.fetch=jest.fn(()=>Promise.reject(new Error('Panel unavailable')));
  const {container}=mount();
  await screen.findByRole('button',{name:'Try again'});
  expect(screen.queryByRole('link',{name:'Sign in'})).toBeNull();expect(container.querySelector('form')).toBeNull();
  global.fetch=jest.fn(()=>response(session)) as any;fireEvent.click(screen.getByRole('button',{name:'Try again'}));
  await screen.findByRole('button',{name:'Upload media'});
});

it('never grants upload controls to an account waiting for panel MFA',async()=>{
  global.fetch=jest.fn(()=>response({...session,user:{...session.user,twoFactorPending:true}})) as any;
  const {container}=mount();await screen.findByRole('link',{name:'Verify and continue'});
  expect(screen.queryByRole('button',{name:'Upload media'})).toBeNull();expect(container.querySelector('form')).toBeNull();
});

it('leaves a cached sign-in page when the current session is already verified',async()=>{
  mockPathname='/sign-in';global.fetch=jest.fn(()=>response(session)) as any;
  mount();await waitFor(()=>expect(mockRouter.replace).toHaveBeenCalledWith('/'));
});

it('revalidates an out-of-band desktop cookie change without discarding page or upload state',async()=>{
  let changed:(()=>void)|undefined;const unsubscribe=jest.fn();
  window.nileframeDesktopSession={subscribe:jest.fn(callback=>{changed=callback;return unsubscribe;})};
  let data:Session|null=null;global.fetch=jest.fn(()=>response(data)) as any;
  const view=mount();await screen.findByRole('link',{name:'Sign in'});
  expect(window.nileframeDesktopSession.subscribe).toHaveBeenCalled();
  data=session;await act(async()=>changed?.());
  await screen.findByRole('button',{name:'Upload media'});
  expect(mockRouter.refresh).toHaveBeenCalled();
  data=null;await act(async()=>changed?.());await screen.findByRole('link',{name:'Sign in'});
  view.unmount();expect(unsubscribe).toHaveBeenCalled();
});

it.each(['user','admin','superadmin'])('hydrates %s identity, capabilities and favourites after completing verification without a cookie change',async role=>{
  const verified={...session,user:{...session.user,role,name:'Signed In User',image:'/avatar.png'}};
  let data:Session={...verified,user:{...verified.user,twoFactorPending:true}};
  global.fetch=jest.fn((path:RequestInfo|URL)=>response(path==='/api/media/favorites'?['saved-media']:data)) as any;
  function Identity(){const state=useAppState();const favorites=usePersonalFavoriteIds();return <output>{JSON.stringify({signedIn:state.isUserSignedIn,name:state.userName,image:state.userProfileImageUrl,canEdit:state.canEdit,favorites:favorites.data})}</output>;}
  const tree=()=> <SWRConfig value={{provider:()=>new Map(),dedupingInterval:0,shouldRetryOnError:false,revalidateOnFocus:false}}><AppStateProvider><Identity/></AppStateProvider></SWRConfig>;
  mockPathname='/verify-login';const view=render(tree());
  await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('"signedIn":false'));
  await waitFor(()=>expect(global.fetch).toHaveBeenCalledTimes(1));
  data=verified;mockPathname='/';view.rerender(tree());
  await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('"favorites":["saved-media"]'));
  expect(screen.getByRole('status').textContent).toContain('"signedIn":true');
  expect(screen.getByRole('status').textContent).toContain('"image":"/avatar.png"');
  expect(screen.getByRole('status').textContent).toContain(`"canEdit":${role!=='user'}`);
  expect(mockRouter.refresh).toHaveBeenCalled();
});

it('recovers favourites rejected during eager preload while verification was still pending',async()=>{
  mockEmailHint=session.user!.email!;mockPathname='/verify-login';
  let resolveAuth!:(value:unknown)=>void;let favoritesCalls=0;let verified=false;
  global.fetch=jest.fn((path:RequestInfo|URL)=>{
    if(path==='/api/media/favorites'){
      favoritesCalls++;
      return verified?response(['saved-media']):Promise.resolve({ok:false,status:401});
    }
    return verified?response(session):new Promise(resolve=>{resolveAuth=resolve;});
  }) as any;
  function Favorites(){const ids=usePersonalFavoriteIds();return <output>{JSON.stringify(ids.data??[])}</output>;}
  const tree=()=> <SWRConfig value={{provider:()=>new Map(),dedupingInterval:0,shouldRetryOnError:false,revalidateOnFocus:false}}><AppStateProvider><Favorites/></AppStateProvider></SWRConfig>;
  const view=render(tree());await waitFor(()=>expect(favoritesCalls).toBe(1));
  await act(async()=>resolveAuth({ok:true,json:async()=>({...session,user:{...session.user,twoFactorPending:true}})}));
  verified=true;mockPathname='/';view.rerender(tree());
  await waitFor(()=>expect(screen.getByRole('status').textContent).toBe('["saved-media"]'));
  expect(favoritesCalls).toBe(2);
});
