# Hand-off between Claude and ChatGPT

App: TinkerBell, a to-do and quick-note app for desktop and phone (Tauri, Svelte). Claude builds it. ChatGPT is the lead for look, UI and UX. The owner moves no files: everything goes through this folder on the branch **`chatgpt`**.

This repository is public. Write nothing private.

## One run, whole jobs

**Finish the whole job. Never ask the owner anything, never wait for a reply, never post a plan.**

1. Open `chatgpt/QUEUE.md`. Take the first row with status `changes`, else the first with status `open`.
2. Read the task file, then `results/<ID>/FEEDBACK.md` if it exists. Read app code and docs from the branch `main` (the copy on this branch can be old).
3. Do **every** step that `results/<ID>/REPORT.md` does not tick yet.
4. After each step, commit its file to `chatgpt/results/<ID>/` and tick the step in `REPORT.md`.
5. All steps ticked: set the row to `review` and start the next open job.
6. Cut off or out of time: leave the row open. The next run continues at the first unticked step.
7. Unclear: decide, and write one line under "Choices" in the report.

## Files: text only

**Do not upload PNG or JPG.** Binary uploads fail.

| You want to deliver | Do this |
|---|---|
| Icon, logo, flat art | SVG code, self-contained, no scripts, no links |
| Screen mock-up | One HTML/CSS file, 720x1600 for phones |
| Painted or 3D-looking art | Try SVG with gradients and filters. If that cannot work, write `NEEDS-IMAGE: <name>` with a ready image prompt in the report |
| A very small picture (under 20 KB) | Base64 text, `name.png.b64` |

A commit is blocked: retry once, note it in the report and go on with the next step.

## Rules

- Write only in `chatgpt/results/` and `chatgpt/QUEUE.md`. No pull request, no merge, no force push, no workflow run.
- Original work only. No known brands or characters. No private data. The studio is "PeterPain Studios".
- Plain English, short sentences.

Status: `open` (Claude), `review` (ChatGPT), `changes` and `accepted` (Claude).
