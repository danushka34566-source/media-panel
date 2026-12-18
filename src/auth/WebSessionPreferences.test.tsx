import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import WebSessionPreferences from './WebSessionPreferences';
import { WEB_SESSION_POLICY_CHANGED } from './web-session-policy';
afterEach(()=>jest.restoreAllMocks());
it('loads the saved user timeout and saves an allowed new value',async()=>{
  const fetcher=jest.spyOn(globalThis,'fetch')
    .mockResolvedValueOnce({ok:true,json:async()=>({idleTimeoutMinutes:20})} as Response)
    .mockResolvedValueOnce({ok:true,json:async()=>({idleTimeoutMinutes:5})} as Response);
  const changed=jest.fn();window.addEventListener(WEB_SESSION_POLICY_CHANGED,changed);
  const view=render(<WebSessionPreferences />);
  try{
    const control=screen.getByRole('combobox',{name:'Web inactivity logout'});
    await waitFor(()=>expect((control as HTMLSelectElement).value).toBe('20'));
    fireEvent.change(control,{target:{value:'5'}});
    await waitFor(()=>expect((control as HTMLSelectElement).value).toBe('5'));
    expect(fetcher).toHaveBeenLastCalledWith('/api/v1/account/session',expect.objectContaining({method:'PATCH',body:'{"idleTimeoutMinutes":5}'}));
    expect(changed).toHaveBeenCalledTimes(1);
  }finally{view.unmount();window.removeEventListener(WEB_SESSION_POLICY_CHANGED,changed);}
});
it('keeps the previous setting on a failed save',async()=>{
  jest.spyOn(globalThis,'fetch')
    .mockResolvedValueOnce({ok:true,json:async()=>({idleTimeoutMinutes:30})} as Response)
    .mockRejectedValueOnce(new Error('private transport failure'));
  render(<WebSessionPreferences />);
  const control=screen.getByRole('combobox',{name:'Web inactivity logout'});
  await waitFor(()=>expect((control as HTMLSelectElement).value).toBe('30'));
  fireEvent.change(control,{target:{value:'5'}});
  expect(await screen.findByText('Could not save your session preference. Try again.')).toBeTruthy();
  expect((control as HTMLSelectElement).value).toBe('30');
  expect(screen.queryByText('private transport failure')).toBeNull();
});
