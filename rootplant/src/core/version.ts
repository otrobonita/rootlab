/**
 * The version of Rootplant, as the build read it from Git (scripts/version.mjs): a tag, or the short id of the commit. No
 * version number is typed anywhere in the code. A bundle's manifest carries it as `generator_version`, so that a reader of
 * the bundle knows which generator made it.
 *
 * Code that is loaded without the build (a script that imports the sources directly) gets "unversioned".
 */
export const ROOTPLANT_VERSION: string = typeof __ROOTPLANT_VERSION__ === 'string' ? __ROOTPLANT_VERSION__ : 'unversioned';

/**
 * The version as a person reads it in the app: a release (`1.0.0`, from the tag `v1.0.0`) as `v1.0.0`, anything else, such
 * as a commit id, as it is. Only for display; `generator_version` and the bundle id keep the version unchanged.
 */
export function displayVersion(version: string = ROOTPLANT_VERSION): string {
  return /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version) ? `v${version}` : version;
}
