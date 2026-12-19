// https://nuxt.com/docs/api/configuration/nuxt-config
import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  app: {
    head: {
      title: 'E&T-dagene',
      link: [
        {
          rel: 'icon',
          href: '/images/favicon-light.ico',
          type: 'image/x-icon',
          media: '(prefers-color-scheme: light)',
        },
        {
          rel: 'icon',
          href: '/images/favicon.ico',
          type: 'image/x-icon',
          media: '(prefers-color-scheme: dark)',
        },
      ],
    },
  },
  runtimeConfig: {
    // wide-event logging (read by server/utils/logger.ts)
    logLevel: process.env.LOG_LEVEL ?? '',
    logSampleRate: process.env.LOG_SAMPLE_RATE ?? '',
    serviceName: process.env.SERVICE_NAME ?? '',
    // used by firebase admin sdk
    firebaseAdminType: process.env.NUXT_FIREBASE_ADMIN_TYPE ?? '',
    firebaseAdminProjectId: process.env.NUXT_FIREBASE_ADMIN_PROJECT_ID ?? '',
    firebaseAdminPrivateKeyId:
      process.env.NUXT_FIREBASE_ADMIN_PRIVATE_KEY_ID ?? '',
    firebaseAdminPrivateKey: process.env.NUXT_FIREBASE_ADMIN_PRIVATE_KEY ?? '',
    firebaseAdminClientEmail:
      process.env.NUXT_FIREBASE_ADMIN_CLIENT_EMAIL ?? '',
    firebaseAdminClientId: process.env.NUXT_FIREBASE_ADMIN_CLIENT_ID ?? '',
    firebaseAdminAuthUri: process.env.NUXT_FIREBASE_ADMIN_AUTH_URI ?? '',
    firebaseAdminTokenUri: process.env.NUXT_FIREBASE_ADMIN_TOKEN_URI ?? '',
    firebaseAdminAuthProviderCertUrl:
      process.env.NUXT_FIREBASE_ADMIN_AUTH_PROVIDER_CERT_URL ?? '',
    firebaseAdminClientCertUrl:
      process.env.NUXT_FIREBASE_ADMIN_CLIENT_CERT_URL ?? '',
    firebaseAdminUniverseDomain:
      process.env.NUXT_FIREBASE_ADMIN_UNIVERSE_DOMAIN ?? '',
    firebaseAdminStorageBucket:
      process.env.NUXT_FIREBASE_ADMIN_STORAGE_BUCKET ?? '',
    // outgoing mail through one mailbox; unset in development, where mail is printed instead
    smtpHost: process.env.NUXT_SMTP_HOST ?? '',
    smtpPort: process.env.NUXT_SMTP_PORT ?? '465',
    smtpUser: process.env.NUXT_SMTP_USER ?? '',
    smtpPassword: process.env.NUXT_SMTP_PASSWORD ?? '',
    mailFrom: process.env.NUXT_MAIL_FROM ?? '',
    public: {
      firebaseApiKey: process.env.NUXT_PUBLIC_FIREBASE_API_KEY ?? '',
      firebaseAuthDomain: process.env.NUXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
      firebaseDatabaseUrl: process.env.NUXT_PUBLIC_FIREBASE_DATABASE_URL ?? '',
      firebaseProjectId: process.env.NUXT_PUBLIC_FIREBASE_PROJECT_ID ?? '',
      firebaseStorageBucket:
        process.env.NUXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '',
      firebaseMessagingSenderId:
        process.env.NUXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
      firebaseAppId: process.env.NUXT_PUBLIC_FIREBASE_APP_ID ?? '',
      firebaseMeasurementId:
        process.env.NUXT_PUBLIC_FIREBASE_MEASUREMENT_ID ?? '',
    },
  },

  // our composables and stores are imported explicitly; Vue and Nuxt APIs stay automatic (#583)
  imports: {
    scan: false,
  },

  // Nuxt 4 turns this check on; the code is not written for it yet
  typescript: {
    tsConfig: { compilerOptions: { noUncheckedIndexedAccess: false } },
  },

  css: ['@/assets/scss/main.scss', '@/assets/css/admin.css'],

  vite: {
    plugins: [tailwindcss()],
  },

  // components are imported explicitly, not auto-imported (#583)
  components: { dirs: [] },

  modules: [
    '@nuxtjs/i18n',
    '@pinia/nuxt',
    'vuetify-nuxt-module',
    '@vueuse/nuxt',
    // Server code imports what it uses (#583). Last, because modules add their server
    // auto-imports in `nitro:config`.
    (_, nuxt) => {
      nuxt.hook('nitro:config', (config) => {
        config.imports = { ...config.imports, autoImport: false }
      })
    },
  ],

  routeRules: {
    // The page for companies is the FAQ again
    '/for-companies': { redirect: { to: '/faq', statusCode: 301 } },
    '/en/for-companies': { redirect: { to: '/en/faq', statusCode: 301 } },
    // logos and graphics change rarely; a day in the browser, revalidated in the background after
    '/images/**': {
      headers: {
        'cache-control': 'public, max-age=86400, stale-while-revalidate=604800',
      },
    },
  },

  nitro: {
    experimental: {
      openAPI: true,
      tasks: true,
    },
    // Times are the server's, UTC in production
    scheduledTasks: {
      '0 3 * * *': ['users:retention'],
      '30 3 * * *': ['invitations:prune'],
      // 1 June, a few months after the fair; see nextFairFrom in domain/authorization/affiliation
      '0 4 1 6 *': ['companies:tier-reset'],
    },
    openAPI: {
      meta: {
        title: 'E&T-dagene API',
        description: 'HTTP API for etdagene.no',
        // Overridden by the docs workflow with branch + short SHA
        version: process.env.DOCS_VERSION ?? 'dev',
      },
      // The spec is served in `nuxt dev`, and prerendered to a static file by
      // the docs workflow. It is never part of the production image — the docs
      // are published to docs.etdagen.no instead, so the live site exposes no
      // route enumerating the API.
      production: process.env.DOCS_BUILD === 'true' ? 'prerender' : false,
    },
  },

  // the public pages; the admin and company panels are built on shadcn-vue
  vuetify: {
    vuetifyOptions: './config/vuetify/vuetify.config.ts',
  },

  i18n: {
    langDir: 'locales',
    strategy: 'prefix_except_default',
    // the alternate and canonical links need an absolute origin; NUXT_PUBLIC_I18N_BASE_URL overrides it
    baseUrl: 'https://etdagene.no',
    locales: [
      {
        code: 'no',
        language: 'nb-NO',
        name: 'Norsk',
        file: 'nb-NO.json',
        isCatchallLocale: true,
      },
      {
        code: 'en',
        language: 'en-GB',
        name: 'English',
        file: 'en-GB.json',
      },
    ],
    defaultLocale: 'no',
    // relative to the i18n/ directory (@nuxtjs/i18n v10)
    vueI18n: '../config/i18n.config.ts',
    detectBrowserLanguage: false,
  },

  // enable nuxt devtools
  devtools: {
    enabled: false,
  },

  devServer: {
    host: '0.0.0.0', // default: localhost
  },

  hooks: {
    // Our error handler runs before Nuxt's: it logs every error and answers API requests, and
    // leaves page requests to Nuxt's error page.
    'nitro:config'(config) {
      config.errorHandler = [
        '~/server/errors/handler',
        ...[config.errorHandler ?? []].flat(),
      ]
    },
  },

  compatibilityDate: '2024-12-26',
})
