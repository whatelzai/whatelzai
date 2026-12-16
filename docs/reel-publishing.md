# Trial Reel worker for @elz.ming

Run from the app root with Node 22.13+ and project dependencies. This is a local CLI. It has no deployed scheduler and never uses the existing image publisher or a browser session.

## Prepare offline

Use a single private directory outside Git for every weekly queue and the shared ledger. Use immutable, distinct paths for final renders. The worker recognises names such as `001-leg-press.mp4`. Set the first slot in ISO 8601 with a timezone. Each subsequent file gets one hour later, in filename order.

```sh
mkdir -p -m 700 "$HOME/.elz-trials"
queue="$HOME/.elz-trials/week-01.json"
node scripts/reel-trials.mjs "$queue" --init /path/to/exports --start 2027-01-04T08:00:00+08:00
node scripts/reel-trials.mjs "$queue"
```

Review the actual videos, audio rights, captions, claims, and schedule. Upload only selected finished exports to a host that allows Meta to retrieve the direct HTTPS URL. A signed link must remain accessible during processing. Keep raw footage private. This CLI does not upload or sign videos. Do not commit queues, links or tokens.

Every row starts with `approved: false`. Supply the matching `videoUrl` and optional `caption`, then set `approved` to true only after authorising that specific post. The offline command checks the queue without accessing the account. It reports all due approvals including any already completed.

## Live operation only after authorisation

Configure `IG_USER_ID` and `IG_ACCESS_TOKEN` in the local worker's secret environment using an Instagram Login professional account with basic, content publishing and insights access. The worker checks both ID and username. It does not extract existing WhatELZ credentials. Confirm the account supports Trial Reels with a single authorised pilot before considering larger batches.

```sh
node scripts/reel-trials.mjs "$queue" --publish --confirm elz.ming
```

This command can publish publicly to non-followers. Each invocation advances one due item by one step. The first creates a Reel container with manual graduation. Repeat around once per minute to check readiness and publish once finished. Re-run from a single scheduler only when desired. Stop invoking it to pause. No new container is created for an hour after publication, so backlog can shift actual times. The worker never graduates a post or falls back to regular Reels. Check results in Instagram. Meta limits, account eligibility and enforcement still apply.

For a read-only call to Meta that appends timestamped performance snapshots locally, run the following about 24 and 72 hours after posting. Each run queries every completed post in the shared ledger. Monitor API limits before broad use.

```sh
node scripts/reel-trials.mjs "$queue" --insights
```

Inspect `elz-ming-ledger.json` alongside the queue. Join by ID to compare views, reach, likes, comments, saves and shares at similar ages. Missing metrics are unavailable, not zero.

## Recovery

Keep the same queue directory, row IDs and URL paths. Idempotency is local to this ledger and detects repeated IDs or HTTPS paths even if their signatures change. Copies at new URLs or independent machines cannot be detected. Do not edit a pending caption or replace a video. Unapproving a pending row pauses the queue.

A lost response can leave a row at `creating` or `publishing`. The worker stops new operations in that case. Verify the remote result and container status before reconciling the entry manually with its actual container or published media ID. Never blindly retry. For expired or rejected containers, confirm no publication and preserve a ledger backup before clearing the failed entry. Remove a stale lock only after checking the recorded process has stopped.

## Checks and references

Run `node --test scripts/reel-trials.test.mjs` for mocked tests with no network requests.

- [Meta publishing guide including Trial Reels, status and limits](https://developers.facebook.com/documentation/instagram-platform/content-publishing)
- [Media insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights)
