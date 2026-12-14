'use client';

import { useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { Mail, Smartphone, ShieldCheck, Check, Fingerprint } from 'lucide-react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Button } from '@/components/ui/button';
import type { TwoFactorMethod } from '.';

const methods = {
  passkey: { title: 'Passkey', Icon: Fingerprint },
  authenticator: { title: 'Authenticator app', Icon: ShieldCheck },
  email: { title: 'Email', Icon: Mail },
  sms: { title: 'Mobile (SMS)', Icon: Smartphone },
};
const methodOrder = ['passkey', 'authenticator', 'email', 'sms'] as const;
export type VerificationMethod = TwoFactorMethod | 'passkey';

export default function AuthVerificationMethodPicker({
  name = 'twoFactorMethod', method, availableMethods, onChange, onPasskey, children, disabled,
}: {
  name?: string;
  method: VerificationMethod;
  availableMethods: TwoFactorMethod[];
  onChange: (method: TwoFactorMethod) => void;
  onPasskey?: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  const [showMethods, setShowMethods] = useState(false);
  const { pending } = useFormStatus();
  const configuredMethods = methodOrder.filter(option =>
    option === 'passkey' ? Boolean(onPasskey) : availableMethods.includes(option));
  return <>
    {method !== 'passkey' && <input type="hidden" name={name} value={method} />}
    {showMethods && configuredMethods.length > 1 ? <div className="flex flex-col gap-4">
      <p className="text-center text-sm text-muted-foreground">Choose how to verify</p>
      <ToggleGroup orientation="vertical" variant="primary" value={[method]} multiple={false}
        disabled={pending || disabled} aria-label="Verification methods" className="auth-method-options w-full"
        onValueChange={values => {
          if (pending || disabled) return;
          const next = values[0] as TwoFactorMethod | undefined;
          if (values[0] === 'passkey' && onPasskey) { setShowMethods(false);onPasskey();return; }
          if (next && next !== method && availableMethods.includes(next)) { onChange(next); setShowMethods(false); }
        }}>
        {configuredMethods.map(option => {
          const { title, Icon } = methods[option];
          return <ToggleGroupItem key={option} value={option} className="auth-method-option" aria-label={title}
            disabled={pending || disabled}
            onClick={() => {
              if (!pending && !disabled && option === method) {
                setShowMethods(false);
                if (option === 'passkey') onPasskey?.();
                else onChange(option);
              }
            }}>
            <Icon aria-hidden="true" data-icon="inline-start" />
            <span>{title}</span>
            {method === option && <Check aria-hidden="true" />}
          </ToggleGroupItem>;
        })}
      </ToggleGroup>
    </div> : <>
      {children}
      {configuredMethods.length > 1 && <Button variant="link" type="button" disabled={pending || disabled}
        className="auth-method-link mx-auto flex" onClick={() => setShowMethods(true)}>View other verification methods</Button>}
    </>}
  </>;
}
