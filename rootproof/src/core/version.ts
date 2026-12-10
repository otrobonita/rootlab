/**
 * The version of Rootproof, as the build read it from Git (scripts/version.mjs): a tag, or the short id of the commit. No
 * version number is typed anywhere in the code. A scorecard carries it as `scorer.version` (SC-009).
 *
 * Code that is loaded without the build or the command gets "unversioned".
 */
export const ROOTPROOF_VERSION: string = typeof __ROOTPROOF_VERSION__ === 'string' ? __ROOTPROOF_VERSION__ : 'unversioned';
