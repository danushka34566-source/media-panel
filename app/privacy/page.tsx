import type { Metadata } from 'next';
import LegalPage from '@/app/LegalPage';

export const metadata: Metadata = { title: 'Privacy Policy | Nileframe' };

export default function PrivacyPage() {
  return <LegalPage title="Privacy Policy" introduction="Nileframe can be self-hosted by different operators. This policy describes the information handled by the application. The operator of this installation chooses its hosting, integrations, enabled features and retention settings, and is responsible for how this installation uses personal information.">
    <section>
      <h2>Information the service handles</h2>
      <p>Account information includes your first and last name, email, username, profile details, local role, account status and sign-in settings. Optional verification features can use a phone number. The service also handles media you upload, its metadata, organisation and sharing settings, and records of uploads, processing, administration and security events. Media and metadata can include information about other people or locations.</p>
    </section>
    <section>
      <h2>How information is used</h2>
      <p>Information is used to create and secure accounts, verify sign-ins, apply access permissions, store and process media, show available panels, support uploads, and investigate operational or security problems. Where a legal basis is required, the operator is responsible for communicating the basis that applies to this installation, such as providing a requested service, security interests, legal obligations, or consent for optional uses that require it.</p>
    </section>
    <section>
      <h2>Connected dashboard and panel accounts</h2>
      <p>When an administrator enables a dashboard connection, this panel shares directory and access information, including names, email, panel username, membership role, status and available sign-in methods. This allows the dashboard to create or match an account and list accessible panels. Panel password hashes and authenticator secrets are not copied to the dashboard. Local panel permissions continue to determine what you can do. Unlinking a panel does not erase its local account, media or all previously synced records.</p>
    </section>
    <section>
      <h2>Sign-in, delivery and storage providers</h2>
      <p>If enabled and selected, Google sign-in supplies account identifiers, verified email and profile information. Configured email or SMS providers receive the destination and messages needed to deliver verification codes. Hosting, storage and processing providers handle requests and content needed to run their configured features. Each independently hosted panel or dashboard may use different providers and locations. Ask the operator which services and transfer safeguards apply here.</p>
    </section>
    <section>
      <h2>Cookies, device storage and analytics</h2>
      <p>The application uses cookies and local device storage for sign-in sessions, security, preferences and supported upload recovery. The desktop application also stores session and queue information on your device. Hosting analytics, performance monitoring or additional page scripts may be enabled by the operator. The operator is responsible for explaining those optional tools and obtaining any consent required before using them. The sign-in notice is not consent to unrelated tracking.</p>
    </section>
    <section>
      <h2>Visibility, security and retention</h2>
      <p>Information is available according to panel permissions and the visibility settings applied to content. Administrators and configured service providers may access information necessary to operate their services. Accounts, media, directory records and logs are retained while needed for the installation, incident handling or applicable obligations; backup and history retention depend on the operator’s settings. Removing a link does not automatically delete copies held by another service or in backups. No service can guarantee absolute security.</p>
    </section>
    <section>
      <h2>Your choices and requests</h2>
      <p>You can edit supported profile details and manage available account links in the application. Depending on applicable law, you may request access, correction, export or deletion of personal information, object to or restrict certain uses, or withdraw consent for optional uses. Contact the administrator who provided access to this installation to make a request or ask about retention and providers. Identity checks may be needed. You may also raise a concern with the relevant data-protection authority where applicable.</p>
    </section>
    <section>
      <h2>Changes to this policy</h2>
      <p>The policy may be updated when the application or its data practices change. The date above identifies this version. The operator is responsible for providing any additional information and notices required for its deployment.</p>
    </section>
  </LegalPage>;
}
