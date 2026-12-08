// Patterns shared by the file check (scripts/check.mjs) and the history check (scripts/history-check.mjs), so the
// files of today and the history are judged by the same definitions. Each pattern is written so that it does not match
// this file itself.

/**
 * A path of someone's computer: a folder on a Windows drive, a home folder on Linux or macOS, or a file URL. The system
 * folders every Windows computer has (Windows, Program Files) are not personal and are let through.
 */
export const LOCAL_PATH =
  /\b[A-Za-z]:[\\/](?!Windows[\\/]|Program Files(?: \(x86\))?[\\/])(?:[A-Za-z0-9_. -]+[\\/])+|(?:^|[\s"'(=`])\/(?:home|Users|root)\/[A-Za-z0-9_.-]+\/|file:\/\/\//;

/** An email address. */
export const MAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

/** The only addresses that may appear: the code host's noreply addresses and reserved example domains. */
export const MAIL_OK = /@(?:users\.noreply\.github\.com|example\.(?:com|org|net|test))$/i;

/** What must never be committed. */
export const SECRETS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'a token of a code host'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'an access key of a cloud'],
  [/\bsk-[A-Za-z0-9_-]{24,}/, 'a key of an API'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'a token of a chat service'],
  [/\b(?:password|passwd|secret|api[_-]?key|token)\b\s*[:=]\s*["'][^"'\s]{8,}["']/i, 'a password or a key with a value'],
];
