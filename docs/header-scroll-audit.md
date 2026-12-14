# Fast-scroll header behavior

Two conditions could briefly reveal the header during a downward fling:

1. A large first scroll jumped past the normal header before React enabled sticky positioning. Applying a transition while creating that sticky header animated it from the visible position back out of view.
2. A browser scroll-anchor or viewport adjustment briefly decreased the scroll position during an ongoing downward gesture. The position-only direction check treated that adjustment as an intentional upward scroll.

The first sticky transition now starts hidden immediately. Later deliberate direction changes retain the existing animation. Touch, wheel and keyboard input supply scroll intent; ongoing momentum preserves that direction through opposite position adjustments. A new opposite gesture supplies a deliberate reversal. Viewport/document resizes, grid restoration, media-position restoration and page-bottom clamping remain layout changes rather than user intent.

The existing twelve-pixel direction threshold, visible header at the top, keyboard focus and expanded-menu visibility remain. Passive input listeners and change-only state updates avoid per-frame React rendering or added polling.

## Validation

- Seven focused regressions cover downward state/render stability, small reversals, a first large jump, layout restoration, resize, bottom clamping and fast touch/wheel position adjustments followed by deliberate reversals.
- A production Chromium fixture dispatches native touch gestures at 320 and 390 pixels and wheel input at 768 and 1440 pixels. It samples the rendered header each animation frame, injects a backwards scroll-position adjustment, and asserts no reappearance during the downward sequence. Deliberate upward gestures reveal it at every width.
- Production compilation and TypeScript pass. This is local browser validation; physical mobile browser chrome and device-specific overscroll still require on-device confirmation after deployment.
