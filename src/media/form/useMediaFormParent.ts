import { useState } from 'react';
export default function useMediaFormParent() {
  const [pending, setIsPending] = useState(false);
  const [updatedTitle, setUpdatedTitle] = useState('');
  return { pending, setIsPending, updatedTitle, setUpdatedTitle };
}
