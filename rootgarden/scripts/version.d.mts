/** The version of this checkout, from Git: a tag without its leading v, or the short id of the commit. */
export function gitVersion(env?: Record<string, string | undefined>): string;
