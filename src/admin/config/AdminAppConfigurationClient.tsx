'use client';

import GroupSettings from '@/groups/GroupSettings';
import type { GroupCatalog } from '@/groups';


import {
  ComponentProps,
  Fragment,
  JSX,
  ReactNode,
  useEffect,
  useState,
  useTransition,
} from 'react';
import ChecklistRow from '@/components/ChecklistRow';
import ChecklistGroup from '@/components/ChecklistGroup';
import { AppConfiguration } from '@/app/config';
import StatusIcon from '@/components/StatusIcon';
import type { testConnectionsAction } from '@/admin/actions';
import ErrorNote from '@/components/ErrorNote';
import SecretGenerator from '@/app/SecretGenerator';
import EnvVar from '@/components/EnvVar';
import AdminLink from '@/admin/AdminLink';
import ScoreCardContainer from '@/components/ScoreCardContainer';


import clsx from 'clsx/lite';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  PATH_ADMIN_CONFIGURATION,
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
import ProcessingConfigurationForm from './ProcessingConfigurationForm';
import type { ProcessingSettings } from '@/processing/settings-schema';
import SiteAccessConfigurationForm from './SiteAccessConfigurationForm';
import StaticOptimizationForm from './StaticOptimizationForm';
import type { SiteAccessSettings } from '@/auth/site-access-schema';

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
  navTitle,
  hasNavTitle,
  navCaption,
  hasNavCaption,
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
  secret,
  // Connection status
  connectionErrors,
  // Component props
  simplifiedView,
  isAnalyzingConfiguration,
  processingSettings,
  processingConnectionSettings,
  applicationSettings,
  siteAccessSettings,
}: AppConfiguration & {
  groupCatalog?: GroupCatalog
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

  const renderEnvVars = (variables: string[]) =>
    <div className="pt-1 flex flex-col gap-0.5">
      {variables.map(variable =>
        <EnvVar key={variable} variable={variable} />)}
    </div>;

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
            {renderEnvVars([
              'POSTGRES_URL',
            ])}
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
              <AdminLink href={`${PATH_ADMIN_CONFIGURATION}/storage-cleanup`}>
                Audit and clean storage objects
              </AdminLink>
            </div>
            {postgresSslMode === 'manual' && renderEnvVars([
              'DISABLE_POSTGRES_SSL',
            ])}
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
            Store auth secret in environment variable:
            {!hasAuthSecret &&
            <div className="overflow-x-auto">
              <SecretGenerator {...{ secret }} />
            </div>}
            {renderEnvVars(['AUTH_SECRET'])}
          </ChecklistRow>
          <div className="p-3 sm:p-4">
            <div className="pb-3 font-bold text-main">Site access</div>
            {renderConfigForm(
              siteAccessSettings &&
                <SiteAccessConfigurationForm settings={siteAccessSettings} />,
            )}
          </div>
        </>;
      case 'Processing':
        return <div className="p-3 sm:p-4">{renderConfigForm(processingSettings && processingConnectionSettings &&
          <ProcessingConfigurationForm settings={processingSettings} connectionSettings={processingConnectionSettings} />)}</div>;
      case 'Content':
        return <>
          <ChecklistRow
            title="Configure language"
            status={hasLocale}
            optional
          >
            {renderContent(locale)}
            Store in environment variable
            (check README for
            {' '}
            <AdminLink
            // eslint-disable-next-line max-len
              href="https://github.com/sambecker/exif-photo-blog?tab=readme-ov-file#supported-languages"
            >
              supported languages
            </AdminLink>
            ):
            {renderEnvVars(['NEXT_PUBLIC_LOCALE'])}
          </ChecklistRow>
          <ChecklistRow
            title="Configure domain"
            status={hasDomain}
          >
            {renderContent(domain)}
            Store in environment variable
            (used in explicit share urls, seen in nav if no title is defined):
            {renderEnvVars(['NEXT_PUBLIC_DOMAIN'])}
          </ChecklistRow>
          <ChecklistRow
            title="Meta title"
            status={isMetaTitleConfigured}
            showWarning
          >
            {renderContent(metaTitle)}
            Store in environment variable
            (seen in search results and browser tab):
            {renderEnvVars(['NEXT_PUBLIC_META_TITLE'])}
          </ChecklistRow>
          {!simplifiedView && <>
            <ChecklistRow
              title="Meta description"
              status={isMetaDescriptionConfigured}
              optional
            >
              {renderContent(metaDescription)}
              Store in environment variable
              (seen in search results):
              {renderEnvVars(['NEXT_PUBLIC_META_DESCRIPTION'])}
            </ChecklistRow>
            <ChecklistRow
              title="Nav title"
              status={hasNavTitle}
              optional
            >
              {renderContent(navTitle)}
              Store in environment variable (replaces domain in top-right nav):
              {renderEnvVars(['NEXT_PUBLIC_NAV_TITLE'])}
            </ChecklistRow>
            <ChecklistRow
              title="Nav caption"
              status={hasNavCaption}
              optional
            >
              {hasNavCaption && renderContent(navCaption)}
              Store in environment variable
              (seen in top-right nav, under title):
              {renderEnvVars(['NEXT_PUBLIC_NAV_CAPTION'])}
            </ChecklistRow>
            <ChecklistRow
              title="Page about"
              status={hasPageAbout}
              optional
            >
              {hasPageAbout && renderContent(pageAbout)}
              Store in environment variable (seen in sidebar):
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
            <div className="mt-4">
              {renderConfigForm(
                applicationSettings &&
                  <StaticOptimizationForm settings={applicationSettings} />,
              )}
            </div>
          </ChecklistRow>

          <ChecklistRow
            title="Unique media filenames"
            status={areUniqueMediaNamesEnabled}
            optional
          >
            Set environment variable to {'"1"'} to store new uploads and
            synced media with only a generated 12-digit filename. When
            disabled, the original filename is kept and suffixed with a
            generated 12-digit id:
            {renderEnvVars(['NEXT_PUBLIC_UNIQUE_MEDIA_NAMES'])}
          </ChecklistRow>
          <ChecklistRow
            title={`Image quality: ${imageQuality}`}
            status={hasImageQuality}
            optional
          >
            Set environment variable from {'"1-100"'}
            {' '}
            to control the quality of large photos
            ({'"100"'} represents highest quality/largest size):
            {renderEnvVars(['NEXT_PUBLIC_IMAGE_QUALITY'])}
          </ChecklistRow>
          <ChecklistRow
            title="Image blur"
            status={isBlurEnabled}
            optional
          >
            Set environment variable to {'"1"'} to prevent
            image blur data being stored and displayed:
            {renderEnvVars(['NEXT_PUBLIC_BLUR_DISABLED'])}
          </ChecklistRow> 
        </>;
      case 'Groups':
        return <>
          <div className="p-3 sm:p-4">
            <GroupSettings key={groupCatalog?.revision} initialCatalog={groupCatalog} />
          </div>
          <ChecklistRow
            title="Show on mobile"
            status={showCategoriesOnMobile}
            optional
          >
            <div className="flex flex-col gap-2">
              <div>
                Set environment variable to {'"1"'} to prevent categories
                displaying on mobile grid view:
                {renderEnvVars(['NEXT_PUBLIC_HIDE_CATEGORIES_ON_MOBILE'])}
              </div>
            </div>
          </ChecklistRow>
          <ChecklistRow
            title="Show image hovers"
            status={showCategoryImageHover}
            optional
          >
            <div className="flex flex-col gap-2">
              <div>
                Set environment variable to {'"1"'} to prevent images
                displaying when hovering over category links:
                {renderEnvVars(['NEXT_PUBLIC_HIDE_CATEGORY_IMAGE_HOVERS'])}
              </div>
            </div>
          </ChecklistRow>
          <ChecklistRow
            title="Collapsible sidebar"
            status={collapseSidebarCategories}
            optional
          >
            Set environment variable to {'"1"'} to always show
            expanded category content
            {renderEnvVars(['NEXT_PUBLIC_EXHAUSTIVE_SIDEBAR_CATEGORIES'])}
          </ChecklistRow>
          <ChecklistRow
            title="Hide tags with only 1 photo"
            status={hideTagsWithOneMedia}
            optional
          >
            Set environment variable to {'"1"'} to only show tags
            with 2 or more photos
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
            Set environment variable to {'"none"'}, {'"toggle"'} (default),
            or {'"menu"'}, to control sort UI on grid/full homepages:
            {renderEnvVars(['NEXT_PUBLIC_NAV_SORT_CONTROL'])}
          </ChecklistRow>



        </>;
      case 'Display':
        return <>
          <ChecklistRow
            title="Show keyboard shortcut tooltips"
            status={showKeyboardShortcutTooltips}
            optional
          >
            Set environment variable to {'"1"'} to hide keyboard shortcut
            tooltips in areas like the main nav, and previous/next photo links:
            {renderEnvVars(['NEXT_PUBLIC_HIDE_KEYBOARD_SHORTCUT_TOOLTIPS'])}
          </ChecklistRow>
          <ChecklistRow
            title="Show EXIF data"
            status={showExifInfo}
            optional
          >
            Set environment variable to {'"1"'} to hide EXIF data:
            {renderEnvVars(['NEXT_PUBLIC_HIDE_EXIF_DATA'])}
          </ChecklistRow>
          <ChecklistRow
            title="Show zoom controls"
            status={showZoomControls}
            optional
          >
            Set environment variable to {'"1"'} to hide
            fullscreen photo zoom controls:
            {renderEnvVars(['NEXT_PUBLIC_HIDE_ZOOM_CONTROLS'])}
          </ChecklistRow>
          <ChecklistRow
            title="Show taken at time"
            status={showTakenAtTimeHidden}
            optional
          >
            Set environment variable to {'"1"'} to hide
            taken at time from photo meta:
            {renderEnvVars(['NEXT_PUBLIC_HIDE_TAKEN_AT_TIME'])}
          </ChecklistRow>
          <ChecklistRow
            title="Show repo link"
            status={showRepoLink}
            optional
          >
            Set environment variable to {'"1"'} to hide footer link:
            {renderEnvVars(['NEXT_PUBLIC_HIDE_REPO_LINK'])}
          </ChecklistRow>
        </>;
      case 'Grid':
        return <>
          <ChecklistRow
            title="Grid homepage"
            status={isGridHomepageEnabled}
            optional
          >
            Set environment variable to {'"1"'} to show grid layout
            on homepage:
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
            {'Set environment variable to \'light\' or \'dark\''}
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
            status={arePublicDownloadsEnabled}
            optional
          >
            Set environment variable to {'"1"'} to enable
            public photo downloads for all visitors:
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
            status={areSiteFeedsEnabled}
            optional
          >
            Set environment variable to {'"1"'} to enable feeds at
            {' '}
            {renderLink(PATH_FEED_JSON)} and {renderLink(PATH_RSS_XML)}:
            {renderEnvVars(['NEXT_PUBLIC_SITE_FEEDS'])}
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
            Set environment variable to comma-separated list of URLs
            to be added to the bottom of the body tag via {'"next/script"'}:
            {renderEnvVars(['PAGE_SCRIPT_URLS'])}
          </ChecklistRow>
        </>;
      case 'Internal':
        return <>
          <ChecklistRow
            title="Debug tools"
            status={areAdminDebugToolsEnabled}
            optional
          >
            Set environment variable to {'"1"'} to temporarily enable
            development tools and diagnostic overlays:
            {renderEnvVars(['ADMIN_DEBUG_TOOLS'])}
          </ChecklistRow>
          <ChecklistRow
            title="SQL debugging"
            status={isAdminSqlDebugEnabled}
            optional
          >
            Set environment variable to {'"1"'} to enable
            console output for all sql queries:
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
          Settings saved here are stored in the database. Changes to environment variables require a new deployment.
        </div>
      </div>
    </ScoreCardContainer>
  );
}
