# Instagram Reel scheduling

Use [Reel bank](https://admin.whatelz.ai/personal/reels) → Schedule. The default destination is @whatelz.ai for English AI and community content. Choose @kingstonshuo for Chinese community content or @elz.ming for personal posts. @elzinsg stays outside the publishing queue. Threads, account creation and follow actions are separate.

## Audience rule for every account

| Live followers           | Instagram delivery                |
| ------------------------ | --------------------------------- |
| 0–199                    | Regular Reel shared to the feed   |
| 200 or more              | Trial Reel with manual graduation |
| Count missing or invalid | Hold publication                  |

200 is the owner's switch point. [Meta's Trial Reels implementation](https://developers.facebook.com/documentation/instagram-platform/content-publishing) controls actual availability. WhatELZ reads [followers_count](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user) directly for the exact connected ID and username on each preparation and again before publication. If the account crosses the threshold in either direction while Instagram processes the video, WhatELZ rebuilds it for the new audience. The unused container expires. A rejected Trial never falls back to a regular post. History shows the last count and mode used. Promotion of a Trial to followers remains manual in Instagram.

## Prepare a batch

1. Select the account and check followers and music. Choose up to 168 finished MP4 files per batch, each at most 100 MiB. Source footage stays separate. The owner supplies final renders, including all on-screen text.
2. Review filename order, captions, volume and the first Singapore start time. Each subsequent file gets the next hour. Save as drafts. Preview uploaded videos before approving them. The music is picked at preparation time and will be absent from silent previews.
3. Select future drafts and approve the exact batch for that account. Allowed times are at least an hour apart per account. Cancel individual jobs before they reach the publishing state. One account's queue cannot authorize another account's posts.

## Connect Meta and enable delivery

The production Admin uses Facebook Login for Business with a User access token and a Facebook Page linked to each Instagram professional account. Use a configuration that permits Page selection with `pages_show_list`, `pages_read_engagement`, `instagram_basic` and `instagram_content_publish`. Confirm Meta app access and eligibility for each account. [Meta's Audio API](https://developers.facebook.com/documentation/instagram-platform/content-publishing/audio-api) supplies the trending music list available for third-party publishing.

- Apply migrations `20261217022032` and `20261217022620`. The database grants access only to the server. Keep the existing owner ID, Daily encryption key and cron secret in production.
- Register the exact redirect URI `https://admin.whatelz.ai/api/reel-bank/connect`. Configure the three server secrets `META_REEL_APP_ID`, `META_REEL_APP_SECRET` and `META_REEL_CONFIG_ID`. Use Connect Meta for each destination. Grants are encrypted and scoped to the owner and account. Reconnect before expiry. Disconnect removes the saved grant locally. Manage upstream permissions in Meta.
- Alternatively, supply the matching server-side IG user ID and Facebook user token pair from `.env.example`. An environment pair takes precedence for that account. Keep all credentials out of source files, captions, logs and browser code.
- Keep `REEL_PUBLISH_ENABLED` off until connection checks pass. Set it to `true` in production and deploy before approving a pilot. The switch alone never approves drafts. Check the pilot in Instagram before approving a full week.

## Scheduling and recovery

WhatELZ runs the schedule on a one-minute production cron. It starts preparation up to two minutes early. It checks quota, rotates trending tracks of at least 20 seconds across the last 12 published selections per account, signs the private video for ten minutes and creates a container. It waits until the scheduled minute and a ready container before publishing. Actual timing depends on cron and processing delays. The 168 slots are a planning capacity. Meta can restrict delivery.

Invalid credentials, missing music, or quota failures prevent publication. Status reads may retry within the ten-minute window. If a publish response is uncertain, check the account manually before requeuing anything. The worker never automatically repeats an uncertain publish. To pause, disable the switch and redeploy. Cancel unneeded approvals before re-enabling. To roll back, revert the application change with publishing disabled and leave the private tables intact.

Run `node --import tsx --test scripts/reel*.test.ts scripts/reel-trials.test.mjs` for offline tests.

## Legacy local Trial worker for @elz.ming

The old CLI is separate from the admin queue. It pauses when Meta cannot confirm at least 200 followers. A prior Trial-only approval never authorizes a regular post. For regular posting, stop the CLI and use the WhatELZ queue. Never run both for the same exports.

Run from the app root with Node 22.13+ and project dependencies. This is a local CLI. It has no deployed scheduler and never uses the existing image publisher or a browser session.

### Prepare offline

Use a single private directory outside Git for every weekly queue and the shared ledger. Use immutable, distinct paths for final renders. The worker recognises names such as `001-leg-press.mp4`. Set the first slot in ISO 8601 with a timezone. Each subsequent file gets one hour later, in filename order.

```sh
mkdir -p -m 700 "$HOME/.elz-trials"
queue="$HOME/.elz-trials/week-01.json"
node scripts/reel-trials.mjs "$queue" --init /path/to/exports --start 2027-01-04T08:00:00+08:00
node scripts/reel-trials.mjs "$queue"
```

Review the actual videos, audio rights, captions, claims, and schedule. Upload only selected finished exports to a host that allows Meta to retrieve the direct HTTPS URL. A signed link must remain accessible during processing. Keep raw footage private. This CLI does not upload or sign videos. Do not commit queues, links or tokens.

Every row starts with `approved: false`. Supply the matching `videoUrl` and optional `caption`, then set `approved` to true only after authorising that specific post. The offline command checks the queue without accessing the account. It reports all due approvals including any already completed.

### Live operation only after authorisation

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

### Recovery

Keep the same queue directory, row IDs and URL paths. Idempotency is local to this ledger and detects repeated IDs or HTTPS paths even if their signatures change. Copies at new URLs or independent machines cannot be detected. Do not edit a pending caption or replace a video. Unapproving a pending row pauses the queue.

A lost response can leave a row at `creating` or `publishing`. The worker stops new operations in that case. Verify the remote result and container status before reconciling the entry manually with its actual container or published media ID. Never blindly retry. For expired or rejected containers, confirm no publication and preserve a ledger backup before clearing the failed entry. Remove a stale lock only after checking the recorded process has stopped.

### CLI checks and references

Run `node --test scripts/reel-trials.test.mjs` for mocked tests with no network requests.

- [Meta publishing guide including Trial Reels, status and limits](https://developers.facebook.com/documentation/instagram-platform/content-publishing)
- [Media insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights)
