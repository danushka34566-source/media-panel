import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import CommandKClient from '@/cmdk/CommandKClient';
import type { Media } from '@/media';
import { searchMediaAction } from '@/media/actions';
import { selectShuffleAction } from '@/media/sort/shuffle-actions';

const mockPush = jest.fn();
const mockSignOutAndRefresh = jest.fn(async () => true);
let mockPathname = '/';
let mockSignedIn = false;
let mockCommandOpen = true;
const mockSetCommandOpen = jest.fn();
const mockUseViewportHeight = jest.fn(() => 0);
const mediaResult = {
  id: 'media-123',
  title: 'R&D street-food',
  url: '/media-123.jpg',
  mediaType: 'photo',
  aspectRatio: 1,
  updatedAt: new Date('2025-01-01T00:00:00Z'),
} as Media;

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: mockPush }),
}));
jest.mock('camelcase-keys', () => ({
  __esModule: true,
  default: (value: unknown) => value,
}));
jest.mock('../src/app/AppState', () => ({
  useAppState: () => ({
    isCommandKOpen: mockCommandOpen,
    setIsCommandKOpen: mockSetCommandOpen,
    isUserSignedIn: mockSignedIn,
    signOutAndRefresh: mockSignOutAndRefresh,
  }),
}));
jest.mock('../src/admin/select/SelectMediaState', () => ({
  useSelectMediaState: () => ({}),
}));
jest.mock('../src/auth/actions', () => ({
  searchUsersCommandAction: jest.fn(),
}));
jest.mock('../src/media/actions', () => ({ searchMediaAction: jest.fn() }));
jest.mock('../src/media/sort/shuffle-actions', () => ({ selectShuffleAction: jest.fn(async () => {}) }));
jest.mock('../src/media/MediaDate', () => () => null);
jest.mock('../src/utility/useViewportHeight', () => () => mockUseViewportHeight());
jest.mock('../src/media/MediaStringEntity', () => ({
  formatMediaStringEntity: (value: string) => value,
}));
jest.mock('../src/components/Modal', () =>
  ({ children }: { children: ReactNode }) => children);

function commandMenu(recents: ComponentProps<typeof CommandKClient>['recents'] = [], overrides: Partial<ComponentProps<typeof CommandKClient>> = {}) {
  return <CommandKClient
    recents={recents}
    years={[]}
    cameras={[]}
    lenses={[]}
    albums={[]}
    tags={[]}
    recipes={[]}
    films={[]}
    focalLengths={[]}
    categories={[]}
    studios={[]}
    performers={[]}
    contentTypes={[]}
    {...overrides}
  />;
}

function renderCommandMenu() {
  render(commandMenu());

  return screen.getByRole('combobox');
}

it('keeps the shortcut active without mounting search work while closed', () => {
  mockUseViewportHeight.mockClear();
  mockSetCommandOpen.mockClear();
  mockCommandOpen = false;
  const view = render(commandMenu());
  try {
    expect(mockUseViewportHeight).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    expect(mockSetCommandOpen).toHaveBeenCalledTimes(1);

    mockCommandOpen = true;
    view.rerender(commandMenu());
    expect(view.getByRole('combobox')).toBeTruthy();
    expect(mockUseViewportHeight).toHaveBeenCalled();

    mockCommandOpen = false;
    view.rerender(commandMenu());
    expect(view.queryByRole('combobox')).toBeNull();
  } finally {
    mockCommandOpen = true;
    view.unmount();
  }
});

const settleDebounce = () => act(async () => {
  jest.advanceTimersByTime(250);
});

const nextAnimationFrame = () => act(async () => {
  jest.advanceTimersToNextFrame();
});

const setUnscrollableSearchList = () => {
  Object.defineProperties(screen.getByRole('listbox'), {
    clientHeight: { value: 120 },
    scrollHeight: { value: 120 },
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockPathname = '/';
  mockSignedIn = false;
  jest.useFakeTimers();
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: jest.fn(),
  });
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true,
    value: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  });
});

afterEach(() => jest.useRealTimers());

it.each([false,true])('shows the Recents quick shortcut only with available content: %s', available=>{
  render(commandMenu(available ? [{count:1,lastModified:new Date()}] : []));
  const recent=screen.queryByRole('option',{name:/recents/i});
  expect(Boolean(recent)).toBe(available);
  if(recent){fireEvent.click(recent);expect(mockPush).toHaveBeenCalledWith('/recents');}
});

it('uses the shared sign-out action from the command palette', async () => {
  mockSignedIn = true;
  jest.mocked(searchMediaAction).mockResolvedValueOnce({ photos: [], hasMore: false });
  const input = renderCommandMenu();
  fireEvent.change(input, { target: { value: 'sign out' } });
  await settleDebounce();

  await act(async()=>{fireEvent.click(screen.getByRole('option', { name: /^sign out$/i }));});

  expect(mockSignOutAndRefresh).toHaveBeenCalledTimes(1);
});

it('starts a fresh shuffle when selected from a different sort', async () => {
  mockPathname = '/full/taken-at/descending';
  renderCommandMenu();
  await act(async () => { fireEvent.click(screen.getByText('Shuffle')); });
  expect(selectShuffleAction).toHaveBeenCalledWith('/full/shuffle');
  expect(mockPush).not.toHaveBeenCalled();
});

it('hides the direction choices while Shuffle is selected', () => {
  mockPathname = '/grid/shuffle';
  renderCommandMenu();
  expect(screen.getByText('Shuffle')).toBeTruthy();
  expect(screen.queryByText(/^(Newest|Oldest) First$/i)).toBeNull();
  fireEvent.click(screen.getByText('Shuffle'));
  expect(selectShuffleAction).not.toHaveBeenCalled();
});

it.each(['r&d', 'street-food'])('shows a server match for %s', async query => {
  jest.mocked(searchMediaAction).mockResolvedValue({
    photos: [mediaResult],
    hasMore: false,
  });
  const input = renderCommandMenu();

  fireEvent.change(input, { target: { value: query } });
  await settleDebounce();

  expect(searchMediaAction).toHaveBeenCalledWith(query, 0, 48);
  await act(async () => {
    fireEvent.click(screen.getByText('R&D street-food'));
  });
  const queryString = new URLSearchParams({ query });
  expect(mockPush).toHaveBeenCalledWith(`/media-123?${queryString}`);
});

it.each([
  ['categories','science-fiction','fiction science'],
  ['studios','Blue Moon','moon blue'],
  ['performers','Jane Doe','doe jane'],
  ['contentTypes','feature-film','film feature'],
] as const)('matches every term for %s shortcuts in either order',async(kind,value,query)=>{
  jest.mocked(searchMediaAction).mockResolvedValue({photos:[],hasMore:false});
  const fields={categories:'category',studios:'studio',performers:'performer',contentTypes:'contentType'};
  render(commandMenu([],{[kind]:[{[fields[kind]]:value,count:1,lastModified:new Date()}]}));
  fireEvent.change(screen.getByRole('combobox'),{target:{value:query}});await settleDebounce();
  const option=screen.getByRole('option',{name:RegExp(value.replaceAll('-','[- ]'),'i')});
  await act(async()=>{fireEvent.click(option);});
  const prefix={categories:'category',studios:'studio',performers:'performer',contentTypes:'content-type'}[kind];
  expect(mockPush).toHaveBeenCalledWith(`/${prefix}/${encodeURIComponent(value)}`);
});

it('keeps case-sensitive filenames visible when loading more media matches',async()=>{
  jest.mocked(searchMediaAction).mockResolvedValueOnce({photos:[{...mediaResult,id:'upper',url:'https://storage.test/Clip.mp4',title:'Upper clip'}],hasMore:true})
    .mockResolvedValueOnce({photos:[{...mediaResult,id:'lower',url:'https://storage.test/clip.mp4',title:'Lower clip'}],hasMore:false});
  const input=renderCommandMenu();fireEvent.change(input,{target:{value:'clip'}});await settleDebounce();
  fireEvent.click(screen.getByRole('button',{name:'Load More'}));await act(async()=>{});
  expect(screen.getByText('Upper clip')).toBeTruthy();expect(screen.getByText('Lower clip')).toBeTruthy();
});

it('starts a new or cleared query at the top without resetting equivalent queries',async()=>{
  jest.mocked(searchMediaAction).mockResolvedValue({photos:[],hasMore:false});
  const input=renderCommandMenu(),list=screen.getByRole('listbox');
  list.scrollTop=500;fireEvent.change(input,{target:{value:'r&d'}});await settleDebounce();expect(list.scrollTop).toBe(0);
  list.scrollTop=300;fireEvent.change(input,{target:{value:'R&D'}});await settleDebounce();expect(list.scrollTop).toBe(300);
  fireEvent.change(input,{target:{value:''}});await settleDebounce();expect(list.scrollTop).toBe(0);
});

it('preserves native thumbnail link actions and the search query', async () => {
  jest.mocked(searchMediaAction).mockResolvedValue({
    photos: [mediaResult],
    hasMore: false,
  });
  const input = renderCommandMenu();
  fireEvent.change(input, { target: { value: 'r&d' } });
  await settleDebounce();

  const thumbnail = screen.getByRole('link', { name: 'R&D street-food' });
  const path = '/media-123?query=r%26d';
  expect(thumbnail.getAttribute('href')).toBe(path);
  expect(fireEvent.contextMenu(thumbnail)).toBe(true);

  // Model the separate browsing context used by a modified click.
  thumbnail.setAttribute('target', '_blank');
  expect(fireEvent.click(thumbnail, { ctrlKey: true })).toBe(true);
  expect(fireEvent.click(thumbnail, { metaKey: true })).toBe(true);
  expect(mockPush).not.toHaveBeenCalled();
  thumbnail.removeAttribute('target');

  await act(async () => {
    expect(fireEvent.click(thumbnail)).toBe(false);
  });
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith(path);
});

it('blocks Enter on the previous search during debounce', async () => {
  jest.mocked(searchMediaAction).mockResolvedValue({
    photos: [],
    hasMore: false,
  });
  const input = renderCommandMenu();

  fireEvent.change(input, { target: { value: 'rain forest' } });
  await settleDebounce();
  const previousSearch = 'See all results for “rain forest”';
  expect(screen.getByRole('option', { name: previousSearch })).toBeTruthy();

  fireEvent.change(input, { target: { value: 'rain fores' } });
  fireEvent.keyDown(input, { key: 'Enter' });

  expect(screen.queryByRole('option', { name: /see all results/i })).toBeNull();
  expect(mockPush).not.toHaveBeenCalled();

  await settleDebounce();
  await act(async () => {
    fireEvent.keyDown(input, { key: 'Enter' });
  });

  expect(mockPush).toHaveBeenCalledWith('/search?query=rain+fores');
});

it('continues past empty raw pages without requiring a scroll', async () => {
  const search = jest.mocked(searchMediaAction);
  search.mockResolvedValueOnce({ photos: [], hasMore: true })
    .mockResolvedValueOnce({ photos: [], hasMore: true })
    .mockResolvedValueOnce({ photos: [mediaResult], hasMore: false });
  const input = renderCommandMenu();
  setUnscrollableSearchList();

  fireEvent.change(input, { target: { value: 'r&d' } });
  await settleDebounce();
  await nextAnimationFrame();
  await nextAnimationFrame();
  await nextAnimationFrame();

  expect(search.mock.calls).toEqual([
    ['r&d', 0, 48],
    ['r&d', 48, 48],
    ['r&d', 96, 48],
  ]);
  expect(screen.getByText('R&D street-food')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Load More' })).toBeNull();
});

it('bounds automatic requests and keeps the next raw page reachable', async () => {
  const search = jest.mocked(searchMediaAction);
  search.mockResolvedValue({ photos: [], hasMore: true });
  const input = renderCommandMenu();
  setUnscrollableSearchList();

  fireEvent.change(input, { target: { value: 'r&d' } });
  await settleDebounce();
  for (let frame = 0; frame < 5; frame += 1) {
    await nextAnimationFrame();
  }

  expect(search.mock.calls).toEqual([
    ['r&d', 0, 48],
    ['r&d', 48, 48],
    ['r&d', 96, 48],
    ['r&d', 144, 48],
  ]);

  search.mockResolvedValueOnce({ photos: [mediaResult], hasMore: false });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Load More' }));
  });
  expect(search).toHaveBeenLastCalledWith('r&d', 192, 48);
  expect(screen.getByText('R&D street-food')).toBeTruthy();
});
