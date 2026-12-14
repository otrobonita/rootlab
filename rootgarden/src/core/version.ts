declare const __ROOTGARDEN_VERSION__: string | undefined;

/** The version of Rootgarden from Git, injected at build time. */
export const ROOTGARDEN_VERSION: string =
  typeof __ROOTGARDEN_VERSION__ === 'string' && __ROOTGARDEN_VERSION__.length > 0 ? __ROOTGARDEN_VERSION__ : 'dev';
