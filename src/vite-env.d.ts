/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_VERTICAL: string;
  readonly VITE_N8N_WEBHOOK_PATH: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
