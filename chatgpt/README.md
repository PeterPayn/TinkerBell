# Hand-off between Claude and ChatGPT

App: TinkerBell, a to-do and quick-note app for desktop and phone (Tauri, Svelte). Claude builds it. ChatGPT is the lead for look, UI and UX. The owner moves no files: everything goes through this folder on the branch **`chatgpt`**.

This repository is public. Write nothing private.

## One run, one step

1. Open `chatgpt/QUEUE.md`. Take the first row with status `changes`, else the first with status `open`.
2. Read the task file, then `results/<ID>/FEEDBACK.md` if it exists. Read app code and docs from the branch `main` (the copy on this branch can be old).
3. Do the first step that `results/<ID>/REPORT.md` does not tick yet. One step only.
4. Commit the file to `chatgpt/results/<ID>/` and tick the step in `REPORT.md`.
5. All steps ticked: set the row to `review`.
6. No plan, no questions. Unclear: decide, and write one line under "Choices" in the report.

## Files: text only

**Do not upload PNG or JPG.** Binary uploads fail.

| You want to deliver | Do this |
|---|---|
| Icon, logo, flat art | SVG code, self-contained, no scripts, no links |
| Screen mock-up | One HTML/CSS file, 720x1600 for phones |
| Painted or 3D-looking art | Try SVG with gradients and filters. If that cannot work, write `NEEDS-IMAGE: <name>` with a ready image prompt in the report |
| A very small picture (under 20 KB) | Base64 text, `name.png.b64` |

A commit is blocked (this happens in scheduled runs): post the whole file in the chat and stop. When the owner answers "commit", commit it.

## Rules

- Write only in `chatgpt/results/` and `chatgpt/QUEUE.md`. No pull request, no merge, no force push, no workflow run.
- Original work only. No known brands or characters. No private data. The studio is "PeterPain Studios".
- Plain English, short sentences.

Status: `open` (Claude), `review` (ChatGPT), `changes` and `accepted` (Claude).
