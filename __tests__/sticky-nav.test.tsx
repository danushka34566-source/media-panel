import useStickyNav from '@/app/useStickyNav';
import { fireEvent, renderHook } from '@testing-library/react';

describe('sticky navigation while scrolling', () => {
  const setup = (alwaysVisible = false) => {
    const nav = document.createElement('nav');
    Object.defineProperty(nav, 'clientHeight', { value: 60 });
    const ref = { current: nav };
    const scrollY = jest.replaceProperty(window, 'scrollY', 0);
    const scrollHeight = jest.spyOn(document.documentElement, 'scrollHeight', 'get')
      .mockReturnValue(window.innerHeight + 1000);
    const render = jest.fn();
    function useMeasuredStickyNav({ pinned }: { pinned: boolean }) {
      render();
      return useStickyNav(ref, true, pinned);
    }
    const { result, rerender } = renderHook(useMeasuredStickyNav, {
      initialProps: { pinned: alwaysVisible },
    });
    const scrollTo = (top: number) => {
      scrollY.replaceValue(top);
      fireEvent.scroll(window);
    };

    return { render, result, rerender, scrollHeight, scrollTo };
  };

  afterEach(() => { jest.restoreAllMocks(); });

  it('keeps glass mode visible from the top through fast scrolls and restores hiding when disabled', () => {
    const { render, result, rerender, scrollTo } = setup(true);
    const initialRenders = render.mock.calls.length;
    expect(result.current.classNameStickyContainer).toContain('sticky');
    [30, 800, 760, 1000, 0].forEach(scrollTo);
    expect(render).toHaveBeenCalledTimes(initialRenders);
    expect(result.current.isNavVisible).toBe(true);
    expect(result.current.classNameStickyNav).toBe('translate-y-0');

    scrollTo(500);
    rerender({ pinned: false });
    expect(result.current.isNavVisible).toBe(false);
    scrollTo(450);
    expect(result.current.isNavVisible).toBe(true);
    scrollTo(700);
    expect(result.current.isNavVisible).toBe(false);
    rerender({ pinned: true });
    expect(result.current.isNavVisible).toBe(true);
    expect(result.current.classNameStickyNav).toBe('translate-y-0');
    scrollTo(0);
    rerender({ pinned: false });
    expect(result.current.isNavVisible).toBe(true);
    expect(result.current.classNameStickyContainer).not.toContain('sticky');
  });

  it('skips layout reads and renders within the same downward state', () => {
    const { render, result, scrollHeight, scrollTo } = setup();
    scrollTo(60);
    expect(result.current.isNavVisible).toBe(true);
    scrollTo(61);
    expect(result.current.isNavVisible).toBe(false);
    expect(result.current.classNameStickyNav).not.toContain('transition-transform');
    scrollTo(121);
    expect(result.current.classNameStickyNav).toContain('transition-transform');
    const renderedAtThreshold = render.mock.calls.length;

    [180, 400, 450].forEach(scrollTo);

    expect(render).toHaveBeenCalledTimes(renderedAtThreshold);
    expect(scrollHeight).not.toHaveBeenCalled();
    scrollTo(438);
    expect(result.current.isNavVisible).toBe(true);
    expect(result.current.classNameStickyNav).toContain('transition-transform');
  });

  it.each(['touch', 'wheel'])('reveals promptly for a small deliberate upward %s gesture', input => {
    const { result, scrollTo } = setup();
    fireEvent.wheel(window, { deltaY: 500 });
    scrollTo(500);
    expect(result.current.isNavVisible).toBe(false);
    if (input === 'touch') {
      fireEvent.touchStart(window, { touches: [{ clientY: 400 }] });
      fireEvent.touchMove(window, { touches: [{ clientY: 406 }] });
    } else {
      fireEvent.wheel(window, { deltaY: -6 });
    }
    scrollTo(494);
    expect(result.current.isNavVisible).toBe(true);
    expect(result.current.classNameStickyNav).toContain('duration-120');
    // A small position wobble must not immediately hide the revealed header.
    scrollTo(498);
    expect(result.current.isNavVisible).toBe(true);
  });

  it('ignores small reversals and accumulates deliberate direction changes', () => {
    const { result, scrollTo } = setup();
    [200, 199, 201, 200, 198, 200].forEach(scrollTo);
    expect(result.current.isNavVisible).toBe(false);
    [197, 193, 189].forEach(scrollTo);
    expect(result.current.isNavVisible).toBe(true);
    [190, 192, 194].forEach(scrollTo);
    expect(result.current.isNavVisible).toBe(true);
    scrollTo(201);
    expect(result.current.isNavVisible).toBe(false);
  });

  it('hides immediately when a first fast scroll jumps beyond the header', () => {
    const { result, scrollTo } = setup();
    fireEvent.wheel(window, { deltaY: 800 });
    scrollTo(800);
    expect(result.current.isNavVisible).toBe(false);
    expect(result.current.classNameStickyNav).not.toContain('transition-transform');
    scrollTo(840);
    expect(result.current.classNameStickyNav).toContain('transition-transform');
    fireEvent.wheel(window, { deltaY: -80 });
    scrollTo(800);
    expect(result.current.isNavVisible).toBe(true);
    expect(result.current.classNameStickyNav).toContain('transition-transform');
  });

  it('does not reveal for grid layout restoration, resize or retained pointer focus', () => {
    const { result, scrollTo } = setup();
    scrollTo(500);
    document.documentElement.dataset.gridModeSwitching = 'true';
    scrollTo(300);
    delete document.documentElement.dataset.gridModeSwitching;
    expect(result.current.isNavVisible).toBe(false);
    jest.replaceProperty(window, 'scrollY', 250);
    fireEvent.resize(window);
    expect(result.current.isNavVisible).toBe(false);
    expect(result.current.classNameStickyNav).not.toContain('focus-within:');
    expect(result.current.classNameStickyNav).toContain('focus-visible');
    scrollTo(0);
    expect(result.current.isNavVisible).toBe(true);
    expect(result.current.classNameStickyContainer).not.toContain('sticky');
  });

  it('keeps the header hidden when the browser clamps scroll to a shorter page', () => {
    const { result, scrollHeight, scrollTo } = setup();
    scrollTo(800);
    scrollHeight.mockReturnValue(window.innerHeight + 700);
    scrollTo(700);

    expect(result.current.isNavVisible).toBe(false);
    expect(result.current.classNameStickyContainer).toContain('sticky');
  });

  it.each(['touch','wheel'])('does not flash during a fast %s fling with an intermediate backward scroll adjustment', input => {
    const { result, scrollTo } = setup();
    if(input==='touch'){
      fireEvent.touchStart(window,{touches:[{clientY:700}]});
      fireEvent.touchMove(window,{touches:[{clientY:250}]});
    }else fireEvent.wheel(window,{deltaY:900});
    scrollTo(400);expect(result.current.isNavVisible).toBe(false);
    scrollTo(374);expect(result.current.isNavVisible).toBe(false);
    scrollTo(750);expect(result.current.isNavVisible).toBe(false);
    if(input==='touch')fireEvent.touchMove(window,{touches:[{clientY:300}]});
    else fireEvent.wheel(window,{deltaY:-80});
    scrollTo(730);expect(result.current.isNavVisible).toBe(true);
  });
});
