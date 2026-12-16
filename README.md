# Subtitle Loom

**[Try the editor](https://technology1521.github.io/subtitle-loom/?lang=en)** · [简体中文](README.zh-CN.md) · [Offline HTML](https://github.com/technology1521/subtitle-loom/releases/latest/download/subtitle-loom.html) · [Download ZIP](https://github.com/technology1521/subtitle-loom/archive/refs/heads/main.zip) · [MIT license](LICENSE)

**Turn two out-of-sync subtitle files into one bilingual SRT or WebVTT.** Match by time, fix drifting dialogue with two anchors, and realign scenes after a cut. Check the result against a local video. Open the editor offline in a browser. No account, upload, or build step.

![Subtitle Loom showing the two tracks, a local bilingual preview and grouped cues in The Last Ferry](docs/editor.png)

## Try the 30-second repair

1. Download this repository with **Code → Download ZIP**, extract it and double-click **`index.html`**. Keep the adjacent files together.
2. Open **Two-point sync** in the built-in short story *The Last Ferry*. The translation starts 372 ms late. By the last line, it is 1,332 ms late.
3. Choose **Apply timing**. The two preset anchor pairs bring **Unpaired** from **5 to 2**. Inspect **Grouped** to see one line split into two, and the reverse.
4. Select **Unpaired**. The horn and the laugh exist in only one language each. Click **+ Add text** to translate either one by hand, or keep the original sound cue.
5. Choose **Export** and check the preview. With both unpaired lines untouched, you get 15 cues if you keep them, or 13 if you exclude them.

[See the subtitle drift case study](https://technology1521.github.io/notes/subtitle-drift/) for the two-point repair.

[Seven pairs, one line 714 ms late](https://technology1521.github.io/notes/subtitle-gap/) Switch between gradual drift and an extra pause. Shorten line four to see how an apparently aligned pair splits into two rows.

[Report a sync problem](https://github.com/technology1521/subtitle-loom/issues/new) with **The Last Ferry**. Include the cue number, timing adjustment and expected and actual start times. Keep private subtitles and videos local.

## Repair a shorter edit

The fictional station scene has six seconds of dialogue removed in A and a four-second pause added later. Import [the shorter English SRT](examples/platform-short.en.srt) on A and [the longer Chinese VTT](examples/platform-long.zh.vtt) on B. Open **Scene cuts**.

| Shared line | B · Resume at | A · Match to | B · Omit from |
| --- | --- | --- | --- |
| Then I heard the whistle. | `00:13.000` | `00:07.000` | `00:07.000` |
| A light came on upstairs. | `00:19.000` | `00:17.000` | Leave blank |

1. Use **Choose by dialogue** or type the first row. The first cut excludes two B cues, starting at 7 and 10 seconds.
2. Choose **Add cut** and enter the second row. This shifts the remaining dialogue for the longer pause. Every B timestamp refers to the original file.
3. Choose **Preview matches**. Expect **6 rows, 0 unpaired, 2 B cues omitted**. Choose **Apply timing** and check the gold markers on the timeline.

Each cut sets a new B start time while retaining the global playback rate. The B offset applies after each match. Omissions depend on the original cue start and stop just before the resume point. A cue starting before an omission keeps its full duration, so inspect overlaps at the boundary. Even with **Include unpaired lines** enabled, omitted cues stay out of both exports. Remove a cut and apply again to bring those lines back.

## Use your own subtitles

| What you see | What to do |
| --- | --- |
| Two files with different line counts | Select the file names on A and B or drop files on them. A sets the timing. The first import clears both sample tracks. |
| You loaded B first | Set the B offset now or after adding A. Adding A for the first time keeps that offset. Replacing an existing track resets timing. |
| Every B line appears half a second late | Set **B offset** to `-500` ms. The ± buttons adjust by 100 ms. |
| The beginning matches but the end drifts | Open **Two-point sync** and use **Choose by dialogue** to search each original file. Pick the same spoken line in both tracks near the beginning, then another near the end. You can also type the start times. |
| Timing jumps after an edit | Choose **Scene cuts**. For each change, match the first line shared by both versions. Mark extra B dialogue only if you want to omit it. |
| You want to check a scene | Select **Open video**, choose a local file that your browser can play, then click a timecode. Drag the playhead to scrub. |
| A translation is missing or awkward | Finish timing first. Filter by **Unpaired** or **Grouped**, then use the pencil to edit the output text. Timing changes and file replacements rebuild the sheet. |
| You need the other language on top | Change the line order in **Export**. Swapping the input tracks instead changes the timing reference and resets sync. |

Press **Space** to play or pause when focus is on the page. Use **← / →** for adjacent cues, or to move one second when the timeline has focus. **Esc** closes an expanded preview or dialog.

## Save a project and resume later

Choose **Save project** to download a `.loom.json` file. It keeps the original subtitle text and file names, both sync anchors, scene cuts, the B offset, individual edits, the playhead and your export settings. You can reopen it without the subtitle files.

Choose **Open project**, select that file, then confirm replacement if you have work open. A malformed file or unsupported version leaves the current project intact. Reopen your local video separately. You can use **Export** at any time to make a playable SRT or VTT.

The current editor opens version 1 and 2 projects. It writes version 2 when you use scene cuts. Projects without cuts keep the original version 1 format.

**Check before sharing.** The project contains both original subtitle texts and your edits in plain text, including lines excluded from your export. It contains no video. Changes stay in this tab until you explicitly save a fresh copy. The editor does not autosave.

## How matching works

A is the timing reference. Applying two-point sync calculates a linear map from the two original B starts to the corresponding A starts. This replaces the previous offset. You can then add a small offset in milliseconds.

```text
rate = (a2 - a1) / (b2 - b1)
corrected B time = round(a1 + (B time - b1) × rate + offset)
```

The engine sweeps the two timelines and considers intervals that overlap by at least half of the shorter cue. It chooses a sequence of matches in chronological order, favoring stronger overlaps. A single cue may span several consecutive cues in the other track when each of those overlaps by at least 60% of its own duration. Grouped output runs from the earliest matched A start to the latest matched A end. Unpaired B cues retain their corrected times.

## Files, privacy and limits

- The editor runs from local files. It uses no remote fonts, trackers or external services. Local video is used only for preview. It is never encoded into the download.
- **Save project before closing or refreshing** if you want to continue editing. The project file limit is 128 MiB. Search and filters affect the view. Export uses the whole sheet and the selected unpaired-line option.
- Input accepts ordinary SRT and WebVTT in UTF-8 or BOM-marked UTF-16. Output is UTF-8 plain text. Formatting, speaker tags, cue identifiers, styling and positioning are discarded. Use a recent desktop browser for local files.
- Numbers like `<3>` stay in the text. Inline timestamps like `<00:01.200>` are removed. SRT writes literal text, so a line showing how to type `<i>` or `&amp;` can change when reopened. If **Export** flags affected cues, select **Switch to WebVTT** to preserve those characters. You can still download the SRT.
- Matching uses timestamps only. Check ambiguous overlaps and edits between different cuts. The tool neither transcribes nor translates. During overlaps the later cue takes preview priority. The export reports overlaps, trims negative starts to zero, and skips cues ending at or before zero.
- Each input is limited to 16 MiB and 50,000 cues. Highly overlapping tracks stop after 300,000 intersecting pairs. Split unusually dense inputs into shorter sections.

## Development

All runtime files are static. Serve the project directory as-is or open `index.html` directly. The sample dialogue and ferry illustration are original and included under the project license.

Run engine tests with Node.js 20 or newer.

```sh
node --test tests/loom.test.cjs
```

For the optional offline browser check, make Playwright and Chromium available to Node, then run `node tests/browser.cjs`. Set `LOOM_BROWSER=chrome` to use an installed Chrome. Pass a standalone HTML path as an argument to test a packed copy. The test imports both example files, checks scene cuts and project restoration, verifies that invalid files leave edits intact and compares SRT and VTT downloads before and after restoring.
