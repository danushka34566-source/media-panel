import type { Metadata } from 'next';
import Link from 'next/link';
import LegalPage from '@/app/LegalPage';

export const metadata: Metadata = { title: 'Terms of Service | Nileframe' };

export default function TermsPage() {
  return <LegalPage title="Terms of Service" introduction="These terms apply to your use of this Nileframe installation and its connected features. The person or organisation running this installation is referred to as the operator.">
    <section>
      <h2>Using the service</h2>
      <p>By continuing to sign in or create an account, you agree to these terms. Use the service only if you can enter a binding agreement under the laws that apply to you, or have any required permission from a parent, guardian or authorised organisation.</p>
    </section>
    <section>
      <h2>Your account and access</h2>
      <p>Provide accurate account information, keep your sign-in methods secure, and tell the operator if you suspect unauthorised access. Your permissions depend on the role assigned to you in each panel. A dashboard account, a linked panel or a desktop session does not grant additional panel permissions.</p>
    </section>
    <section>
      <h2>Your media and other content</h2>
      <p>You keep the rights you hold in content you upload. You must have permission to upload, process and share that content, including any personal information it contains. You authorise the operator and its configured service providers to store, process and display it as needed to provide the features and sharing settings you choose. Review the audience and metadata of content before sharing it.</p>
    </section>
    <section>
      <h2>Acceptable use</h2>
      <p>Do not upload unlawful content, infringe another person’s rights, distribute malicious software, interfere with the service, evade access controls, or access accounts or content without permission. Do not use automated access in ways that disrupt other users or exceed limits set by the operator.</p>
    </section>
    <section>
      <h2>Connected panels and desktop features</h2>
      <p>Administrators may connect independently operated panels to the Nileframe dashboard. Availability, local roles, processing, uploads and integrations depend on each panel’s settings. Unlinking a panel changes the account connection and does not itself delete your account or uploaded media. Third-party services may have their own terms.</p>
    </section>
    <section>
      <h2>Availability and account restrictions</h2>
      <p>The operator may update the service, perform maintenance, change enabled features, or restrict access to address misuse, security issues or legal obligations. The service is provided as available, without a promise of uninterrupted access or permanent storage. Keep copies of content you need to retain. Nothing in these terms excludes rights or responsibilities that applicable law does not allow to be excluded.</p>
    </section>
    <section>
      <h2>Privacy, questions and changes</h2>
      <p>The <Link href="/privacy">Privacy Policy</Link> describes the information used by this service. For account, content or privacy requests, contact the administrator who provided access to this installation. These terms may change as the service changes. The date above identifies the current version; the operator is responsible for any notice or agreement required by applicable law.</p>
    </section>
  </LegalPage>;
}
