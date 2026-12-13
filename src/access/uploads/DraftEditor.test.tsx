import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import DraftEditor from './DraftEditor';
import { uploadDetails } from './details';

const mockReplace = jest.fn();
let mockAuto = false;
jest.mock('next/navigation', () => ({ useRouter: () => ({replace:mockReplace}), useSearchParams: () => new URLSearchParams(mockAuto ? 'autoEdit=1' : '') }));
jest.mock('@/components/AdminChildPage', () => ({__esModule:true,default:({children}: any)=><div>{children}</div>}));
jest.mock('@/components/ui/button', () => ({Button:({children,...props}: any)=><button {...props}>{children}</button>}));
jest.mock('@/utility/usePreventNavigation', () => ({__esModule:true,default:jest.fn()}));
jest.mock('@/media/form/MediaForm', () => ({__esModule:true,default:({initialMediaForm,uploadDraft}: any)=><input
  aria-label="Title" defaultValue={initialMediaForm.title}
  onChange={event=>uploadDraft.onChange({...initialMediaForm,title:event.target.value})} /> }));
const initialDetails = uploadDetails.parse({title:'Original'});
const initialJob: any = {id:'id',status:'pending',type:'video',details:null,revision:0,assets:[],defaults:{title:'Original',tags:[],hidden:false,albums:[]}};
const props = {id:'id',accountId:'account',initialJob,initialDetails,albums:[],uniqueTags:[]};
const reply = (value: unknown) => Promise.resolve({ok:true,json:async()=>value});
let calls: {path:string,method:string,body?:any}[];
beforeEach(()=>{mockAuto=false;mockReplace.mockClear();calls=[];delete window.nileframeDesktopUploads;});
afterEach(()=>{jest.useRealTimers();jest.restoreAllMocks();});

it('coalesces edits made during an outstanding save and uses the acknowledged revision',async()=>{
  let release: (value:unknown)=>void = ()=>undefined;
  global.fetch=jest.fn((path,options: any)=>{
    calls.push({path:String(path),method:options.method,body:options.body&&JSON.parse(options.body)});
    if(calls.length===1)return new Promise(resolve=>{release=resolve;}) as any;
    return reply({...initialJob,revision:2}) as any;
  });
  render(<DraftEditor {...props}/>);
  fireEvent.change(screen.getByLabelText('Title'),{target:{value:'First'}});
  await waitFor(()=>expect(calls).toHaveLength(1));
  fireEvent.change(screen.getByLabelText('Title'),{target:{value:'Latest'}});
  await act(async()=>release({ok:true,json:async()=>({...initialJob,revision:1})}));
  await waitFor(()=>expect(calls.filter(call=>call.method==='PATCH')).toHaveLength(2));
  expect(calls[1].body).toMatchObject({revision:1,details:{title:'Latest'}});
  expect(await screen.findByText('All details saved')).toBeInTheDocument();
});

it('flushes pending edits before automatically handing a registered single upload to the normal editor',async()=>{
  mockAuto=true;
  let release: (value:unknown)=>void = ()=>undefined;
  global.fetch=jest.fn((path,options: any)=>{
    calls.push({path:String(path),method:options.method});
    if(options.method==='PATCH')return new Promise(resolve=>{release=resolve;}) as any;
    return reply(String(path).endsWith('/editor') ? {path:'/admin/media/media/edit'} : {...initialJob,mediaId:'media',status:'registered',revision:1}) as any;
  });
  render(<DraftEditor {...props}/>);
  fireEvent.change(screen.getByLabelText('Title'),{target:{value:'Latest'}});
  await waitFor(()=>expect(calls.some(call=>call.method==='PATCH')).toBe(true));
  await waitFor(()=>expect(calls.some(call=>call.method==='GET')).toBe(true),{timeout:4000});
  expect(calls.some(call=>call.method==='POST')).toBe(false);
  await act(async()=>release({ok:true,json:async()=>({...initialJob,mediaId:'media',status:'registered',revision:1})}));
  await waitFor(()=>expect(mockReplace).toHaveBeenCalledWith('/admin/media/media/edit'),{timeout:4000});
  expect(calls.at(-1)?.path).toBe('/api/v1/uploads/id/editor');
});

it('keeps a batch editor open after registration and blocks leaving with invalid details',async()=>{
  global.fetch=jest.fn(()=>reply({...initialJob,mediaId:'media',status:'registered'}) as any);
  render(<DraftEditor {...props}/>);
  await screen.findByText('Registered in your library',{}, {timeout:4000});
  expect(mockReplace).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Title'),{target:{value:''}});
  await expect(window.nileframeUploadDraftFlush!()).rejects.toThrow(/invalid fields/);
});

it('disables the desktop detail editor when desktop registration is switched off',async()=>{
  window.nileframeDesktopUploads={progress:async()=>({jobs:[],registrationEnabled:false}),subscribe:()=>()=>undefined,
    open:async()=>undefined,setBrowserUploadActive:async()=>undefined};
  global.fetch=jest.fn(()=>reply(initialJob) as any);
  render(<DraftEditor {...props}/>);
  await waitFor(()=>expect(screen.getByLabelText('Title')).toBeDisabled());
  await expect(window.nileframeUploadDraftFlush!()).resolves.toBe(true);
  expect(global.fetch).not.toHaveBeenCalled();
});

it('can open the regular editor for a saved registered item with desktop registration disabled',async()=>{
  window.nileframeDesktopUploads={progress:async()=>({jobs:[],registrationEnabled:false}),subscribe:()=>()=>undefined,
    open:async()=>undefined,setBrowserUploadActive:async()=>undefined};
  global.fetch=jest.fn(()=>reply({path:'/admin/media/media/edit'}) as any);
  render(<DraftEditor {...props} initialJob={{...initialJob,mediaId:'media',status:'registered'}}/>);
  await waitFor(()=>expect(screen.getByLabelText('Title')).toBeDisabled());
  fireEvent.click(screen.getByRole('button',{name:'Open media editor'}));
  await waitFor(()=>expect(mockReplace).toHaveBeenCalledWith('/admin/media/media/edit'));
  expect(global.fetch).toHaveBeenCalledTimes(1);
});
