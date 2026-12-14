// Patterns shared by the file check (scripts/check.mjs). Each pattern is written so that it does not match this file itself.

export const LOCAL_PATH =
  /\b[A-Za-z]:[\\/](?!Windows[\\/]|Program Files(?: \(x86\))?[\\/])(?:[A-Za-z0-9_. -]+[\\/])+|(?:^|[\s"'(=`])\/(?:home|Users|root)\/[A-Za-z0-9_.-]+\/|file:\/\/\//;

export const MAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

export const MAIL_OK = /@(?:users\.noreply\.github\.com|example\.(?:com|org|net|test))$/i;

export const SECRETS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'a token of a code host'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'an access key of a cloud'],
  [/\bsk-[A-Za-z0-9_-]{24,}/, 'a key of an API'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'a token of a chat service'],
  [/\b(?:password|passwd|secret|api[_-]?key|token)\b\s*[:=]\s*["'][^"'\s]{8,}["']/i, 'a password or a key with a value'],
];
