'use client';

import type { RefObject } from 'react';
import { useFormStatus } from 'react-dom';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from '@/components/ui/input-otp';

export default function AuthCodeField({ id, label, description, value, onChange, inputRef, disabled }: {
  id: string;
  label: string;
  description?: string;
  value: string;
  onChange: (value: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return <Field className="items-center text-center">
    <FieldLabel htmlFor={id} className="justify-center text-center">{label}</FieldLabel>
    {description && <FieldDescription id={`${id}-description`}>{description}</FieldDescription>}
    <InputOTP ref={inputRef} id={id} name={id} maxLength={6} pattern="[0-9]*"
      value={value} onChange={code => onChange(code.replace(/\D/g, '').slice(0, 6))}
      aria-describedby={description ? `${id}-description` : undefined}
      inputMode="numeric" autoComplete="one-time-code" pushPasswordManagerStrategy="none" disabled={pending || disabled}
      containerClassName="auth-code-input mx-auto max-w-full justify-center gap-3">
      <InputOTPGroup>{[0, 1, 2].map(index => <InputOTPSlot key={index} index={index} className="auth-code-slot" />)}</InputOTPGroup>
      <InputOTPSeparator aria-hidden="true" />
      <InputOTPGroup>{[3, 4, 5].map(index => <InputOTPSlot key={index} index={index} className="auth-code-slot" />)}</InputOTPGroup>
    </InputOTP>
  </Field>;
}
