/** The version of this checkout, from Git: a release tag `vX.Y.Z` without its v, or the short id of the commit. */
export function gitVersion(env?: Record<string, string | undefined>): string;
