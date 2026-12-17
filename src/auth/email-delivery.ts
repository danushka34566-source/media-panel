import 'server-only';
import { randomUUID } from 'node:crypto';
import { runtimeConfiguration } from '@/configuration/runtime';

const RESEND_EMAILS_URL = 'https://api.resend.com/emails';
const RESEND_TEST_RECIPIENT = 'delivered@resend.dev';

type EmailMessage = {
  to: string
  subject: string
  text: string
  html?: string
};

const getResendConfiguration = async () => {
  const values = await runtimeConfiguration();
  return {
    apiKey: values.PANEL_EMAIL_ENABLED === '1' ? values.RESEND_API_KEY?.trim() : undefined,
    from: values.RESEND_FROM_EMAIL?.trim() || 'Media Panel <onboarding@resend.dev>',
  };
};

const postResendEmail = (
  apiKey: string,
  from: string,
  { to, subject, text, html, headers }: EmailMessage & { headers?: Record<string, string> },
  signal?: AbortSignal,
) => fetch(RESEND_EMAILS_URL, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ from, to: [to], subject, text, html, headers }),
  signal,
});

export const sendAuthEmail = async (message: EmailMessage) => {
  const { apiKey, from } = await getResendConfiguration();
  if (!apiKey) { throw new Error('Email verification is not configured'); }
  const response = await postResendEmail(
    apiKey, from, {
      ...message,
      // Keep separate verification requests out of the same Gmail conversation.
      headers: { 'X-Entity-Ref-ID': randomUUID() },
    }, AbortSignal.timeout(10_000),
  );
  if (!response.ok) { throw new Error('Unable to send verification email'); }
};

export const getLoginVerificationEmailError = async () => {
  const { apiKey, from } = await getResendConfiguration();
  if (!apiKey) {
    return 'Configure email delivery in panel settings before enabling sign-in verification.';
  }

  const sender = (from.match(/<([^<>]+)>$/)?.[1] ?? from).trim();
  const domain = sender.match(/^[^\s@<>]+@([^\s@<>]+\.[^\s@<>]+)$/)?.[1]
    .toLowerCase();
  if (!domain || domain === 'resend.dev' || domain.endsWith('.resend.dev')) {
    return 'Set RESEND_FROM_EMAIL to an address on a domain verified in Resend ' +
      'before enabling sign-in verification.';
  }

  const unavailable = 'Could not check email delivery with Resend. ' +
    'Try again before enabling sign-in verification.';
  try {
    // Resend delivers this test address internally without a real recipient.
    const response = await postResendEmail(apiKey, from, {
      to: RESEND_TEST_RECIPIENT,
      subject: 'Media Panel sign-in verification check',
      text: 'This is a simulated email delivery check for Media Panel.',
    }, AbortSignal.timeout(5_000));
    if (response.ok) { return; }
    if ([400, 401, 403, 422].includes(response.status)) {
      return 'Resend rejected the email delivery test. Check that RESEND_API_KEY ' +
        'can send from the verified domain in RESEND_FROM_EMAIL.';
    }
    return unavailable;
  } catch {
    return unavailable;
  }
};
