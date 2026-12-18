import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import WebSessionPreferences from './WebSessionPreferences';
import { WEB_SESSION_POLICY_CHANGED } from './web-session-policy';
afterEach(()=>jest.restoreAllMocks());
it.each([3,0])('loads the saved user timeout and saves the choice %s',async minutes=>{
  const fetcher=jest.spyOn(globalThis,'fetch')
    .mockResolvedValueOnce({ok:true,json:async()=>({idleTimeoutMinutes:15})} as Response)
    .mockResolvedValueOnce({ok:true,json:async()=>({idleTimeoutMinutes:minutes})} as Response);
  const changed=jest.fn();window.addEventListener(WEB_SESSION_POLICY_CHANGED,changed);
  const view=render(<WebSessionPreferences />);
  try{
    const control=screen.getByRole('combobox',{name:'Web inactivity logout'});
    await waitFor(()=>expect(control.querySelector('[data-slot="select-value"]')?.textContent).toBe('15 min'));
    fireEvent.click(control);
    const choice=await screen.findByRole('option',{name:minutes===0?'Disabled':`${minutes} minutes`});
    expect(screen.getAllByRole('option')).toHaveLength(6);
    for(const name of ['Disabled','3 minutes','5 minutes','10 minutes','15 minutes','30 minutes']) expect(screen.getByRole('option',{name})).toBeTruthy();
    fireEvent.pointerDown(choice); fireEvent.click(choice);
    await waitFor(()=>expect(control.querySelector('[data-slot="select-value"]')?.textContent).toBe(minutes===0?'Disabled':`${minutes} min`));
    expect(fetcher).toHaveBeenLastCalledWith('/api/v1/account/session',expect.objectContaining({method:'PATCH',body:JSON.stringify({idleTimeoutMinutes:minutes})}));
    expect(changed).toHaveBeenCalledTimes(1);
  }finally{view.unmount();window.removeEventListener(WEB_SESSION_POLICY_CHANGED,changed);}
});
it('keeps the previous setting on a failed save',async()=>{
  jest.spyOn(globalThis,'fetch')
    .mockResolvedValueOnce({ok:true,json:async()=>({idleTimeoutMinutes:30})} as Response)
    .mockRejectedValueOnce(new Error('private transport failure'));
  render(<WebSessionPreferences />);
  const control=screen.getByRole('combobox',{name:'Web inactivity logout'});
  await waitFor(()=>expect(control.querySelector('[data-slot="select-value"]')?.textContent).toBe('30 min'));
  fireEvent.click(control); const choice=await screen.findByRole('option',{name:'5 minutes'});
  fireEvent.pointerDown(choice); fireEvent.click(choice);
  expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
  expect(control.querySelector('[data-slot="select-value"]')?.textContent).toBe('30 min');
  expect(screen.queryByText('private transport failure')).toBeNull();
});
