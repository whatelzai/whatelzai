# Local Reel renderer

Run in this folder with Node 22+ and npm. The locked dependencies include canvas and FFmpeg. Set FFMPEG to an absolute binary path to override. Keep original files in a private directory. No network is required after installation.

    npm ci
    node render.mjs ../copy.json clips exports layout
    node render.mjs ../copy.json clips exports 001
    node render.mjs ../copy.json clips exports writing
    node render.mjs ../copy.json clips exports all

Use one portrait or landscape .mp4, .webm or .mov per name in clips/ (leg-press, writing, typing, reading, juice, pushups, walking). The fourth argument selects a zero-padded ID, one clip, all entries or a layout-only dry run without any footage. Missing or ambiguous sources stop the batch. Each MP4 is a silent 1080×1920 H.264 full frame with dark padding, capped at the first 20 seconds at 30 fps, with a JPG for quick review. Mute is intentional to avoid picking up conversations. Add music separately if needed. No publishing occurs. Existing MP4s are skipped, so use a new output folder for each revision or week.

Use npm test to validate the sample layout.

## Owner handoff

After deployment, Personal → Reel bank accepts the seven private source clips for the selected Monday in Singapore. New takes retain previous versions. Load copy.json locally to review overlays. The preview is approximate. Review the exported JPG before publication.

Use the owner-approved reels:read grant for reels.list_clips with a Monday week (YYYY-MM-DD). Pipe that JSON result via stdin into node fetch.mjs with NEXT_PUBLIC_SUPABASE_URL set to your project origin. This saves the latest sources under a fresh directory and prints its path. Substitute that path for clips in the render commands. Links expire after ten minutes. Keep manifests out of version control and logs.

Use docs/reel-publishing.md for the separate optional publishing queue. A real upload and a configured Meta account are required for live verification.
