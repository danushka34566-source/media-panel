import { parseOrderedCategoriesFromString } from '@/category';
import type { StorageType } from '@/platforms/storage';
import {
  makeUrlAbsolute,
  shortenUrl,
} from '@/utility/url';
import { getNavSortControlFromString, getSortByFromString } from '@/media/sort';
import { parseSocialKeysFromString } from '@/social';

// HARD-CODED GLOBAL CONFIGURATION

export const SHOULD_PREFETCH_ALL_LINKS: boolean | undefined = undefined;

// TEMPLATE META

export const TEMPLATE_TITLE = 'Media Panel';
export const TEMPLATE_DESCRIPTION = 'Store photos and videos with EXIF metadata support.';

// SOURCE CODE

export const TEMPLATE_REPO_OWNER  = 'iamnadith';
export const TEMPLATE_REPO_OWNER1  = '@nadithpro';
// This is the repository that owns the running Media Panel source. The
// project is inspired by EXIF Photo Blog, but its update/fork checks must use
// this repository or Admin Insights will inspect the wrong GitHub network.
export const TEMPLATE_REPO_NAME   = 'media-panel';
export const TEMPLATE_REPO_BRANCH = 'main';
export const PORTFOLIO_URL =
  'https://nadith.pro';
export const TEMPLATE_REPO_URL =
  `https://github.com/${TEMPLATE_REPO_OWNER}/${TEMPLATE_REPO_NAME}`;
export const TEMPLATE_REPO_URL_FORK = `${TEMPLATE_REPO_URL}/fork`;
export const TEMPLATE_REPO_URL_README =
  `${TEMPLATE_REPO_URL}?tab=readme-ov-file`;

export const VERCEL_GIT_PROVIDER =
  process.env.NEXT_PUBLIC_VERCEL_GIT_PROVIDER;
export const VERCEL_GIT_REPO_OWNER =
  process.env.NEXT_PUBLIC_VERCEL_GIT_REPO_OWNER;
export const VERCEL_GIT_REPO_SLUG =
  process.env.NEXT_PUBLIC_VERCEL_GIT_REPO_SLUG;
export const VERCEL_GIT_BRANCH = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_REF;
export const VERCEL_GIT_COMMIT_MESSAGE =
  process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_MESSAGE;
export const VERCEL_GIT_COMMIT_SHA =
  process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA;
export const VERCEL_GIT_COMMIT_SHA_SHORT = VERCEL_GIT_COMMIT_SHA
  ? VERCEL_GIT_COMMIT_SHA.slice(0, 7)
  : undefined;
export const IS_VERCEL_GIT_PROVIDER_GITHUB = VERCEL_GIT_PROVIDER === 'github';
export const VERCEL_GIT_COMMIT_URL = IS_VERCEL_GIT_PROVIDER_GITHUB
  // eslint-disable-next-line max-len
  ? `https://github.com/${VERCEL_GIT_REPO_OWNER}/${VERCEL_GIT_REPO_SLUG}/commit/${VERCEL_GIT_COMMIT_SHA}`
  : undefined;

export const VERCEL_ENV = process.env.NEXT_PUBLIC_VERCEL_ENV;
export const VERCEL_PRODUCTION_URL = process.env.VERCEL_PROJECT_PRODUCTION_URL;
export const VERCEL_DEPLOYMENT_URL = process.env.NEXT_PUBLIC_VERCEL_URL;
export const VERCEL_BRANCH_URL = process.env.NEXT_PUBLIC_VERCEL_BRANCH_URL;
// Last resort: cannot be used reliably
export const VERCEL_PROJECT_URL = VERCEL_BRANCH_URL && VERCEL_GIT_BRANCH
  ? `${VERCEL_BRANCH_URL.split(`-git-${VERCEL_GIT_BRANCH}-`)[0]}.vercel.app`
  : undefined;

export const IS_PRODUCTION = process.env.NODE_ENV === 'production' && (
  // Make environment checks resilient to non-Vercel deployments
  VERCEL_ENV === 'production' ||
  !VERCEL_ENV
);
export const IS_DEVELOPMENT = process.env.NODE_ENV === 'development';
export const IS_PREVIEW = VERCEL_ENV === 'preview';
export const IS_BUILDING = process.env.NEXT_PHASE === 'phase-production-build';

export const VERCEL_BYPASS_KEY = 'x-vercel-protection-bypass';
export const VERCEL_BYPASS_SECRET = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;

// DOMAIN

// User-facing domain, potential site title
const SITE_DOMAIN =
  process.env.NEXT_PUBLIC_DOMAIN ||
  // Legacy environment variable
  process.env.NEXT_PUBLIC_SITE_DOMAIN ||
  VERCEL_PRODUCTION_URL ||
  VERCEL_PROJECT_URL ||
  VERCEL_DEPLOYMENT_URL;
const SITE_DOMAIN_SHARE = process.env.NEXT_PUBLIC_DOMAIN_SHARE;

// Used primarily for absolute references such as OG images
export const BASE_URL =
  makeUrlAbsolute((
    process.env.NODE_ENV === 'production' &&
    VERCEL_ENV !== 'preview'
  ) ? SITE_DOMAIN
    : VERCEL_ENV === 'preview'
      ? VERCEL_BRANCH_URL || VERCEL_DEPLOYMENT_URL
      : 'http://localhost:3000')?.toLocaleLowerCase();
export const BASE_URL_SHARE =
  makeUrlAbsolute(SITE_DOMAIN_SHARE)?.toLocaleLowerCase();

export const getBaseUrl = (share?: boolean) =>
  (share && BASE_URL_SHARE) ? BASE_URL_SHARE : BASE_URL;

const SITE_DOMAIN_SHORT = shortenUrl(SITE_DOMAIN);

// SITE META

export const APP_LOCALE = (process.env.NEXT_PUBLIC_LOCALE || 'en-us')
  // Accepts both `en-us` and `EN_US`
  .toLocaleLowerCase()
  .replace('_', '-');
export const HTML_LANG = (APP_LOCALE.split('-')[0] || 'en');

export const CUSTOM_NAV_TITLE =
  process.env.NEXT_PUBLIC_NAV_TITLE;

export const NAV_CAPTION =
  process.env.NEXT_PUBLIC_NAV_CAPTION ||
  // Legacy environment variable
  process.env.NEXT_PUBLIC_SITE_DESCRIPTION;

export const META_TITLE =
  process.env.NEXT_PUBLIC_META_TITLE ||
  // Legacy environment variable
  process.env.NEXT_PUBLIC_SITE_TITLE ||
  CUSTOM_NAV_TITLE ||
  TEMPLATE_TITLE;

export const IS_META_TITLE_CONFIGURED =
  Boolean(process.env.NEXT_PUBLIC_META_TITLE) ||
  // Legacy environment variable
  Boolean(process.env.NEXT_PUBLIC_SITE_TITLE) ||
  Boolean(CUSTOM_NAV_TITLE);

export const IS_META_DESCRIPTION_CONFIGURED =
  Boolean(process.env.NEXT_PUBLIC_META_DESCRIPTION) ||
  Boolean(NAV_CAPTION);

export const META_DESCRIPTION =
  process.env.NEXT_PUBLIC_META_DESCRIPTION ||
  NAV_CAPTION ||
  SITE_DOMAIN_SHORT;

export const NAV_TITLE =
  CUSTOM_NAV_TITLE ||
  SITE_DOMAIN_SHORT ||
  META_TITLE;

export const PAGE_ABOUT =
  process.env.NEXT_PUBLIC_PAGE_ABOUT ||
  // Legacy environment variable
  process.env.NEXT_PUBLIC_SITE_ABOUT;

// STORAGE

// STORAGE: DATABASE
export const HAS_DATABASE =
  Boolean(process.env.DATABASE_URL || process.env.POSTGRES_URL);
export type PostgresProvider = 'neon' | 'supabase';
const primaryPostgresUrl = process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim() || '';
const isSupabasePostgresUrl = (value: string) => {
  try {
    const hostname = new URL(value).hostname;
    return /(?:^|\.)supabase\.co$/i.test(hostname) ||
      /\.pooler\.supabase\.com$/i.test(hostname);
  } catch {
    return false;
  }
};
export const POSTGRES_PROVIDER: PostgresProvider =
  isSupabasePostgresUrl(primaryPostgresUrl)
    ? 'supabase'
    : 'neon';
export const ACTIVE_POSTGRES_URL = primaryPostgresUrl;
// SSL is provider-aware by default. Supabase poolers use compatibility mode
// unless the operator explicitly sets DISABLE_POSTGRES_SSL to 0. Neon keeps
// TLS enabled unless the operator explicitly sets it to 1.
const POSTGRES_SSL_OVERRIDE =
  process.env.DISABLE_POSTGRES_SSL?.trim();
const POSTGRES_URL_SSL_MODE = (() => {
  try { return new URL(primaryPostgresUrl).searchParams.get('sslmode'); } catch { return null; }
})();
export const POSTGRES_SSL_DISABLED =
  POSTGRES_URL_SSL_MODE ? POSTGRES_URL_SSL_MODE === 'disable' : POSTGRES_SSL_OVERRIDE === '1'
    ? true
    : POSTGRES_SSL_OVERRIDE === '0'
      ? false
      : POSTGRES_PROVIDER === 'supabase';
export const POSTGRES_SSL_ENABLED = !POSTGRES_SSL_DISABLED;
export const POSTGRES_SSL_MODE = POSTGRES_SSL_OVERRIDE === '0' ||
  POSTGRES_SSL_OVERRIDE === '1' ? 'manual' : 'automatic';

// STORAGE: Cloudflare R2
// Includes separate check for client-side usage, i.e., url construction
export const HAS_CLOUDFLARE_R2_STORAGE_CLIENT =
  process.env.NEXT_PUBLIC_R2_ENABLED !== '0' &&
  Boolean(process.env.NEXT_PUBLIC_CLOUDFLARE_R2_BUCKET) &&
  Boolean(process.env.NEXT_PUBLIC_CLOUDFLARE_R2_ACCOUNT_ID) &&
  Boolean(process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN);
export const HAS_CLOUDFLARE_R2_STORAGE =
  HAS_CLOUDFLARE_R2_STORAGE_CLIENT &&
  Boolean(process.env.CLOUDFLARE_R2_ACCESS_KEY) &&
  Boolean(process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY);

export const HAS_DRIVE_STORAGE_CLIENT =
  process.env.NEXT_PUBLIC_DRIVE_ENABLED !== '0' &&
  Boolean(process.env.DRIVE_STORAGE_BASE_URL) &&
  Boolean(process.env.NEXT_PUBLIC_DRIVE_STORAGE_PROJECT_ID) &&
  Boolean(process.env.NEXT_PUBLIC_DRIVE_STORAGE_BUCKET);
export const HAS_DRIVE_STORAGE =
  HAS_DRIVE_STORAGE_CLIENT &&
  Boolean(process.env.DRIVE_STORAGE_API_KEY);

export const HAS_MULTIPLE_STORAGE_PROVIDERS = [
  HAS_DRIVE_STORAGE,
  HAS_CLOUDFLARE_R2_STORAGE,
].filter(Boolean).length > 1;

export const CURRENT_STORAGE: StorageType =
  HAS_DRIVE_STORAGE_CLIENT
    ? 'drive'
    : 'cloudflare-r2';

// PERFORMANCE

export const STATICALLY_OPTIMIZED_MEDIA =
  process.env.NEXT_PUBLIC_STATICALLY_OPTIMIZE_MEDIA === '1' ||
  // Legacy environment variable
  process.env.NEXT_PUBLIC_STATICALLY_OPTIMIZE_PAGES === '1';
export const STATICALLY_OPTIMIZED_MEDIA_OG_IMAGES =
  process.env.NEXT_PUBLIC_STATICALLY_OPTIMIZE_MEDIA_OG_IMAGES === '1' ||
  // Legacy environment variable
  process.env.NEXT_PUBLIC_STATICALLY_OPTIMIZE_OG_IMAGES === '1';
export const STATICALLY_OPTIMIZED_MEDIA_CATEGORIES =
  process.env.NEXT_PUBLIC_STATICALLY_OPTIMIZE_MEDIA_CATEGORIES === '1';
export const STATICALLY_OPTIMIZED_MEDIA_CATEGORY_OG_IMAGES =
  process.env.NEXT_PUBLIC_STATICALLY_OPTIMIZE_MEDIA_CATEGORY_OG_IMAGES === '1';
export const HAS_STATIC_OPTIMIZATION =
  STATICALLY_OPTIMIZED_MEDIA ||
  STATICALLY_OPTIMIZED_MEDIA_OG_IMAGES ||
  STATICALLY_OPTIMIZED_MEDIA_CATEGORIES ||
  STATICALLY_OPTIMIZED_MEDIA_CATEGORY_OG_IMAGES;

export const UNIQUE_MEDIA_NAMES =
  process.env.NEXT_PUBLIC_UNIQUE_MEDIA_NAMES !== '0';
export const IMAGE_QUALITY =
  process.env.NEXT_PUBLIC_IMAGE_QUALITY
    ? parseInt(process.env.NEXT_PUBLIC_IMAGE_QUALITY)
    : 75;
export const BLUR_ENABLED =
  process.env.NEXT_PUBLIC_BLUR_DISABLED !== '1';

// BACKEND ORCHESTRATOR
export const BACKEND_ORCHESTRATOR_BASE_URL =
  process.env.BACKEND_ORCHESTRATOR_BASE_URL;
export const BACKEND_ORCHESTRATOR_SHARED_SECRET =
  process.env.BACKEND_ORCHESTRATOR_SHARED_SECRET;
export const BACKEND_ORCHESTRATOR_ENABLED = Boolean(
  BACKEND_ORCHESTRATOR_BASE_URL && BACKEND_ORCHESTRATOR_SHARED_SECRET,
);

// Video processing
// If '1', generate poster/preview during the initial Add step.
// Defaults to disabled to keep Vercel serverless actions fast and reliable.
export const TRANSCODE_VIDEOS_ON_ADD =
  process.env.NEXT_PUBLIC_TRANSCODE_VIDEOS_ON_ADD
    ? process.env.NEXT_PUBLIC_TRANSCODE_VIDEOS_ON_ADD === '1'
    : true;
// Generate full-length browser-playable streams (-stream.mp4/.webm)
// This can consume significant /tmp space on serverless platforms.
// Default OFF to avoid ENOSPC; enable explicitly when you have enough disk.
export const GENERATE_STREAM_DERIVATIVES =
  process.env.NEXT_PUBLIC_GENERATE_STREAM_DERIVATIVES === '1';
// CATEGORIES

export const CATEGORY_VISIBILITY = parseOrderedCategoriesFromString(
  process.env.NEXT_PUBLIC_CATEGORY_VISIBILITY);
export const SHOW_RECENTS =
  CATEGORY_VISIBILITY.includes('recents');
export const IS_RECENTS_FIRST =
  CATEGORY_VISIBILITY[0] === 'recents';
export const SHOW_YEARS =
  CATEGORY_VISIBILITY.includes('years');
export const SHOW_CAMERAS =
  CATEGORY_VISIBILITY.includes('cameras');
export const SHOW_LENSES =
  CATEGORY_VISIBILITY.includes('lenses');
export const SHOW_ALBUMS =
  CATEGORY_VISIBILITY.includes('albums');
export const SHOW_TAGS =
  CATEGORY_VISIBILITY.includes('tags');

export const SHOW_FILMS =
  CATEGORY_VISIBILITY.includes('films');
export const SHOW_FOCAL_LENGTHS =
  CATEGORY_VISIBILITY.includes('focal-lengths');
export const SHOW_CATEGORIES_ON_MOBILE =
  process.env.NEXT_PUBLIC_HIDE_CATEGORIES_ON_MOBILE !== '1';
export const SHOW_CATEGORY_IMAGE_HOVERS =
  process.env.NEXT_PUBLIC_HIDE_CATEGORY_IMAGE_HOVERS !== '1';
export const COLLAPSE_SIDEBAR_CATEGORIES =
  process.env.NEXT_PUBLIC_EXHAUSTIVE_SIDEBAR_CATEGORIES !== '1';
export const HIDE_TAGS_WITH_ONE_MEDIA =
  process.env.NEXT_PUBLIC_HIDE_TAGS_WITH_ONE_MEDIA === '1';

// SORT

export const USER_DEFAULT_SORT_BY =
  getSortByFromString(process.env.NEXT_PUBLIC_DEFAULT_SORT);

export const USER_DEFAULT_SORT_OPTIONS = {
  sortBy: USER_DEFAULT_SORT_BY,
};
export const NAV_SORT_CONTROL =
  getNavSortControlFromString(process.env.NEXT_PUBLIC_NAV_SORT_CONTROL);

// DISPLAY

export const SHOW_KEYBOARD_SHORTCUT_TOOLTIPS =
  process.env.NEXT_PUBLIC_HIDE_KEYBOARD_SHORTCUT_TOOLTIPS !== '1';
export const SHOW_EXIF_DATA =
  process.env.NEXT_PUBLIC_HIDE_EXIF_DATA !== '1';
export const SHOW_ZOOM_CONTROLS =
  process.env.NEXT_PUBLIC_HIDE_ZOOM_CONTROLS !== '1';
export const SHOW_TAKEN_AT_TIME =
  process.env.NEXT_PUBLIC_HIDE_TAKEN_AT_TIME !== '1';
export const SHOW_REPO_LINK =
  process.env.NEXT_PUBLIC_HIDE_REPO_LINK !== '1';

// GRID

export const GRID_HOMEPAGE_ENABLED =
  process.env.NEXT_PUBLIC_GRID_HOMEPAGE === '1';

// DESIGN

export const DEFAULT_THEME =
  process.env.NEXT_PUBLIC_DEFAULT_THEME === 'dark'
    ? 'dark'
    : process.env.NEXT_PUBLIC_DEFAULT_THEME === 'light'
      ? 'light'
      : 'system';
// SETTINGS

export const ALLOW_PUBLIC_DOWNLOADS =
  process.env.NEXT_PUBLIC_ALLOW_PUBLIC_DOWNLOADS === '1';
export const SOCIAL_NETWORKS = parseSocialKeysFromString(
  // Legacy environment variable
  process.env.NEXT_PUBLIC_HIDE_SOCIAL === '1'
    ? 'none'
    : process.env.NEXT_PUBLIC_SOCIAL_NETWORKS,
);
export const SITE_FEEDS_ENABLED =
  process.env.NEXT_PUBLIC_SITE_FEEDS === '1';
// SCRIPTS & ANALYTICS

export const PAGE_SCRIPT_URLS = process.env.PAGE_SCRIPT_URLS
  ? process.env.PAGE_SCRIPT_URLS
    .split(',')
    .map(url => url.trim())
    .filter(url => /^https:\/\//i.test(url))
  : [];

// INTERNAL

export const ADMIN_DEBUG_TOOLS_ENABLED = process.env.ADMIN_DEBUG_TOOLS === '1';
export const ADMIN_SQL_DEBUG_ENABLED =
  process.env.ADMIN_SQL_DEBUG === '1' &&
  !IS_BUILDING;

export const APP_CONFIGURATION = {
  // Storage
  hasDatabase: HAS_DATABASE,
  postgresProvider: POSTGRES_PROVIDER,
  isPostgresSslEnabled: POSTGRES_SSL_ENABLED,
  postgresSslMode: POSTGRES_SSL_MODE,

  hasDriveStorage: HAS_DRIVE_STORAGE,
  hasCloudflareR2Storage: HAS_CLOUDFLARE_R2_STORAGE,
  hasStorageProvider: (
    HAS_DRIVE_STORAGE ||
    HAS_CLOUDFLARE_R2_STORAGE
  ),
  hasMultipleStorageProviders: HAS_MULTIPLE_STORAGE_PROVIDERS,
  currentStorage: CURRENT_STORAGE,
  hasBackendOrchestrator: BACKEND_ORCHESTRATOR_ENABLED,
  backendOrchestratorBaseUrl: BACKEND_ORCHESTRATOR_BASE_URL,
  hasBackendProcessorSecret: Boolean(
    process.env.BACKEND_PROCESSOR_SHARED_SECRET,
  ),
  // Auth
  hasAuthSecret: Boolean(process.env.AUTH_SECRET),
  // Content
  locale: APP_LOCALE,
  hasLocale: Boolean(process.env.NEXT_PUBLIC_LOCALE),
  domain: SITE_DOMAIN_SHORT,
  hasDomain: Boolean(
    process.env.NEXT_PUBLIC_DOMAIN ||
    // Legacy environment variable
    process.env.NEXT_PUBLIC_SITE_DOMAIN,
  ),
  metaTitle: META_TITLE,
  isMetaTitleConfigured: IS_META_TITLE_CONFIGURED,
  metaDescription: META_DESCRIPTION,
  isMetaDescriptionConfigured: IS_META_DESCRIPTION_CONFIGURED,
  navTitle: NAV_TITLE,
  hasNavTitle: Boolean(CUSTOM_NAV_TITLE),
  navCaption: NAV_CAPTION,
  hasNavCaption: Boolean(NAV_CAPTION),
  pageAbout: PAGE_ABOUT,
  hasPageAbout: Boolean(process.env.NEXT_PUBLIC_SITE_ABOUT),
  // Performance
  isStaticallyOptimized: HAS_STATIC_OPTIMIZATION,
  areMediaStaticallyOptimized: STATICALLY_OPTIMIZED_MEDIA,
  areMediaOGImagesStaticallyOptimized: STATICALLY_OPTIMIZED_MEDIA_OG_IMAGES,
  areMediaCategoriesStaticallyOptimized: STATICALLY_OPTIMIZED_MEDIA_CATEGORIES,
  areMediaCategoryOgImagesStaticallyOptimized:
    STATICALLY_OPTIMIZED_MEDIA_CATEGORY_OG_IMAGES,

  areUniqueMediaNamesEnabled: UNIQUE_MEDIA_NAMES,
  hasImageQuality: Boolean(process.env.NEXT_PUBLIC_IMAGE_QUALITY),
  imageQuality: IMAGE_QUALITY,
  isBlurEnabled: BLUR_ENABLED,
  // Categories
  hasCategoryVisibility:
    Boolean(process.env.NEXT_PUBLIC_CATEGORY_VISIBILITY),
  categoryVisibility: CATEGORY_VISIBILITY,
  showCategoriesOnMobile: SHOW_CATEGORIES_ON_MOBILE,
  showCategoryImageHover: SHOW_CATEGORY_IMAGE_HOVERS,
  collapseSidebarCategories: COLLAPSE_SIDEBAR_CATEGORIES,
  hideTagsWithOneMedia: HIDE_TAGS_WITH_ONE_MEDIA,
  // Sort
  hasDefaultSortBy: Boolean(process.env.NEXT_PUBLIC_DEFAULT_SORT),
  defaultSortBy: USER_DEFAULT_SORT_BY,
  hasNavSortControl: Boolean(process.env.NEXT_PUBLIC_NAV_SORT_CONTROL),
  navSortControl: NAV_SORT_CONTROL,
  // Display
  showKeyboardShortcutTooltips: SHOW_KEYBOARD_SHORTCUT_TOOLTIPS,
  showExifInfo: SHOW_EXIF_DATA,
  showZoomControls: SHOW_ZOOM_CONTROLS,
  showTakenAtTimeHidden: SHOW_TAKEN_AT_TIME,
  showRepoLink: SHOW_REPO_LINK,
  // Grid
  isGridHomepageEnabled: GRID_HOMEPAGE_ENABLED,
  // Design
  hasDefaultTheme: Boolean(process.env.NEXT_PUBLIC_DEFAULT_THEME),
  defaultTheme: DEFAULT_THEME,
  // Settings
  arePublicDownloadsEnabled: ALLOW_PUBLIC_DOWNLOADS,
  hasSocialKeys: Boolean(process.env.NEXT_PUBLIC_SOCIAL_NETWORKS),
  socialKeys: SOCIAL_NETWORKS,
  areSiteFeedsEnabled: SITE_FEEDS_ENABLED,

  // Scripts & Analytics
  hasPageScriptUrls: PAGE_SCRIPT_URLS.length > 0,
  pageScriptUrls: PAGE_SCRIPT_URLS,
  // Internal
  areInternalToolsEnabled: (
    ADMIN_DEBUG_TOOLS_ENABLED ||
    ADMIN_SQL_DEBUG_ENABLED
  ),
  areAdminDebugToolsEnabled: ADMIN_DEBUG_TOOLS_ENABLED,
  isAdminSqlDebugEnabled: ADMIN_SQL_DEBUG_ENABLED,
  // Misc
  baseUrl: BASE_URL,
  baseUrlShare: BASE_URL_SHARE,
  commitSha: VERCEL_GIT_COMMIT_SHA_SHORT,
  commitMessage: VERCEL_GIT_COMMIT_MESSAGE,
  commitUrl: VERCEL_GIT_COMMIT_URL,
};

const ALL_DEPRECATED_ENV_VARS = [{
  old: 'NEXT_PUBLIC_SITE_DOMAIN',
  replacement: 'NEXT_PUBLIC_DOMAIN',
}, {
  old: 'NEXT_PUBLIC_SITE_DESCRIPTION',
  replacement: 'NEXT_PUBLIC_NAV_CAPTION',
}, {
  old: 'NEXT_PUBLIC_SITE_TITLE',
  replacement: 'NEXT_PUBLIC_META_TITLE',
}, {
  old: 'NEXT_PUBLIC_SITE_ABOUT',
  replacement: 'NEXT_PUBLIC_PAGE_ABOUT',
}, {
  old: 'NEXT_PUBLIC_STATICALLY_OPTIMIZE_PAGES',
  replacement: 'NEXT_PUBLIC_STATICALLY_OPTIMIZE_MEDIA',
}, {
  old: 'NEXT_PUBLIC_STATICALLY_OPTIMIZE_OG_IMAGES',
  replacement: 'NEXT_PUBLIC_STATICALLY_OPTIMIZE_MEDIA_OG_IMAGES',
}, {
  old: 'NEXT_PUBLIC_HIDE_SOCIAL',
  replacement: 'NEXT_PUBLIC_SOCIAL_NETWORKS',
}];

export const USED_DEPRECATED_ENV_VARS = ALL_DEPRECATED_ENV_VARS
  .filter(({ old }) => Boolean(process.env[old]));

export const HAS_DEPRECATED_ENV_VARS =
  USED_DEPRECATED_ENV_VARS.length > 0;

export const IS_APP_READY =
  APP_CONFIGURATION.hasDatabase &&
  APP_CONFIGURATION.hasStorageProvider &&
  APP_CONFIGURATION.hasAuthSecret;

export type AppConfiguration = typeof APP_CONFIGURATION;
