# WhatELZ Content Studio

Open [NM Business → Marketing](https://admin.whatelz.ai/marketing). Only the configured owner can use this workspace. Install the Reel migrations first, then apply the Content Studio migrations `20261228173201` and `20261229015500` before deploying the app.

## From a shoot to a batch

1. **Library** — Upload photos and videos to [00-Incoming](https://drive.google.com/drive/folders/19PZAG9EcibORI_-r6XauudCiKkHzgP-a). A subfolder such as `2027-01-05 Bishan Night Run` becomes a collection. Codex indexes file IDs, names, content hashes, sizes and folder names hourly while the Mac and desktop app are running. Identical files keep their first reference. Keep originals in that folder tree. Moving, deleting or replacing media can break older references. The index is additive and leaves the originals alone.
2. **Create** — Select up to ten photos or ten clips in order. Set one destination account, name the campaign, reorder frames, enter optional on-screen text and choose formats. Photos produce 4:5 feed JPEGs, ordered carousels, vertical Story frames, or a silent 9:16 slideshow Reel. Each clip produces a separate Reel or Story. Use Reels of 3–90 seconds and Stories of 3–60 seconds. Finished 9:16 MP4s pass through unchanged without overlays. Other videos require a browser with supported MP4 capture. Keep the tab in front during real-time rendering. A folder can contain more than ten files.
3. **Copy** — Supply the idea and a closing line, or use the account prompt. Every output gets its own editable caption except Stories, where text is part of the rendered file. Turn on Content HQ to share just the campaign, account, format, brief, current caption and proposed time with the ChatGPT-bound WhatELZ connector. Library notes, media and signed links stay private. Content HQ reads `studio.list_briefs` and returns a caption using `studio.write_copy` with the matching ID and revision. This closes sharing. It cannot approve, schedule or publish. Keep @kingstonshuo’s original 金句 intact.
4. **Queue** — A first Singapore time plus spacing fills proposed slots in output order. No time means an unscheduled draft. Open a draft to review the actual media, edit copy or timing and select that revision for approval. Confirm the displayed batch and usage rights. A changed revision or a conflicting slot rejects the whole selection. Use **Reuse sources** for another account or treatment. Calendar exports the visible plan as an ICS snapshot, with tentative times for drafts. It does not write to a Google account or maintain a two-way sync.
5. **Delivery** — Use original audio for Studio Reels. The existing Reel Bank still chooses trending music for its own uploads. Studio uses the same follower-based Trial policy, one-hour Reel spacing and cancellation rules. Before connecting accounts, files and captions are downloadable for manual posting. Do not queue a copy already posted manually.

## Server setup

The Studio database stores only references and operational records. File bytes, previews, signed URLs and Google tokens do not belong in Studio tables. No Studio path writes to Supabase Storage. The historical path field remains an owner-scoped digest key. Reel jobs use the Studio post ID to locate approved Drive media.

For browser editing, enable the Drive API in the Google project used for Supabase sign-in. The owner's optional **Connect Google Drive** action requests [Drive read access and permission for app-created files](https://developers.google.com/workspace/drive/api/guides/api-specific-auth). Reconnect when the session expires. Direct uploads and browser renders use [resumable uploads](https://developers.google.com/workspace/drive/api/guides/manage-uploads) into the private **My Drive / Whatelzai Studio** folder. The 100 MiB browser upload limit does not apply to the inbox index. Studio streams private files on demand and checks the Drive file ID, digest, parent and size. A Drive connection is unnecessary for browsing the index or writing text-only posts.

For unattended Instagram delivery configure server-only `STUDIO_DRIVE_CLIENT_ID`, `STUDIO_DRIVE_CLIENT_SECRET`, `STUDIO_DRIVE_REFRESH_TOKEN` with read access from the same Google account and OAuth project, and an independent random `STUDIO_DRIVE_DELIVERY_SECRET` of at least 32 characters. Until configured, Instagram approval is blocked and manual posting remains available. The delivery route issues short-lived access only during preparation or processing of an approved post. It checks cancellation before serving media. It never stages a copy in Supabase Storage.

Only posts the owner approves for a specific account, format, copy, media and time can enter the publishing queue. The existing production `/api/cron/reels` job runs every minute. It dispatches the Reel queue and the other Studio formats independently. The production-only switch `REEL_PUBLISH_ENABLED=true` controls **both** queues. Turning it off pauses delivery. Cancel queued posts before enabling it again if they should never go out.

## Accounts

- Use the [Reel bank connection instructions](./reel-publishing.md) for each Instagram account. [Meta's Instagram API with Facebook Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login) restricts Stories to business accounts. A connected profile alone does not establish Story eligibility.
- For [Threads text posts](https://developers.facebook.com/documentation/threads/posts), configure a separate production server secret with `threads_basic` and `threads_content_publish` for each handle. Use `META_WHATELZ_AI_THREADS_TOKEN`, `META_KINGSTONSHUO_THREADS_TOKEN`, or `META_ELZ_MING_THREADS_TOKEN`. The legacy `WHATELZ_THREADS_PUBLISH_TOKEN` is a fallback for @elz.ming only. Rotate tokens before expiry.
- Approval and delivery both verify the live handle against the intended account. Instagram also checks the linked account ID and publishing quota. A provider may still reject media or permissions when preparing a post.

## What gets sent

| Output             | Payload                                                                           |
| ------------------ | --------------------------------------------------------------------------------- |
| Instagram photo    | One JPEG and its caption                                                          |
| Instagram carousel | 2–10 JPEGs in reviewed order, one caption on the parent                           |
| Instagram Story    | One JPEG or MP4, with any text already rendered on the media                      |
| Threads            | Text only, up to 500 characters                                                   |
| Instagram Reel     | The separately approved video goes through the [Reel queue](./reel-publishing.md) |

[Story stickers and links](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media) require manual posting. Keep these Stories as drafts to avoid scheduling a second copy.

## Delivery and recovery

Studio can prepare private, expiring media links for Meta up to two minutes before the scheduled time. A later tick checks the container and publishes only after the scheduled time and readiness. Allow a few minutes for processing. A missed window of more than ten minutes fails closed. Cancel before the publishing claim to prevent release. Cancellation during preparation can leave an unpublished container with Meta.

**Failed** means no confirmed release. Check the issue and prepare a new draft after verifying the account. **Review** means the publication result was ambiguous. Inspect the destination before taking any further action. The worker never replays a lost publication response. A confirmed success records the provider media ID and publication time.
