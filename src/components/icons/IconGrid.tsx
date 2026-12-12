/* eslint-disable max-len */

const INTRINSIC_WIDTH = 28;
const INTRINSIC_HEIGHT = 24;

export default function IconGrid({
  width = INTRINSIC_WIDTH,
  includeTitle = true,
  className,
  variant = 'regular',
}: {
  width?: number
  includeTitle?: boolean
  className?: string
  variant?: 'regular' | 'wide'
}) {
  return (
    <svg
      width={width}
      height={INTRINSIC_HEIGHT * width / INTRINSIC_WIDTH}
      viewBox="0 0 28 24"
      fill="none"
      stroke="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      {includeTitle && <title>Grid</title>}
      {variant === 'wide'
        ? <>
          <rect x="4.5" y="7.5" width="19" height="9" rx="1" />
          <path d="M4.5 12.5h19M13.5 7.5v9" />
        </>
        : <>
          <rect x="5.5" y="6.5" width="17" height="11" rx="1" />
          <path d="M5.5 12.5h17M11.5 6.5v11M16.5 6.5v11" />
        </>}
    </svg>
  );
};
