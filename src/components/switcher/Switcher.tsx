import { ReactNode } from 'react';
import { clsx } from 'clsx/lite';

export default function Switcher({
  children,
  type = 'regular',
  className,
}: {
  children: ReactNode
  type?: 'regular' | 'borderless'
  className?: string
}) {
  return (
    <div className={clsx(
      'flex overflow-hidden',
      'rounded-[5px]',
      type === 'regular' &&
        'switcher-dividers outline-medium shadow-[0_2px_4px_rgba(0,0,0,0.07)]',
      className,
    )}>
      {children}
    </div>
  );
};
