// The release contract: which repos make up a gruitlog release, and, per
// Worker, what every configuration value is, so the installer knows what to
// generate, share, ask for or derive. build-release.mjs refuses to build when
// a repo has a var or .dev.vars.example key that isn't classified here, so a
// new setting can't silently go missing from someone's installation.
//
// Env value sources:
//   fixed            the same value on every installation (from wrangler.jsonc, or `value`)
//   public_url       https://<the installation's address>
//   shared           one generated secret for several Workers (`key`)
//   generate         a random secret, created once per installation (`format`)
//   install          answered by the admin in the installer
//   optional         feature-specific, may stay unset
//   dev              local development only, never set by the installer

export const GITHUB_ORG = 'gruitlog-org';

const LOGIN = {
  DEFAULT_IDP_ISSUER_URL: { kind: 'secret', source: 'install', question: 'login.issuer' },
  DEFAULT_IDP_CLIENT_ID: { kind: 'secret', source: 'install', question: 'login.clientId' },
  DEFAULT_IDP_CLIENT_SECRET: { kind: 'secret', source: 'install', question: 'login.clientSecret' },
};

// In deploy order: every Worker's service bindings point at Workers above it.
export const COMPONENTS = [
  {
    name: 'gruitlog-frontends',
    build: ['npm', 'run', 'build'],
    env: {},
  },
  {
    name: 'gruitlog-backend',
    database: { name: 'gruitlog-backend', schema: 'schema.sql', migrations: 'migrations' },
    env: {
      PUBLIC_BASE_URL: { kind: 'var', source: 'public_url' },
      // Only to tell a provider with restricted clients who may sign in; the bff signs people in.
      ...LOGIN,
      INSTANCE_ADMIN_EMAILS: { kind: 'secret', source: 'install', question: 'admins' },
      ORG_CREATION: { kind: 'var', source: 'fixed', value: 'single' },
      // The public demo only, never on anyone's own installation.
      BOOTSTRAP_API_KEY: { kind: 'secret', source: 'optional', note: 'demo installation only (the bootstrapper’s key)' },
      DEMO_INSTALL_URL: { kind: 'var', source: 'optional', note: 'demo installation only; set by the installer' },
      // For notifications: a P-256 private key, PKCS#8 in base64 (src/notify/web-push.ts).
      WEB_PUSH_KEY: { kind: 'secret', source: 'generate', format: 'p256-pkcs8' },
      // How it sends mail (src/mail.ts), when the admin set that up in the installer.
      MAIL_CONFIG: { kind: 'secret', source: 'optional', note: 'the mail service and its key; set by the installer' },
      // Set by the installer (the same value as the bff's): its quiet check before an automatic update.
      INSTALLER_INTERNAL_KEY: { kind: 'secret', source: 'optional', note: 'the installer’s quiet check and the morning’s notifications (/internal/…)' },
    },
  },
  {
    name: 'gruitlog-bff',
    // The one public Worker: the installation's address points here.
    publicEntry: true,
    env: {
      SESSION_TTL: { kind: 'var', source: 'fixed' },
      FRONTEND_URL: { kind: 'var', source: 'public_url' },
      // The root of the bff's own keys: a new one signs everybody out.
      BFF_INTERNAL_KEY: { kind: 'secret', source: 'generate', format: 'hex32' },
      ...LOGIN,
      DEFAULT_IDP_SCOPES: { kind: 'secret', source: 'optional', note: 'e.g. "openid profile email" for Google' },
      SOURCE_URL: { kind: 'var', source: 'optional', note: 'the AGPL "Broncode" link; unset = the upstream repos' },
      GRUITLOG_VERSION: { kind: 'var', source: 'optional', note: 'the installed release, shown in the footer; set by the installer' },
      RADJOW_VERSION: { kind: 'var', source: 'optional', note: 'the installed release, the name of GRUITLOG_VERSION for an installer before 0.9.0' },
      GIT_COMMIT_SHA: { kind: 'var', source: 'optional', note: 'set by the installer, from the manifest' },
      // Set by the installer, with an INSTALLER binding, when it moves behind gruitlog.
      INSTALLER_INTERNAL_KEY: { kind: 'secret', source: 'optional', note: 'the installer behind /installer' },
      BACKEND_LOCAL_URL: { kind: 'var', source: 'dev' },
      FRONTENDS_LOCAL_URL: { kind: 'var', source: 'dev' },
    },
  },
];

// The installer itself: part of every release, but not one of the components
// above, it installs them. Uploaded onto a new account by the bootstrapper,
// and by an installer over itself before it updates gruitlog. Its own sources:
//   bootstrap        a secret the bootstrapper sets (the handoff; the state key)
//   release_version  the version of the release it comes from
export const INSTALLER = {
  name: 'gruitlog-installer',
  env: {
    RELEASES_INDEX_URL: { kind: 'var', source: 'fixed' },
    INSTALLER_RELEASE: { kind: 'var', source: 'release_version' },
    // The root of the key that seals its state: set once, must never change.
    INSTALLER_STATE_KEY: { kind: 'secret', source: 'bootstrap', note: 'set once by the bootstrapper, never changed' },
    BOOTSTRAP_CONFIG: { kind: 'secret', source: 'bootstrap', note: 'the bootstrapper hands over the token, login client and owner' },
    CLOUDFLARE_API_BASE: { kind: 'var', source: 'dev' },
  },
};
