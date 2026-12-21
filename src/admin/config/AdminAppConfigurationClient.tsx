'use client';

import GroupSettings from '@/groups/GroupSettings';
import type { GroupCatalog } from '@/groups';


import {
  ComponentProps,
  Fragment,
  JSX,
  ReactNode,
  useEffect,
  useRef,
  useState,
  useTransition,
} from 'react';
import ChecklistRow from '@/components/ChecklistRow';
import ChecklistGroup from '@/components/ChecklistGroup';
import { AppConfiguration } from '@/app/config';
import StatusIcon from '@/components/StatusIcon';
import type { testConnectionsAction } from '@/admin/actions';
import ErrorNote from '@/components/ErrorNote';
import AdminLink from '@/admin/AdminLink';
import ScoreCardContainer from '@/components/ScoreCardContainer';


import clsx from 'clsx/lite';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  PATH_ADMIN_SETTINGS,
  PATH_FEED_JSON,
  PATH_RSS_XML,
} from '@/app/path';
import { APP_DEFAULT_SORT_BY, DEFAULT_SORT_BY_OPTIONS } from '@/media/sort';
import {
  AdminConfigSection,
  ConfigSectionKey,
  getAdminConfigSections,
} from '.';


import { getOrderedKeyListStatus } from '@/utility/key';
import { DEFAULT_SOCIAL_KEYS, SOCIAL_KEYS } from '@/social';
import MaskedScroll from '@/components/MaskedScroll';
import { IoLink } from 'react-icons/io5';
import type { ProcessingSettings } from '@/processing/settings-schema';
import SiteAccessConfigurationForm from './SiteAccessConfigurationForm';
import StaticOptimizationForm from './StaticOptimizationForm';
import type { SiteAccessSettings } from '@/auth/site-access-schema';
import ConfigurationEditor, { type ConfigurationView } from '@/configuration/ConfigurationEditor';
import ConfigurationSettingsDialog from './ConfigurationSettingsDialog';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { LoaderCircle } from 'lucide-react';
import catalog from '../../../configuration/catalog.cjs';
import { saveConfigurationAction } from '@/configuration/actions';

type SettingsDialog = {
  title: string;
  kind: 'fields' | 'access' | 'processing' | 'groups' | 'static';
  keys?: string[];
};

const inlineToggleLabels: Record<string, string> = {
  PANEL_HEADER_GLASS_ENABLED: 'Glassy effects',
  PANEL_MEDIA_REFERENCE_CODES_ENABLED: 'Reference codes',
  NEXT_PUBLIC_UNIQUE_MEDIA_NAMES: 'Unique media filenames',
  NEXT_PUBLIC_BLUR_DISABLED: 'Image blur',
  NEXT_PUBLIC_HIDE_CATEGORIES_ON_MOBILE: 'Show on mobile',
  NEXT_PUBLIC_HIDE_CATEGORY_IMAGE_HOVERS: 'Show image hovers',
  NEXT_PUBLIC_EXHAUSTIVE_SIDEBAR_CATEGORIES: 'Collapsible sidebar',
  NEXT_PUBLIC_HIDE_TAGS_WITH_ONE_MEDIA: 'Hide tags with only one media item',
  NEXT_PUBLIC_HIDE_KEYBOARD_SHORTCUT_TOOLTIPS: 'Show keyboard shortcut tooltips',
  NEXT_PUBLIC_HIDE_EXIF_DATA: 'Show EXIF data',
  NEXT_PUBLIC_HIDE_ZOOM_CONTROLS: 'Show zoom controls',
  NEXT_PUBLIC_HIDE_TAKEN_AT_TIME: 'Show taken at time',
  NEXT_PUBLIC_HIDE_REPO_LINK: 'Show repo link',
};
// These rows describe the enabled feature; their stored flags disable it.
const invertedToggles = new Set([
  'NEXT_PUBLIC_BLUR_DISABLED',
  'NEXT_PUBLIC_HIDE_CATEGORIES_ON_MOBILE',
  'NEXT_PUBLIC_HIDE_CATEGORY_IMAGE_HOVERS',
  'NEXT_PUBLIC_EXHAUSTIVE_SIDEBAR_CATEGORIES',
  'NEXT_PUBLIC_HIDE_KEYBOARD_SHORTCUT_TOOLTIPS',
  'NEXT_PUBLIC_HIDE_EXIF_DATA',
  'NEXT_PUBLIC_HIDE_ZOOM_CONTROLS',
  'NEXT_PUBLIC_HIDE_TAKEN_AT_TIME',
  'NEXT_PUBLIC_HIDE_REPO_LINK',
]);

export default function AdminAppConfigurationClient({
  // Storage
  hasDatabase,
  postgresProvider,
  isPostgresSslEnabled,
  postgresSslMode,

  hasDriveStorage,
  hasCloudflareR2Storage,
  currentStorage,
  // Auth
  hasAuthSecret,
  // Content
  locale,
  hasLocale,
  domain,
  hasDomain,
  metaTitle,
  isMetaTitleConfigured,
  metaDescription,
  isMetaDescriptionConfigured,
  pageAbout,
  hasPageAbout,
  // Performance
  isStaticallyOptimized,

  areUniqueMediaNamesEnabled,
  hasImageQuality,
  imageQuality,
  isBlurEnabled,
  // AI




  // Location services

  // Categories
  showCategoriesOnMobile,
  showCategoryImageHover,
  collapseSidebarCategories,
  hideTagsWithOneMedia,
  // Sort
  hasDefaultSortBy,
  defaultSortBy,
  hasNavSortControl,
  navSortControl,





  // Display
  showKeyboardShortcutTooltips,
  showExifInfo,
  showZoomControls,
  showTakenAtTimeHidden,
  showRepoLink,
  // Grid
  isGridHomepageEnabled,
  // Design
  hasDefaultTheme,
  defaultTheme,




  // Settings

  arePublicDownloadsEnabled,
  hasSocialKeys,
  socialKeys,
  areSiteFeedsEnabled,

  // Scripts & Analytics
  hasPageScriptUrls,
  pageScriptUrls,
  // Internal
  areInternalToolsEnabled,
  areAdminDebugToolsEnabled,
  isAdminSqlDebugEnabled,
  // Auth
  groupCatalog,
  configuration: initialConfiguration,
  // Connection status
  connectionErrors,
  // Component props
  simplifiedView,
  isAnalyzingConfiguration,
  processingSettings,
  applicationSettings,
  siteAccessSettings,
}: AppConfiguration & {
  groupCatalog?: GroupCatalog
  configuration?: ConfigurationView
  secret: string
  connectionErrors?: Awaited<ReturnType<typeof testConnectionsAction>>
  simplifiedView?: boolean
  isAnalyzingConfiguration?: boolean
  processingSettings?: ProcessingSettings
  processingConnectionSettings?: {
    orchestratorBaseUrl?: string
    hasOrchestratorSecret: boolean
    hasProcessorSecret: boolean
    isConfigured: boolean
    usingEnvironmentFallback: boolean
  }
  applicationSettings?: {
    staticMediaPages: boolean
    staticMediaOgImages: boolean
    staticMediaCategories: boolean
    staticMediaCategoryOgImages: boolean
  }
  siteAccessSettings?: SiteAccessSettings
}) {
  const router = useRouter();
  const [hasScrolled, setHasScrolled] = useState(false);
  const [isRetryingConnections, startConnectionRetry] = useTransition();
  const [updatedConfiguration, setUpdatedConfiguration] = useState<ConfigurationView>();
  const configuration = updatedConfiguration && (!initialConfiguration ||
    updatedConfiguration.revision > initialConfiguration.revision)
    ? updatedConfiguration : initialConfiguration;
  const [dialog, setDialog] = useState<SettingsDialog>();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogSession, setDialogSession] = useState(0);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [isFinishing, finishSetup] = useTransition();
  const [completionError, setCompletionError] = useState('');
  const [savingToggle, setSavingToggle] = useState<string>();
  const [toggleError, setToggleError] = useState<{ key: string; message: string }>();
  const toggleInFlight = useRef(false);
  const controlsBusy = dialogBusy || isFinishing || Boolean(savingToggle);
  const openDialog = (selected: SettingsDialog) => {
    if (controlsBusy || toggleInFlight.current) return;
    setDialog(selected); setDialogSession(value => value + 1); setDialogOpen(true);
  };
  const toggleStatus = (key: string, fallback: boolean) => configuration
    ? (configuration.values[key] === '1') !== invertedToggles.has(key)
    : fallback;
  const saveToggle = async (key: string, checked: boolean) => {
    if (!configuration || controlsBusy || toggleInFlight.current) return;
    toggleInFlight.current = true;
    setSavingToggle(key); setToggleError(undefined);
    try {
      const enabled = checked !== invertedToggles.has(key);
      const result = await saveConfigurationAction(configuration.revision,
        { [key]: enabled ? '1' : '0' }, [], false);
      if (result.error) setToggleError({ key, message: result.error });
      else if (result.configuration) setUpdatedConfiguration(result.configuration);
    } catch {
      setToggleError({ key, message: 'Could not save this setting. Try again.' });
    } finally {
      toggleInFlight.current = false;
      setSavingToggle(undefined);
    }
  };
  const isCheckingConnections =
    isAnalyzingConfiguration || isRetryingConnections;
  const connectionChecksFailed =
    !isAnalyzingConfiguration && !connectionErrors;
  const {
    databaseError,
    driveStorageError,
    cloudflareR2StorageError,

  } = connectionErrors ?? {};
  const hasPrimaryStorageProvider =
    hasDriveStorage || hasCloudflareR2Storage;
  const activeStorageError = currentStorage === 'drive'
    ? driveStorageError
    : cloudflareR2StorageError;
  const isConnectionHealthy = (configured: boolean, error?: string) =>
    configured && Boolean(connectionErrors) && !error;
  const renderConfigForm = (form: ReactNode) => isAnalyzingConfiguration
    ? <p role="status" className="text-sm text-dim">Loading settings…</p>
    : form || <ErrorNote>
      Unable to load saved settings. Reload the page to try again.
    </ErrorNote>;

  useEffect(() => {
    const handleScroll = () => { setHasScrolled(true); };
    window.addEventListener('scroll', handleScroll);
    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  const renderContent = (content?: ReactNode) => content
    ? <div className={clsx(
      'my-1 px-2 py-1',
      'bg-dim rounded-lg',
    )}>
      {content}
    </div>
    : null;

  const renderEnvVars = (variables: string[]) => {
    const keys = [...variables,
      ...(variables.includes('DRIVE_STORAGE_API_KEY') ? ['NEXT_PUBLIC_DRIVE_ENABLED'] : []),
      ...(variables.includes('CLOUDFLARE_R2_ACCESS_KEY') ? ['NEXT_PUBLIC_R2_ENABLED'] : []),
    ];
    const fields = catalog.filter(field => keys.includes(field.key) && !field.managed);
    if (!fields.length) return null;
    const label = fields.length === 1 ? fields[0].label
      : variables.includes('DRIVE_STORAGE_API_KEY') ? 'Drive storage' : 'Cloudflare R2 storage';
    const toggle = fields.length === 1 && fields[0].type === 'boolean' ? fields[0] : undefined;
    const error = toggleError?.key === toggle?.key ? toggleError : undefined;
    return <div className="pt-1 flex flex-wrap items-center gap-2">
      {toggle ? <>
        <Switch aria-label={inlineToggleLabels[toggle.key] ?? label}
          checked={toggleStatus(toggle.key, false)} disabled={!configuration || controlsBusy}
          aria-busy={savingToggle === toggle.key}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `toggle-error-${toggle.key}` : undefined}
          onCheckedChange={checked => { void saveToggle(toggle.key, checked); }} />
        {savingToggle === toggle.key && <LoaderCircle className="size-3.5 animate-spin text-dim"
          role="status" aria-label="Saving setting" />}
      </> : <Button type="button" size="sm" variant="outline"
        aria-label={`Edit ${label}`} disabled={!configuration || controlsBusy}
        onClick={() => openDialog({ kind: 'fields', title: `Edit ${label}`,
          keys: fields.map(field => field.key) })}>Edit</Button>}
      {fields.some(field => configuration?.pendingBuild.includes(field.key)) &&
        <span className="text-xs text-dim">Saved changes need a rebuild</span>}
      {error && <div className="basis-full flex flex-col items-start gap-1">
        <p role="alert" id={`toggle-error-${error.key}`} className="text-xs text-destructive">{error.message}</p>
        {error.message.includes('another session') && <Button type="button" size="sm" variant="outline"
          onClick={() => window.location.reload()}>Reload settings</Button>}
      </div>}
    </div>;
  };
  const renderManage = (title: string, kind: SettingsDialog['kind'], keys?: string[]) =>
    <div className="pt-1"><Button type="button" size="sm" variant="outline"
      aria-label={`Manage ${title}`} disabled={controlsBusy || (kind === 'fields' && !configuration)}
      onClick={() => openDialog({ title, kind, keys })}>Manage</Button></div>;

  const renderSubStatus = (
    type: ComponentProps<typeof StatusIcon>['type'],
    label: ReactNode,
    iconClassName = 'translate-y-[3.5px]',
  ) =>
    <div className="flex gap-2 translate-x-[-2.5px]">
      <StatusIcon {...{ type, className: iconClassName }} />
      <span className="min-w-0">
        {label}
      </span>
    </div>;

  const renderConnectionSubStatus = (provider: string, error?: string) => {
    if (isCheckingConnections) {
      return renderSubStatus('optional', `${provider}: checking connection`);
    }
    if (connectionChecksFailed) {
      return renderSubStatus(
        'warning',
        `${provider}: connection status unknown`,
      );
    }
    return error
      ? renderSubStatus('missing', `${provider}: connection failed`)
      : renderSubStatus('checked', `${provider}: connected`);
  };

  const renderSubStatusWithEnvVar = (
    type: ComponentProps<typeof StatusIcon>['type'],
    variable: string,
  ) =>
    renderSubStatus(
      type,
      renderEnvVars([variable]),
      'translate-y-[7px]',
    );

  const renderOrderedKeyList = (
    selectedKeys: string[],
    acceptedKeys: readonly string[],
  ) =>
    <div>
      {getOrderedKeyListStatus({ selectedKeys, acceptedKeys })
        .map(({ label, selected }) =>
          <Fragment key={label}>
            {renderSubStatus(
              selected ? 'checked' : 'optional',
              selected
                ? label
                : <span className="text-dim">{label}</span>,
            )}
          </Fragment>)}
    </div>;

  const renderError = ({
    connection,
    message,
  }: {
    connection?: { provider: string, error: string }
    message?: string
  }) =>
    <ErrorNote className="mt-2 mb-3">
      {connection && <>
        {connection.provider} connection error: {`"${connection.error}"`}
      </>}
      {message}
    </ErrorNote>;

  const renderLink = (href: string, children?: ReactNode) =>
    <Link
      href={href}
      className="underline underline-offset-3 hover:no-underline"
      target="_blank"
    >
      {children || href}
    </Link>;

  const renderCommaSeparatedList = (items: string[]) =>
    <>
      {'"'}
      {items.map((item, index) => <Fragment key={index}>
        {item}{index < items.length - 1 ? <>,&#8203;</> : <></>}
      </Fragment>)}
      {'"'}
    </>;

  const renderGroupContent = (key: ConfigSectionKey): JSX.Element => {
    switch (key) {
      case 'Storage':
        return <>
          <ChecklistRow
            title={hasDatabase && isCheckingConnections
              ? 'Testing database connection'
              : 'Setup database'}
            status={isConnectionHealthy(hasDatabase, databaseError)}
            isPending={hasDatabase && isCheckingConnections}
            showWarning={hasDatabase && connectionChecksFailed}
          >
            {databaseError && renderError({
              connection: { provider: 'Database', error: databaseError},
            })}
            {hasDatabase
              ? renderConnectionSubStatus(
                postgresProvider === 'supabase'
                  ? 'Supabase Postgres'
                  : 'Neon Postgres',
                databaseError,
              )
              : renderSubStatus('missing', <>
                Postgres:
                {' '}
                <AdminLink
                // eslint-disable-next-line max-len
                  href="https://vercel.com/docs/postgres#create-a-postgres-database"
                  externalIcon
                >
                  create database
                </AdminLink>
                {' '}
                and connect to project
              </>)}
            <p>The connection uses the deployment database URL.</p>
            <div className="mt-2 text-sm leading-relaxed text-dim">
              {postgresProvider === 'supabase'
                ? isPostgresSslEnabled
                  ? 'SSL enabled for Supabase (manual override).'
                  : postgresSslMode === 'manual'
                    ? 'SSL disabled for Supabase (manual override).'
                    : 'SSL disabled automatically for Supabase pooler compatibility.'
                : isPostgresSslEnabled
                  ? postgresSslMode === 'manual'
                    ? 'SSL enabled for Neon (manual override).'
                    : 'SSL enabled automatically for Neon.'
                  : 'SSL disabled for Neon (manual override).'}
            </div>
            <div className="mt-3">
              <AdminLink href={`${PATH_ADMIN_SETTINGS}/storage-cleanup`}>
                Audit and clean storage objects
              </AdminLink>
            </div>
          </ChecklistRow>
          <ChecklistRow
            title={hasPrimaryStorageProvider && isCheckingConnections
              ? 'Testing storage connections'
              : 'Setup storage'}
            status={isConnectionHealthy(
              hasPrimaryStorageProvider,
              activeStorageError,
            )}
            isPending={hasPrimaryStorageProvider && isCheckingConnections}
            showWarning={hasPrimaryStorageProvider && connectionChecksFailed}
          >
            {currentStorage === 'drive' && driveStorageError && renderError({
              connection: { provider: 'Drive', error: driveStorageError},
            })}
            {currentStorage === 'cloudflare-r2' &&
            cloudflareR2StorageError && renderError({
              connection: {
                provider: 'Cloudflare R2',
                error: cloudflareR2StorageError,
              },
            })}
            <div>
              {hasDriveStorage
                ? <>
                  {renderConnectionSubStatus('Drive', driveStorageError)}
                  {renderEnvVars([
                    'DRIVE_STORAGE_BASE_URL',
                    'DRIVE_STORAGE_API_KEY',
                    'NEXT_PUBLIC_DRIVE_STORAGE_PROJECT_ID',
                    'NEXT_PUBLIC_DRIVE_STORAGE_BUCKET',
                  ])}
                </>
                : renderSubStatus('optional', <>
                  <div>
                    <div>Drive: add storage credentials</div>
                    {renderEnvVars([
                      'DRIVE_STORAGE_BASE_URL',
                      'DRIVE_STORAGE_API_KEY',
                      'NEXT_PUBLIC_DRIVE_STORAGE_PROJECT_ID',
                      'NEXT_PUBLIC_DRIVE_STORAGE_BUCKET',
                    ])}
                  </div>
                </>,
                )}
              {hasCloudflareR2Storage
                ? currentStorage === 'cloudflare-r2'
                  ? <>
                    {renderConnectionSubStatus(
                      'Cloudflare R2',
                      cloudflareR2StorageError,
                    )}
                    {renderEnvVars([
                      'CLOUDFLARE_R2_ACCESS_KEY',
                      'CLOUDFLARE_R2_SECRET_ACCESS_KEY',
                      'NEXT_PUBLIC_CLOUDFLARE_R2_ACCOUNT_ID',
                      'NEXT_PUBLIC_CLOUDFLARE_R2_BUCKET',
                      'NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN',
                    ])}
                  </>
                  : renderSubStatus(
                    'optional',
                    'Cloudflare R2: configured (Drive has priority)',
                  )
                : renderSubStatus('optional', <>
                  <div>
                    <div>Cloudflare R2: add bucket credentials</div>
                    {renderEnvVars([
                      'CLOUDFLARE_R2_ACCESS_KEY',
                      'CLOUDFLARE_R2_SECRET_ACCESS_KEY',
                      'NEXT_PUBLIC_CLOUDFLARE_R2_ACCOUNT_ID',
                      'NEXT_PUBLIC_CLOUDFLARE_R2_BUCKET',
                      'NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN',
                    ])}
                  </div>
                </>)}
            </div>
          </ChecklistRow>
        </>;
      case 'Authentication':
        return <>
          <ChecklistRow
            title={!hasAuthSecret && isAnalyzingConfiguration
              ? 'Generating secret'
              : 'Setup auth'}
            status={hasAuthSecret}
            isPending={!hasAuthSecret && isAnalyzingConfiguration}
          >
            Authentication uses a private, database-managed secret.
          </ChecklistRow>
          <ChecklistRow title="Site access" status={Boolean(siteAccessSettings)}>
            <p>Manage site visibility, sign-in verification and registration approvals.</p>
            {renderManage('Site access', 'access')}
          </ChecklistRow>
          <ChecklistRow title="Google sign-in" optional
            status={configuration?.values.PANEL_GOOGLE_ENABLED === '1'}>
            <p>Manage Google sign-in and its credentials.</p>
            {renderManage('Google sign-in', 'fields', catalog.filter(field => field.section === 'auth').map(field => field.key))}
          </ChecklistRow>
          <ChecklistRow title="Email delivery" optional
            status={configuration?.values.PANEL_EMAIL_ENABLED === '1'}>
            <p>Configure Resend for account and verification emails.</p>
            {renderManage('Email delivery', 'fields', catalog.filter(field => field.section === 'email').map(field => field.key))}
          </ChecklistRow>
          <ChecklistRow title="GitHub workers" optional status={Boolean(configuration?.values.GITHUB_CLIENT_ID && configuration?.configuredSecrets.includes('GITHUB_CLIENT_SECRET'))}>
            <p>Manage the OAuth App credentials used by your GitHub processors.</p>
            {renderManage('GitHub workers', 'fields', catalog.filter(field => field.section === 'github').map(field => field.key))}
          </ChecklistRow>
          <ChecklistRow title="SMS delivery" optional
            status={configuration?.values.PANEL_SMS_ENABLED === '1'}>
            <p>Configure Text.lk for mobile verification.</p>
            {renderManage('SMS delivery', 'fields', catalog.filter(field => field.section === 'sms').map(field => field.key))}
          </ChecklistRow>
        </>;
      case 'Processing':
        return <ChecklistRow title="Backend processing" status={Boolean(processingSettings)}>
          <p>Manage processing, runner accounts and queue activity in Workers.</p>
          <Button variant="outline" size="sm" render={<Link href="/admin/workers" />}>Open Workers</Button>
        </ChecklistRow>;
      case 'Content':
        return <>
          <ChecklistRow
            title="Configure language"
            status={hasLocale}
            optional
          >
            {renderContent(locale)}
            Choose the language used throughout the panel.
            {renderEnvVars(['NEXT_PUBLIC_LOCALE'])}
          </ChecklistRow>
          <ChecklistRow
            title="Configure domain"
            status={hasDomain}
          >
            {renderContent(domain)}
            Used in absolute links and navigation when no title is set.
            {renderEnvVars(['NEXT_PUBLIC_DOMAIN'])}
          </ChecklistRow>
          <ChecklistRow
            title="Meta title"
            status={isMetaTitleConfigured}
            showWarning
          >
            {renderContent(metaTitle)}
            The title used in search results and the browser tab.
            {renderEnvVars(['NEXT_PUBLIC_META_TITLE'])}
          </ChecklistRow>
          {!simplifiedView && <>
            <ChecklistRow
              title="Meta description"
              status={isMetaDescriptionConfigured}
              optional
            >
              {renderContent(metaDescription)}
              The description shown in search results.
              {renderEnvVars(['NEXT_PUBLIC_META_DESCRIPTION'])}
            </ChecklistRow>
            <ChecklistRow
              title="Page about"
              status={hasPageAbout}
              optional
            >
              {hasPageAbout && renderContent(pageAbout)}
              The about text shown in the sidebar.
              {renderEnvVars(['NEXT_PUBLIC_PAGE_ABOUT'])}
            </ChecklistRow>
          </>}
        </>;
      case 'Performance':
        return <>
          <ChecklistRow
            title="Static optimization"
            status={isStaticallyOptimized}
            optional
          >
            <p>
              Choose the public page and social-image types that should be
              generated at build time. Disabled types are generated on demand
              and revalidated normally.
            </p>
            {renderManage('Static optimization', 'static')}
          </ChecklistRow>

          <ChecklistRow
            title="Unique media filenames"
            status={toggleStatus('NEXT_PUBLIC_UNIQUE_MEDIA_NAMES', areUniqueMediaNamesEnabled)}
            optional
          >
            Store new uploads and synced media with a generated 12-digit filename. When
            disabled, the original filename is kept and suffixed with a
            generated 12-digit id:
            {renderEnvVars(['NEXT_PUBLIC_UNIQUE_MEDIA_NAMES'])}
          </ChecklistRow>
          <ChecklistRow
            title={`Image quality: ${imageQuality}`}
            status={hasImageQuality}
            optional
          >
            Control the quality of large photos from 1 to 100
            ({'"100"'} represents highest quality/largest size):
            {renderEnvVars(['NEXT_PUBLIC_IMAGE_QUALITY'])}
          </ChecklistRow>
          <ChecklistRow
            title="Image blur"
            status={toggleStatus('NEXT_PUBLIC_BLUR_DISABLED', isBlurEnabled)}
            optional
          >
            Choose whether blurred image placeholders are stored and displayed.
            {renderEnvVars(['NEXT_PUBLIC_BLUR_DISABLED'])}
          </ChecklistRow> 
          <ChecklistRow title="Upload and video options" status={true} optional>
            <p>Manage multipart uploads and video derivative settings.</p>
            {renderManage('Upload and video options', 'fields', catalog.filter(field => field.section === 'uploads' &&
              !['NEXT_PUBLIC_UNIQUE_MEDIA_NAMES', 'NEXT_PUBLIC_IMAGE_QUALITY', 'NEXT_PUBLIC_BLUR_DISABLED'].includes(field.key)).map(field => field.key))}
          </ChecklistRow>
        </>;
      case 'Groups':
        return <>
          <ChecklistRow title="Library groups" status={Boolean(groupCatalog)}>
            <p>Manage built-in and custom groups, their order and photo/video availability.</p>
            {renderManage('Library groups', 'groups')}
          </ChecklistRow>
          <ChecklistRow
            title="Show on mobile"
            status={toggleStatus('NEXT_PUBLIC_HIDE_CATEGORIES_ON_MOBILE', showCategoriesOnMobile)}
            optional
          >
            <div className="flex flex-col gap-2">
              <div>
                Choose whether groups appear on the mobile grid view.
                {renderEnvVars(['NEXT_PUBLIC_HIDE_CATEGORIES_ON_MOBILE'])}
              </div>
            </div>
          </ChecklistRow>
          <ChecklistRow
            title="Show image hovers"
            status={toggleStatus('NEXT_PUBLIC_HIDE_CATEGORY_IMAGE_HOVERS', showCategoryImageHover)}
            optional
          >
            <div className="flex flex-col gap-2">
              <div>
                Choose whether hovering over a group displays an image preview.
                {renderEnvVars(['NEXT_PUBLIC_HIDE_CATEGORY_IMAGE_HOVERS'])}
              </div>
            </div>
          </ChecklistRow>
          <ChecklistRow
            title="Collapsible sidebar"
            status={toggleStatus('NEXT_PUBLIC_EXHAUSTIVE_SIDEBAR_CATEGORIES', collapseSidebarCategories)}
            optional
          >
            Choose whether sidebar groups can collapse or stay expanded.
            {renderEnvVars(['NEXT_PUBLIC_EXHAUSTIVE_SIDEBAR_CATEGORIES'])}
          </ChecklistRow>
          <ChecklistRow
            title="Hide tags with only 1 photo"
            status={toggleStatus('NEXT_PUBLIC_HIDE_TAGS_WITH_ONE_MEDIA', hideTagsWithOneMedia)}
            optional
          >
            Choose whether to show tags containing only one media item.
            {renderEnvVars(['NEXT_PUBLIC_HIDE_TAGS_WITH_ONE_MEDIA'])}
          </ChecklistRow>
        </>;
      case 'Sorting':
        return <>
          <ChecklistRow
            title="Default order"
            status={hasDefaultSortBy}
            optional
          >
            <div>
              {DEFAULT_SORT_BY_OPTIONS
                .map(({sortBy, configKey }) =>
                  <Fragment key={ sortBy }>
                    {renderSubStatus(
                      sortBy === defaultSortBy ? 'checked' : 'optional',
                      `${configKey}${sortBy === APP_DEFAULT_SORT_BY
                        ? ' (default)'
                        : ''}`,
                    )}
                  </Fragment>)}
            </div>
            Change default sort on grid/full homepages
            {renderEnvVars(['NEXT_PUBLIC_DEFAULT_SORT'])}
          </ChecklistRow>
          <ChecklistRow
            title={`Nav sort control: ${navSortControl}`}
            status={hasNavSortControl}
            optional
          >
            Choose {'"none"'}, {'"toggle"'} (default),
            or {'"menu"'}, to control sort UI on grid/full homepages:
            {renderEnvVars(['NEXT_PUBLIC_NAV_SORT_CONTROL'])}
          </ChecklistRow>



        </>;
      case 'Display':
        return <>
          <ChecklistRow title="Reference codes" status={toggleStatus('PANEL_MEDIA_REFERENCE_CODES_ENABLED', true)} optional>
            Add an optional identifying code to videos and show it with their metadata.
            Turning this off hides the field and saved codes without deleting them. Applies when saved.
            {renderEnvVars(['PANEL_MEDIA_REFERENCE_CODES_ENABLED'])}
          </ChecklistRow>
          <ChecklistRow
            title="Glassy effects"
            status={toggleStatus('PANEL_HEADER_GLASS_ENABLED', true)}
            optional
          >
            Use translucent, blurred header controls and menus, and keep the header visible while scrolling.
            Turn off for solid fills and the usual hide-on-scroll behavior. Applies when saved.
            This panel-wide setting applies to everyone.
            {renderEnvVars(['PANEL_HEADER_GLASS_ENABLED'])}
          </ChecklistRow>
          <ChecklistRow
            title="Show keyboard shortcut tooltips"
            status={toggleStatus('NEXT_PUBLIC_HIDE_KEYBOARD_SHORTCUT_TOOLTIPS', showKeyboardShortcutTooltips)}
            optional
          >
            Show shortcut hints in the navigation and previous/next media links.
            {renderEnvVars(['NEXT_PUBLIC_HIDE_KEYBOARD_SHORTCUT_TOOLTIPS'])}
          </ChecklistRow>
          <ChecklistRow
            title="Show EXIF data"
            status={toggleStatus('NEXT_PUBLIC_HIDE_EXIF_DATA', showExifInfo)}
            optional
          >
            Choose whether EXIF metadata is displayed.
            {renderEnvVars(['NEXT_PUBLIC_HIDE_EXIF_DATA'])}
          </ChecklistRow>
          <ChecklistRow
            title="Show zoom controls"
            status={toggleStatus('NEXT_PUBLIC_HIDE_ZOOM_CONTROLS', showZoomControls)}
            optional
          >
            Choose whether fullscreen media zoom controls are displayed.
            {renderEnvVars(['NEXT_PUBLIC_HIDE_ZOOM_CONTROLS'])}
          </ChecklistRow>
          <ChecklistRow
            title="Show taken at time"
            status={toggleStatus('NEXT_PUBLIC_HIDE_TAKEN_AT_TIME', showTakenAtTimeHidden)}
            optional
          >
            Choose whether capture time appears with media metadata.
            {renderEnvVars(['NEXT_PUBLIC_HIDE_TAKEN_AT_TIME'])}
          </ChecklistRow>
          <ChecklistRow
            title="Show repo link"
            status={toggleStatus('NEXT_PUBLIC_HIDE_REPO_LINK', showRepoLink)}
            optional
          >
            Choose whether the repository link appears in the footer.
            {renderEnvVars(['NEXT_PUBLIC_HIDE_REPO_LINK'])}
          </ChecklistRow>
        </>;
      case 'Grid':
        return <>
          <ChecklistRow
            title="Grid homepage"
            status={toggleStatus('NEXT_PUBLIC_GRID_HOMEPAGE', isGridHomepageEnabled)}
            optional
          >
            Choose whether the homepage opens in grid view.
            {renderEnvVars(['NEXT_PUBLIC_GRID_HOMEPAGE'])}
          </ChecklistRow>


        </>;
      case 'Design':
        return <>
          <ChecklistRow
            title={`Default theme: ${defaultTheme}`}
            status={hasDefaultTheme}
            optional
          >
            {'Choose \'light\' or \'dark\''}
            {' '}
            to configure initial theme
            {' '}
            (defaults to {'\'system\''}):
            {renderEnvVars(['NEXT_PUBLIC_DEFAULT_THEME'])}
          </ChecklistRow>


        </>;
      case 'Settings':
        return <>

          <ChecklistRow
            title="Public downloads"
            status={toggleStatus('NEXT_PUBLIC_ALLOW_PUBLIC_DOWNLOADS', arePublicDownloadsEnabled)}
            optional
          >
            Allow public media downloads for all visitors.
            {renderEnvVars(['NEXT_PUBLIC_ALLOW_PUBLIC_DOWNLOADS'])}
          </ChecklistRow>
          <ChecklistRow
            title="Social networks"
            status={hasSocialKeys}
            optional
          >
            {renderOrderedKeyList(socialKeys, SOCIAL_KEYS)}
            <div>
              Configure order and visibility of social networks
              (seen in share modal) by storing comma-separated values
              (accepts {'"all"'} or {'"none"'},
              defaults to {renderCommaSeparatedList(DEFAULT_SOCIAL_KEYS)})
            </div>
            {renderEnvVars(['NEXT_PUBLIC_SOCIAL_NETWORKS'])}
          </ChecklistRow>
          <ChecklistRow
            title="Site feeds (JSON/RSS)"
            status={toggleStatus('NEXT_PUBLIC_SITE_FEEDS', areSiteFeedsEnabled)}
            optional
          >
            Enable feeds at
            {' '}
            {renderLink(PATH_FEED_JSON)} and {renderLink(PATH_RSS_XML)}:
            {renderEnvVars(['NEXT_PUBLIC_SITE_FEEDS'])}
          </ChecklistRow>
          <ChecklistRow title="Sharing domain" status={Boolean(configuration?.values.NEXT_PUBLIC_DOMAIN_SHARE)} optional>
            <p>Use a separate domain for shared media links.</p>
            {renderEnvVars(['NEXT_PUBLIC_DOMAIN_SHARE'])}
          </ChecklistRow>
          <ChecklistRow title="Automation and maintenance" status={Boolean(configuration)} optional>
            <p>Manage automation access, recovery intervals and diagnostics.</p>
            {renderManage('Automation and maintenance', 'fields', catalog.filter(field => field.section === 'advanced').map(field => field.key))}
          </ChecklistRow>

        </>;
      case 'Scripts & Analytics':
        return <>
          <ChecklistRow
            title="Custom page scripts"
            status={hasPageScriptUrls}
            optional
          >
            {pageScriptUrls.length > 0 &&
              <div className="mt-2 text-xs space-y-1.5">
                {pageScriptUrls.map(url =>
                  <MaskedScroll
                    key={url}
                    className={clsx(
                      'inline-flex items-center gap-1',
                      'bg-dim rounded-md px-1.5 py-0.5',
                    )}
                    direction="horizontal"
                  >
                    <IoLink size={14} className="shrink-0 translate-y-[0.5px]"/>
                    <span className="font-medium text-nowrap">
                      {url}
                    </span>
                  </MaskedScroll>)}
              </div>}
            Manage the HTTPS scripts loaded on your pages.
            {renderEnvVars(['PAGE_SCRIPT_URLS'])}
          </ChecklistRow>
        </>;
      case 'Internal':
        return <>
          <ChecklistRow
            title="Debug tools"
            status={toggleStatus('ADMIN_DEBUG_TOOLS', areAdminDebugToolsEnabled)}
            optional
          >
            Manage development tools and diagnostic overlays.
            {renderEnvVars(['ADMIN_DEBUG_TOOLS'])}
          </ChecklistRow>
          <ChecklistRow
            title="SQL debugging"
            status={toggleStatus('ADMIN_SQL_DEBUG', isAdminSqlDebugEnabled)}
            optional
          >
            Manage diagnostic SQL timing output.
            {renderEnvVars(['ADMIN_SQL_DEBUG'])}
          </ChecklistRow>
        </>;
    }
  };

  return (
    <ScoreCardContainer>
      {connectionChecksFailed && <ErrorNote>
        Unable to check connections. Connection statuses are unknown.{' '}
        <button
          type="button"
          className="underline underline-offset-3"
          disabled={isRetryingConnections}
          onClick={() => startConnectionRetry(() => router.refresh())}
        >
          {isRetryingConnections ? 'Retrying…' : 'Retry connection checks'}
        </button>
      </ErrorNote>}
      {getAdminConfigSections(areInternalToolsEnabled, simplifiedView)
        .map((section) => (
          <ChecklistGroup
            key={section.title}
            title={section.title}
            titleShort={(section as AdminConfigSection).titleShort}
            icon={section.icon}
            optional={!section.required}
            highlightOnVisible={hasScrolled && !simplifiedView}
          >
            {renderGroupContent(section.title)}
          </ChecklistGroup>
        ))}
      <div className="pl-11 pr-2 sm:pr-11 mt-4 md:mt-7">
        <div>
          Settings are saved in the database. Runtime changes apply when saved;
          build settings apply after rebuilding and redeploying.
        </div>
        {Boolean(configuration?.pendingBuild.length) && <p role="status" className="mt-2">
          {configuration?.pendingBuild.length} saved {configuration?.pendingBuild.length === 1
            ? 'setting needs' : 'settings need'} a rebuild and redeployment.
        </p>}
        {configuration && !configuration.completed && <div className="mt-3 flex flex-col gap-2">
          {completionError && <p role="alert">{completionError}</p>}
          <Button type="button" size="sm" variant="outline" disabled={controlsBusy}
            onClick={() => finishSetup(async () => {
              setCompletionError('');
              try {
                const result = await saveConfigurationAction(configuration.revision, {}, [], true);
                if (result.error) setCompletionError(result.error);
                else if (result.configuration) setUpdatedConfiguration(result.configuration);
              } catch { setCompletionError('Could not finish setup. Try again.'); }
            })}>{isFinishing ? 'Saving…' : 'Finish setup'}</Button>
        </div>}
      </div>
      <ConfigurationSettingsDialog open={dialogOpen} title={dialog?.title ?? 'Settings'}
        description="Manage saved panel settings." busy={dialogBusy}
        onOpenChange={setDialogOpen}>
        {dialog?.kind === 'fields' && configuration && <ConfigurationEditor
          key={`${dialogSession}:${dialog.keys?.join(',')}`} initial={configuration} fieldKeys={dialog.keys}
          onBusyChange={setDialogBusy} onSaved={saved => {
            setUpdatedConfiguration(saved); setDialogBusy(false); setDialogOpen(false);
          }} />}
        {dialog?.kind === 'access' && renderConfigForm(siteAccessSettings &&
          <SiteAccessConfigurationForm settings={siteAccessSettings} />)}
        {dialog?.kind === 'static' && renderConfigForm(applicationSettings &&
          <StaticOptimizationForm settings={applicationSettings} />)}
        {dialog?.kind === 'groups' && <GroupSettings key={groupCatalog?.revision} initialCatalog={groupCatalog} />}
      </ConfigurationSettingsDialog>
    </ScoreCardContainer>
  );
}
