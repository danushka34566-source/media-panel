import clsx from 'clsx/lite';
import { type RefObject, useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';

const INITIAL_NAV_STATE = { sticky: false, hidden: false, animate: false };
const DIRECTION_CHANGE_DISTANCE = 12;
const GESTURE_REVEAL_DISTANCE = 4;

export default function useStickyNav(
  ref: RefObject<HTMLElement | null>,
  isEnabled = true,
  alwaysVisible = false,
) {
  const [state, setState] = useState(INITIAL_NAV_STATE);

  useLayoutEffect(() => {
    // Glass mode stays sticky from the top and needs no scroll tracking.
    if (!isEnabled || alwaysVisible) { return; }
    let nav: HTMLElement | null = null;
    let navHeight = 0;
    let previousY = 0;
    let directionAnchor = 0;
    let scrollingDown = true;
    let previousState: typeof INITIAL_NAV_STATE | undefined;
    let touchY: number | undefined;
    let inputDown: boolean | undefined;
    let inputAt = -Infinity;
    let lastScrollAt = -Infinity;
    let viewportHeight = window.innerHeight;
    let visualHeight = window.visualViewport?.height;

    const rememberDirection = (down: boolean) => { inputDown = down; inputAt = performance.now(); };
    const onTouchStart = (event: TouchEvent) => {
      touchY = event.touches[0]?.clientY;
      inputDown = undefined;
    };
    const onTouchMove = (event: TouchEvent) => {
      const next = event.touches[0]?.clientY;
      if (next === undefined || touchY === undefined || Math.abs(next - touchY) < 2) return;
      rememberDirection(next < touchY);
      touchY = next;
    };
    const onTouchEnd = () => { touchY = undefined; };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && event.deltaY && Math.abs(event.deltaY) >= Math.abs(event.deltaX)) rememberDirection(event.deltaY > 0);
    };
    const onPointerDown = () => { inputDown = undefined; };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
          (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable="true"]'))) return;
      if (['ArrowDown','PageDown','End'].includes(event.key) || (event.key === ' ' && !event.shiftKey)) rememberDirection(true);
      else if (['ArrowUp','PageUp','Home'].includes(event.key) || (event.key === ' ' && event.shiftKey)) rememberDirection(false);
    };

    function updateNav(trackDirection = true) {
      // Overscroll bounce must not look like a deliberate reversal.
      const scrollY = Math.max(0, window.scrollY);
      if (scrollY !== previousY) {
        const now = performance.now();
        // A fling can include backwards positions from scroll anchoring or
        // browser chrome changes. Preserve its input direction until momentum
        // stops; a new touch/wheel/key input immediately supplies a reversal.
        const hasGestureDirection = inputDown !== undefined &&
          (now - inputAt < 200 || now - lastScrollAt < 160);
        const oppositeToGesture = hasGestureDirection && (scrollY > previousY) !== inputDown;
        const viewportChanged = viewportHeight !== window.innerHeight || visualHeight !== window.visualViewport?.height;
        // A decreasing position can be the browser clamping the bottom after
        // a resize. Normal downward scrolling needs no document layout read.
        const layoutAdjustment = !trackDirection || oppositeToGesture || viewportChanged ||
          document.documentElement.dataset.gridModeSwitching === 'true' ||
          document.documentElement.dataset.mediaScrollRestoring === 'true' ||
          (scrollY < previousY && previousY >
            document.documentElement.scrollHeight - window.innerHeight);
        if (layoutAdjustment) {
          directionAnchor = scrollY;
        } else if (scrollingDown) {
          directionAnchor = Math.max(directionAnchor, scrollY);
          // Real upward touch/wheel input can reveal sooner. Keep the larger
          // threshold for position changes without input, such as anchoring.
          const revealDistance = hasGestureDirection && inputDown === false
            ? GESTURE_REVEAL_DISTANCE : DIRECTION_CHANGE_DISTANCE;
          if (directionAnchor - scrollY >= revealDistance) {
            scrollingDown = false;
            directionAnchor = scrollY;
          }
        } else {
          directionAnchor = Math.min(directionAnchor, scrollY);
          if (scrollY - directionAnchor >= DIRECTION_CHANGE_DISTANCE) {
            scrollingDown = true;
            directionAnchor = scrollY;
          }
        }
        previousY = scrollY;
        if (trackDirection) lastScrollAt = now;
      }
      viewportHeight = window.innerHeight;
      visualHeight = window.visualViewport?.height;
      if (scrollY === 0) { scrollingDown = true; directionAnchor = 0; }
      const sticky = scrollY > 0 && (scrollY > navHeight || !scrollingDown);
      const hidden = sticky && scrollingDown;
      // A fast first scroll can jump beyond the entire header in one frame.
      // Start that new sticky header off-screen immediately; transitioning
      // from its old in-flow position would briefly bring it back into view.
      const animate = sticky && Boolean(previousState?.sticky) &&
        (scrollY > navHeight * 2 || !scrollingDown);
      if (previousState?.sticky === sticky && previousState.hidden === hidden &&
        previousState.animate === animate) { return; }
      const nextState = { sticky, hidden, animate };
      previousState = nextState;
      // Resuming scroll tracking must also reconcile a hidden state retained
      // from before glass mode, even when the page is now back at the top.
      const publish = () => setState(current => current.sticky === sticky && current.hidden === hidden &&
        current.animate === animate ? current : nextState);
      // Scroll affordances must not wait behind a concurrent grid render.
      // Only state boundaries reach here; steady scrolling does no React work.
      if (trackDirection) flushSync(publish);
      else publish();
    }

    const onResize = () => {
      if (ref.current !== nav) {
        if (nav) { resizeObserver?.unobserve(nav); }
        nav = ref.current;
        if (nav) { resizeObserver?.observe(nav, { box: 'border-box' }); }
      }
      navHeight = nav?.clientHeight ?? 0;
      // Measuring the nav or resizing the viewport is not user scroll intent.
      updateNav(false);
    };
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? undefined : new ResizeObserver(onResize);
    resizeObserver?.observe(document.documentElement);
    const onScroll = () => {
      if (ref.current !== nav) { onResize(); }
      else { updateNav(); }
    };

    onResize();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [ref, isEnabled, alwaysVisible]);

  const isNavSticky = isEnabled && (alwaysVisible || state.sticky);
  const shouldHideStickyNav = isNavSticky && !alwaysVisible && state.hidden;

  return {
    classNameStickyContainer: clsx(
      isNavSticky && 'sticky top-0 z-40 pointer-events-none',
    ),
    classNameStickyNav: clsx(
      shouldHideStickyNav
        ? 'translate-y-[-100%] has-[:focus-visible]:translate-y-0 has-[[aria-expanded=true]]:translate-y-0'
        : 'translate-y-0',
      isNavSticky && !alwaysVisible && state.animate &&
        `transition-transform ${shouldHideStickyNav ? 'duration-200' : 'duration-120'}`,
    ),
    isNavVisible: !shouldHideStickyNav,
  };
};
