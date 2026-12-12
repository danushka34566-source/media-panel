import { render } from '@testing-library/react';
import InlineDocumentScript from '../src/components/InlineDocumentScript';

it('renders inert script data without React warnings on client mounts and updates', () => {
  const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const view = render(<InlineDocumentScript id="bootstrap" html="window.documentBootstrap=true;" />);
    expect(view.container.querySelector('script')?.type).toBe('text/plain');
    view.rerender(<InlineDocumentScript id="bootstrap" html="window.documentBootstrap=false;" />);
    expect(view.container.querySelector('script')?.type).toBe('text/plain');
    expect(errors).not.toHaveBeenCalled();
  } finally { errors.mockRestore(); }
});
