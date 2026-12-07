/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_BUSINESS_ID?: string;
  readonly VITE_APP_ENV?: string;
  /** "false" turns visitor tracking off; "true" also turns it on in dev. Default: on in production builds only. */
  readonly VITE_VISITOR_TRACKING_ENABLED?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
