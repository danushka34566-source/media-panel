import useStickyNav from '@/app/useStickyNav';
import { fireEvent, renderHook } from '@testing-library/react';

describe('sticky navigation while scrolling', () => {
  const setup = () => {
    const nav = document.createElement('nav');
    Object.defineProperty(nav, 'clientHeight', { value: 60 });
    const ref = { current: nav };
    const scrollY = jest.replaceProperty(window, 'scrollY', 0);
    const scrollHeight = jest.spyOn(document.documentElement, 'scrollHeight', 'get')
      .mockReturnValue(window.innerHeight + 1000);
    const render = jest.fn();
    function useMeasuredStickyNav() {
      render();
      return useStickyNav(ref);
    }
    const { result } = renderHook(useMeasuredStickyNav);
    const scrollTo = (top: number) => {
      scrollY.replaceValue(top);
      fireEvent.scroll(window);
    };

    return { render, result, scrollHeight, scrollTo };
  };

  afterEach(() => { jest.restoreAllMocks(); });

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
