# Security

Report a weakness in Rootlab through the private vulnerability report of this repository (the Security tab, "Report a
vulnerability"). Do not open a public issue for it.

A report is answered normally within a week. Only the latest release receives fixes: a fix comes in a new release, not in an
older one.

What the browser app keeps, sends and refuses is in [rootplant/SECURITY.md](rootplant/SECURITY.md). It holds a rule for each
claim, and `npm run check` in `rootplant/` fails when the code stops matching it.

The datasets are synthetic: they hold no personal data and no customer traces.
