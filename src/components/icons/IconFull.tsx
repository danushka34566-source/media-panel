/* eslint-disable max-len */

const INTRINSIC_WIDTH = 28;
const INTRINSIC_HEIGHT = 24;

export default function IconFull({
  width = INTRINSIC_WIDTH,
  includeTitle = true,
  className,
}: {
  width?: number
  includeTitle?: boolean
  className?: string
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
      {includeTitle && <title>Full Frame</title>}
      <rect x="5.5" y="6.5" width="17" height="11" rx="1" />
      <path d="M5 3.5h18M5 20.5h18" />
    </svg>
  );
};
