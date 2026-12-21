import { render, screen } from '@testing-library/react';
import ConnectedApplicationsList, {
  type ApplicationAccess,
} from './ConnectedApplicationsList';

jest.mock('@/integrations/authorization/actions', () => ({
  approveProject: jest.fn(),
  revokeProject: jest.fn(),
}));

const application: ApplicationAccess = {
  requestId: 'fc7e7eb0-7556-4c7c-9a25-73ff6bd22e95',
  clientId: 'nf_client_' + 'a'.repeat(32),
  name: 'First application',
  grantId: '230bf739-7ebe-4ff6-8d94-d51da1da36f0',
  scopes: ['media:upload', 'media:metadata'],
  status: 'connected',
  canApprove: false,
  dashboardOrigin: 'https://dashboard.example.test',
  installationId: 'ee3e8bce-9ac2-45f5-8198-295b15c41313',
};

it('lists multiple applications and binds each action to its own request', () => {
  const pending: ApplicationAccess = {
    ...application,
    requestId: 'cdf76c51-cab9-4279-a755-69e7eda642d0',
    clientId: 'nf_client_' + 'b'.repeat(32),
    name: 'Second application',
    scopes: ['media:upload'],
    status: 'pending',
    canApprove: true,
  };
  render(<ConnectedApplicationsList
    applications={[application, pending]}
    owner="operator@example.test"
  />);
  expect(screen.getByRole('heading', { name: application.name })).toBeTruthy();
  expect(screen.getByRole('heading', { name: pending.name })).toBeTruthy();
  expect(screen.getAllByText('Panel account: operator@example.test'))
    .toHaveLength(2);
  const revoke = screen.getByRole('button', { name: 'Revoke access' });
  const approve = screen.getByRole('button', { name: 'Approve application' });
  expect(revoke.closest('form')?.querySelector('input')?.value)
    .toBe(application.requestId);
  expect(approve.closest('form')?.querySelector('input')?.value)
    .toBe(pending.requestId);
  expect(screen.getByText('Synchronize metadata')).toBeTruthy();
  expect(screen.getAllByText('Upload media')).toHaveLength(2);
  expect(screen.getAllByText(application.clientId)).toHaveLength(1);
  expect(screen.getAllByText(application.grantId)).toHaveLength(2);
});

it('never labels a revoked application as connected or invents reapproval', () => {
  render(<ConnectedApplicationsList
    applications={[{ ...application, status: 'revoked', canApprove: false }]}
    owner="operator@example.test"
  />);
  expect(screen.getByText('Revoked', { exact: true })).toBeTruthy();
  expect(screen.queryByText('Connected', { exact: true })).toBeNull();
  expect(screen.queryByRole('button', { name: /approve/i })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Revoke access' })).toBeNull();
  expect(screen.getByText('Open the application to request access again.'))
    .toBeTruthy();
});

it('offers explicit reapproval only for a current request', () => {
  render(<ConnectedApplicationsList
    applications={[{ ...application, status: 'revoked', canApprove: true }]}
    owner="operator@example.test"
  />);
  expect(screen.getByRole('button', { name: 'Approve again' })).toBeTruthy();
});

it('provides an honest empty inventory without creating a connection', () => {
  render(<ConnectedApplicationsList applications={[]} owner="owner@test" />);
  expect(screen.getByText('No connected applications')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /approve|revoke/i })).toBeNull();
});
