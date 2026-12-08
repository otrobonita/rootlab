# Send targets: where a generated dataset goes

| | |
|---|---|
| Status | Today: built. Next step: design, not built |
| Requirement | RP-UX-070 in [root-plant-spec.md](root-plant-spec.md) |
| Code | `src/ui/analysis-targets.ts`, the Send block in `src/ui/app.ts` |
| Date | 2026-11-15; the gateway replaced Rootproof as the default target on 2026-11-22 |

## 1. Today

Send is a split button at the bottom of the Dataset section. The main part sends the generated dataset to the chosen
target. The caret part opens a menu to pick the target or change its address.

| Target | Default endpoint | Request | After a successful send |
|---|---|---|---|
| **Gateway** (default) | `http://127.0.0.1:4318` | `POST <endpoint>/v1/traces`, `Content-Type: application/json`, with `Authorization: Bearer <token>` when a token was typed. One request per 20 traces: the export objects of `traces.otlp.json`, joined into one OTLP/JSON body | Nothing is opened. The status line says how many traces went in how many requests. The result is read in Ordinance, on the Root Cause page |
| **Ordinance** | `http://127.0.0.1:8766` | `POST <endpoint>/api/inbox?dataset=rootplant-<bundle id>&filename=rootplant-<bundle id>.zip`, `Content-Type: application/zip`. The body is a zip that holds `traces.otlp.json` and no other file | Opens Ordinance at `<endpoint>/`, where the user approves the traces in the inbox |

**Only the traces leave, whatever the target** (2026-12-01). The answer key, the scenario, the manifest and the template's
files name the cause or point at it, and a system under test must not get them (`../schema/bundle-format.md`, section 2).
Until that day the Ordinance target posted the whole dataset, answer key included. A test fails when any other file is
in what is sent.

**The name that goes with the traces** (owner, 2026-12-07). The Ordinance target passed the zip name, and the zip name
holds the scenario name, which often names the fault. It now passes `rootplant-<bundle id>` and `rootplant-<bundle id>.zip`
(`sendFileName`): the bundle id is a hash and says nothing of the fault (RP-OUT-010). An embedding host's
`sendForAnalysis` gets the same name and no scenario name. The download keeps its full name. The gateway target sends no name.

The gateway target (owner, 2026-11-22):

- A gateway is an OpenTelemetry Collector that takes OTLP over HTTP, such as Ordinance's trace gateway. Send gives it the
  traces as a customer's agents give it theirs. The gateway redacts and signs them and sends them on to Ordinance.
- Only `traces.otlp.json` is unpacked and sent. The answer key and the manifest stay in the browser, so what arrives is
  blind, like real traffic.
- A gateway asks for its receiver's token. The token is typed in the endpoint editor, is kept in memory for the page
  that is open, and is never written to `localStorage` or anywhere else. Closing or reloading the page forgets it.
- A gateway on this computer must allow this page's origin (the Collector receiver's `cors` setting), because a
  browser asks before it sends a request with a token.
- The earlier default target, Rootproof (`POST /api/v1/analyze`, the zip), is removed. A saved choice of it falls back
  to the gateway.

Rules:

- An endpoint is an `http` address on this computer: the host must be `127.0.0.1` or `localhost`, with any port.
  Besides the app's own origin, the Content-Security-Policy allows exactly that (`connect-src`). `https` is refused,
  since the policy doesn't allow it. A user name, password, query or fragment is refused, so a secret can't be pasted
  into it.
- The endpoint is checked again when Send makes the request, whatever path it came by: the editor, saved settings or
  an embedding host's `analysisEndpoints`. A host default that fails the check is ignored.
- The page opened after a send must also be an address on this computer. Any other address, or a `javascript:` or
  `file:` URL, is not opened. It opens with `noopener,noreferrer`.
- The chosen target and the endpoints are saved in this browser only, under `localStorage['rootplant.analysis.v1']`.
  An embedding host can set defaults with `mountRootplant(..., { analysisEndpoints })`, and can replace the network
  call with `sendForAnalysis`.
- Rootplant sends no credentials and stores none. Both targets are local services today.
- A failed send names the target and the address it tried.

## 2. Later: targets that need a login

Sending to a target that needs a login would need a server-side relay that holds the credentials, so that the browser never holds a
long-lived secret. Nothing of this is built, and no design is fixed here. A static app has no place to keep a secret: anything it can
read, the person at the keyboard can read too.
