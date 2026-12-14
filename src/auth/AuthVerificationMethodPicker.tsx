'use client';

import { useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { Mail, Smartphone, ShieldCheck, Check, Fingerprint } from 'lucide-react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Button } from '@/components/ui/button';
import type { TwoFactorMethod } from '.';

const methods = {
  authenticator: { title: 'Authenticator app', Icon: ShieldCheck },
  email: { title: 'Email', Icon: Mail },
  sms: { title: 'Text message', Icon: Smartphone },
};

export default function AuthVerificationMethodPicker({
  name = 'twoFactorMethod', method, availableMethods, onChange, onPasskey, children, disabled,
}: {
  name?: string;
  method: TwoFactorMethod;
  availableMethods: TwoFactorMethod[];
  onChange: (method: TwoFactorMethod) => void;
  onPasskey?: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  const [showMethods, setShowMethods] = useState(false);
  const { pending } = useFormStatus();
  const hasAlternatives = availableMethods.length + (onPasskey ? 1 : 0) > 1;
  return <>
    <input type="hidden" name={name} value={method} />
    {showMethods && hasAlternatives ? <div className="flex flex-col gap-4">
      <p className="text-center text-sm text-muted-foreground">Choose how to verify</p>
      <ToggleGroup orientation="vertical" variant="primary" value={[method]} multiple={false}
        disabled={pending || disabled} aria-label="Verification methods" className="auth-method-options w-full"
        onValueChange={values => {
          const next = values[0] as TwoFactorMethod | undefined;
          if (values[0] === 'passkey' && onPasskey) { setShowMethods(false);onPasskey();return; }
          if (next && next !== method && availableMethods.includes(next)) { onChange(next); setShowMethods(false); }
        }}>
        {availableMethods.map(option => {
          const { title, Icon } = methods[option];
          return <ToggleGroupItem key={option} value={option} className="auth-method-option" aria-label={title}
            onClick={() => {
              if (option === method) { onChange(option); setShowMethods(false); }
            }}>
            <Icon aria-hidden="true" data-icon="inline-start" />
            <span>{title}</span>
            {method === option && <Check aria-hidden="true" />}
          </ToggleGroupItem>;
        })}
        {onPasskey && <ToggleGroupItem value="passkey" className="auth-method-option" aria-label="Passkey">
          <Fingerprint aria-hidden="true" data-icon="inline-start" /><span>Passkey</span>
        </ToggleGroupItem>}
      </ToggleGroup>
    </div> : <>
      {children}
      {hasAlternatives && <Button variant="link" type="button" disabled={pending || disabled}
        className="auth-method-link mx-auto flex" onClick={() => setShowMethods(true)}>View other verification methods</Button>}
    </>}
  </>;
}
