# Rootgarden: the viewer

Step 3 of [next-steps.md](next-steps.md). Draft.

## What it is for

Rootplant plants a fault; Rootgarden shows what grew. It opens a bundle and shows its traces the way an observability tool does,
and then, on request, lays the answer key and a tool's answer over them: the planted cause, the path, the decoys, and the tool's
suspects. A person can then see what a benchmark holds and where a tool went wrong.

A general observability tool can import the same traces, and Rootplant's bundles load into one as they are. It has no place for
an answer key or an answer, and it keeps the data on its own server. Rootgarden is ours, runs on the reader's computer, and is
built for this one job.

## Requirements (draft)

| ID | Requirement |
| --- | --- |
| RG-001 | It MUST open a bundle `.zip`, check it against its manifest, and say so when a check fails. |
| RG-002 | It MUST show the traces as a list (flows and runs of shared state) and one trace as a waterfall of spans with their attributes, status, events and links. |
| RG-003 | It MUST follow a span link from a flow to the run of shared state it read, and back. |
| RG-004 | It MUST let the reader filter the flows by the outcome, by any attribute, and by time. |
| RG-005 | It MUST open **blind**: nothing of the answer key shows until the reader turns it on. A blind look is how a person tests their own reading. |
| RG-006 | With the key on, it MUST mark the origin of the cause, each hop of the chain, the symptom spans, the decoys with why each is not the cause, and the affected traces. |
| RG-007 | It MUST open an answer (`schema/answer.schema.json`) for the bundle and mark each suspect, with how `scoring.md` classes the first: cause, cause service, path, decoy or other. |
| RG-008 | It MUST run in the browser, without a server, under the same security headers as Rootplant, and send nothing anywhere. |
| RG-009 | It MUST be usable with the keyboard alone and pass the same accessibility checks as Rootplant. |
| RG-010 | It SHOULD open a folder of bundles with its `index.json` and a folder of answers, and go from a row of a scorecard to that bundle. |
| RG-011 | It MUST NOT open a bundle of a held-out set with its key on. |

## Open questions

1. **A view of Rootplant or an app of its own.** Rootplant already reads bundles, draws a trace garden, and shares the design
   system. A view inside it is less to build. An app of its own keeps Rootplant a generator.
2. **Logs and metrics.** Show them in version 1, or traces only?
3. **Large bundles.** A bundle of 4 000 flows is several hundred thousand spans. The list must be virtual; the waterfall shows one
   trace at a time.
