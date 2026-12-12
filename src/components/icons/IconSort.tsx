import type { IconBaseProps } from 'react-icons';
import { HiSortAscending, HiSortDescending } from 'react-icons/hi';

export default function IconSort({
  sort = 'desc',
  ...props
}: IconBaseProps & { sort?: 'desc' | 'asc' }) {
  const Icon = sort === 'desc' ? HiSortDescending : HiSortAscending;
  return <Icon size={17} aria-hidden="true" {...props} />;
}
