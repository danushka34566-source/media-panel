import Link from 'next/link';
import { AppWindow, ArrowRight, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  approveProject,
  revokeProject,
} from '@/integrations/authorization/actions';
import AccessSubmitButton from './AccessSubmitButton';

export type ApplicationAccess = {
  requestId: string;
  clientId: string;
  name: string;
  grantId: string;
  scopes: string[];
  status: 'connected' | 'pending' | 'revoked';
  canApprove: boolean;
  dashboardOrigin?: string;
  installationId?: string;
};

const scopeLabels: Record<string, string> = {
  'media:upload': 'Upload media',
  'media:metadata': 'Synchronize metadata',
};

export function AccessStatus({ value }: {
  value: ApplicationAccess['status'];
}) {
  return <Badge variant={value === 'connected' ? 'secondary' : 'outline'}>
    {value === 'connected' && <ShieldCheck data-icon="inline-start" />}
    {value === 'connected' ? 'Connected' : value === 'revoked'
      ? 'Revoked' : 'Approval required'}
  </Badge>;
}

export function AccessScopes({ scopes }: { scopes: string[] }) {
  return <div className="flex flex-wrap gap-1.5" aria-label="Permissions">
    {scopes.map(scope => <Badge key={scope} variant="outline">
      {scopeLabels[scope] ?? scope}
    </Badge>)}
    {!scopes.length && <span className="text-sm text-muted-foreground">
      No permissions requested
    </span>}
  </div>;
}

export default function ConnectedApplicationsList({
  applications,
  owner,
}: {
  applications: ApplicationAccess[];
  owner: string;
}) {
  if (!applications.length) return <Empty>
    <EmptyHeader>
      <EmptyMedia variant="icon"><AppWindow /></EmptyMedia>
      <EmptyTitle>No connected applications</EmptyTitle>
      <EmptyDescription>
        Applications appear here when they request access to this panel
        under your account.
      </EmptyDescription>
    </EmptyHeader>
  </Empty>;
  return <ul className="overflow-hidden rounded-lg border">
    {applications.map(application => <li
      key={application.clientId + application.requestId}
      className="flex flex-col gap-4 border-b p-4 last:border-b-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2 className="break-words text-base font-medium">
            {application.name}
          </h2>
          <p className="text-sm text-muted-foreground">
            Panel account: {owner}
          </p>
        </div>
        <AccessStatus value={application.status} />
      </div>
      <AccessScopes scopes={application.scopes} />
      <details className="min-w-0 text-sm">
        <summary className="w-fit cursor-pointer text-muted-foreground">
          Connection details
        </summary>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          {[
            ['Client ID', application.clientId],
            ['Dashboard grant', application.grantId],
            ['Access dashboard', application.dashboardOrigin],
            ['Panel installation', application.installationId],
          ].filter(([, value]) => value).map(([label, value]) =>
            <div key={label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-1 break-all font-mono text-xs">{value}</dd>
            </div>)}
        </dl>
      </details>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="ghost"
          size="sm"
          render={<Link
            href={'/integrations/approve?request=' + application.requestId}
          />}
        >
          View access
          <ArrowRight data-icon="inline-end" />
        </Button>
        {application.status === 'connected' ? <form action={revokeProject}>
          <input type="hidden" name="request" value={application.requestId} />
          <AccessSubmitButton revoke pendingLabel="Revoking access">
            Revoke access
          </AccessSubmitButton>
        </form> : application.canApprove ? <form action={approveProject}>
          <input type="hidden" name="request" value={application.requestId} />
          <AccessSubmitButton pendingLabel="Approving application">
            {application.status === 'revoked'
              ? 'Approve again' : 'Approve application'}
          </AccessSubmitButton>
        </form> : <span className="text-sm text-muted-foreground">
          Open the application to request access again.
        </span>}
      </div>
    </li>)}
  </ul>;
}
