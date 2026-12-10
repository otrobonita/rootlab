/** The version of this checkout, from Git: a tag `rootproof-vX.Y.Z` without its prefix, or the short id of the commit. */
export function gitVersion(env?: Record<string, string | undefined>): string;
