
# codeswipe

Code review as a deck of cards. A coding agent turns a diff into a `*.codeswipe.json` file; a human drops it into this app and swipes through it.

Use it here - https://rlqd.github.io/codeswipe/

![Codeswipe](codeswipe.webp)

In the **Diff** tab, choose **Combined** for a unified diff or **Split** for old and new code side by side. Click an agent comment to adopt or dismiss it. Click a filename in the sidebar to jump to its changes. Uncheck files or folders to hide them. Click a line number to add a review comment or click an existing comment to edit it. Checking **Viewed** collapses the file and completes every card that includes it. Unchecking it keeps separate card approvals, comments and credit from other viewed files.

## Run it locally / development

```
npm run dev      # start the app
npm run build    # type-check and build
npm run lint
```

## How it fits together

- `skill/codeswipe-review/` is the agent skill that produces the review file. `SKILL.md` explains how to split, order and annotate a diff; `scripts/codeswipe.mjs` numbers the diff lines, assembles the file and validates it. The app serves both from its start screen.
- `src/lib/` holds everything that is not UI: the diff parser, deck building (including splitting long cards), review state, file load/save, Markdown export and the diagram layout.
- `src/components/` holds the screens: `Home`, and `Review` with its three views, `Deck`, `Diagram` and `FilesChanged`.
- `src/sample/sample.codeswipe.json` is the built-in sample, generated with the skill script.

## The review file

```jsonc
{
  "format": "codeswipe",
  "version": 1,
  "title": "Rate limit login attempts",
  "diff": "diff --git a/...",            // the original unified diff
  "cards": [                             // in the order they are shown
    {
      "id": "limiter-check",
      "title": "RateLimiter.check()",
      "summary": "optional one-liner",
      "lines": [137, 170],               // 1-based, inclusive line numbers in "diff"
      "attention": 8,                    // 0 to 10, drives the orange glow
      "provisionalComment": { "severity": "comment", "text": "..." }
    }
  ],
  "relations": [{ "from": "login-handler", "to": "limiter-check", "kind": "calls" }],
  "review": {                            // written by the app, absent in a fresh file
    "cards": { "limiter-check": { "accepted": true, "provisional": "dismissed" } },
    "comments": [{ "id": "...", "card": "login-handler#2", "severity": "reject", "text": "...", "lines": [66, 69] }],
    "hiddenFiles": ["test/login.test.ts"]  // unchecked in the file filter
  }
}
```

A card longer than 26 diff lines (`MAX_ROWS` in `src/lib/deck.ts`) is split into parts with ids `id`, `id#2`, `id#3`. Changed lines that no card claims are appended as "unassigned" cards, so nothing in the diff can be skipped. A plain `.diff` file can be dropped too and becomes a deck of unassigned cards.

The diff parser exists twice, in `src/lib/diff.ts` and in the skill script. Cards address the diff by line number, so the two must agree on which lines are hunk body lines.
