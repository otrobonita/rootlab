/// <reference types="vite/client" />

declare module '*.yaml?raw' {
  const content: string;
  export default content;
}

declare module '*.svg?raw' {
  const content: string;
  export default content;
}

/** Set by the build from Git (vite.config.ts). Not there when the sources are loaded without the build. */
declare const __ROOTPLANT_VERSION__: string | undefined;
