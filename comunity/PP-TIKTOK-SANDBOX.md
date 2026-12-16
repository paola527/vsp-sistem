# PP — TikTok Sandbox / Carátula 2
This checkpoint implements a gated API transport and the creator-info read route. It does NOT enable dispatch or represent an approved TikTok audit.
- Existing publication schedules remain blocked; no historical work is replayed.
- Existing OAuth profile scopes remain unchanged by default. A new authorization with video.publish is necessary; scope granted by TikTok, not requested scope, is authoritative.
- The stage gate additionally requires the exact Sandbox client ID to match the active TikTok client ID and the configured test creator. No new credential is installed by this change.
- The gallery currently stores data URLs; TikTok photos need a verified HTTPS media URL. Do not expose the gallery directly. A controlled ephemeral media-transfer endpoint and durable per-target send claim must be integrated before calling initialize.
- Status only becomes published on PUBLISH_COMPLETE. A timeout after initialization is ambiguous: never blindly retry an initialization.
- Production remains disabled, and neither scheduler nor UI publish button is enabled by this checkpoint.
## PP-06 recording script (not recorded)
1. Open Sandbox settings and show Login Kit, Content Posting API Direct Post and video.publish; mask credentials.
2. Open Carátula 2, sign in, connect the designated Sandbox creator without removing existing account history.
3. Choose a saved test image/video, show preview, caption and available privacy returned by creator_info. Select SELF_ONLY explicitly. Show interaction and commercial disclosure choices and consent.
4. Publish only the designated test asset; show actual returned publish_id, processing status, and PUBLISH_COMPLETE. Check TikTok profile in the authorized account.
5. Demonstrate scheduling, cancellation, duplicate suppression and expired/revoked permission behavior only after integrated tests pass. Show privacy policy and terms. Do not record this as a success until the real flow works.
Official references: https://developers.tiktok.com/docs/en/content-sharing-guidelines ; https://developers.tiktok.com/docs/en/content-posting-api-get-started ; https://developers.tiktok.com/docs/en/content-posting-api-reference-get-video-status .
