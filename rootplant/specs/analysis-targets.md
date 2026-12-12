# Send targets: where a generated dataset goes

| | |
|---|---|
| Status | Today: built. Next step: design, not built |
| Requirement | RP-UX-070 in [root-plant-spec.md](root-plant-spec.md) |
| Code | `src/ui/analysis-targets.ts`, the Send block in `src/ui/app.ts` |
| Date | 2026-11-15; the gateway replaced Rootproof as the default target on 2026-11-22, and became the only target on 2026-12-12 |

## 1. Today

Send is a split button at the bottom of the Dataset section. The main part sends the generated dataset to the trace
gateway, the one target. The narrow part opens the gateway's settings: its address and its token.

| Target | Default endpoint | Request | After a successful send |
|---|---|---|---|
| **Gateway** | `http://127.0.0.1:4318` | `POST <endpoint>/v1/traces`, `Content-Type: application/json`, with `Authorization: Bearer <token>` when a token was typed. One request per 20 traces: the export objects of `traces.otlp.json`, joined into one OTLP/JSON body | Nothing is opened. The status line says how many traces went in how many requests |

**Only the traces leave** (2026-12-01). The answer key, the scenario, the manifest and the template's files name the
cause or point at it, and a system under test must not get them (`../schema/bundle-format.md`, section 2). A test
fails when any other file is in what is sent.

**The name that goes with the traces** (owner, 2026-12-07). The download's name holds the scenario name, which often
names the fault. A caller's `sendForAnalysis` gets `rootplant-<bundle id>.zip` (`sendFileName`) and no scenario name:
the bundle id is a hash and says nothing of the fault (RP-OUT-010). The download keeps its full name. The gateway gets
no name.

The gateway target (owner, 2026-11-22):

- A gateway is an OpenTelemetry Collector that takes OTLP over HTTP. Send gives it the traces as an application's
  agents give it theirs.
- Only `traces.otlp.json` is unpacked and sent. The answer key and the manifest stay in the browser, so what arrives is
  blind, like real traffic.
- A gateway asks for its receiver's token. The token is typed in the gateway's settings, is kept in memory for the page
  that is open, and is never written to `localStorage` or anywhere else. Closing or reloading the page forgets it.
- A gateway on this computer must allow this page's origin (the Collector receiver's `cors` setting), because a
  browser asks before it sends a request with a token.
- Earlier targets are removed: Rootproof (2026-11-22) and a second local target (2026-12-12). A saved choice of either
  falls back to the gateway, and the gateway address saved beside it is kept.

Rules:

- An endpoint is an `http` address on this computer: the host must be `127.0.0.1` or `localhost`, with any port.
  Besides the app's own origin, the Content-Security-Policy allows exactly that (`connect-src`). `https` is refused,
  since the policy doesn't allow it. A user name, password, query or fragment is refused, so a secret can't be pasted
  into it.
- The endpoint is checked again when Send makes the request, whatever path it came by: the settings form, saved
  settings or a caller's `analysisEndpoints`. A default that fails the check is ignored.
- Send opens no page after it sends.
- The endpoint is saved in this browser only, under `localStorage['rootplant.analysis.v1']`. A caller of
  `mountRootplant(..., { analysisEndpoints })` can set the default, and tests replace the network call with
  `sendForAnalysis`.
- Rootplant sends no credentials and stores none. The gateway is a local service today.
- A failed send names the target and the address it tried.

## 2. Later: targets that need a login

Sending to a target that needs a login would need a server-side relay that holds the credentials, so that the browser never holds a
long-lived secret. Nothing of this is built, and no design is fixed here. A static app has no place to keep a secret: anything it can
read, the person at the keyboard can read too.
