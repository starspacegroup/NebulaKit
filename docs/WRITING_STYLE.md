# Writing style

This project uses [ASD-STE100](https://asd-ste100.org) (Simplified Technical English) at set levels.
It does not use it everywhere. The rules help most where a reader cannot ask a follow-up question.

- A model that reads a tool description cannot ask what a parameter means.
- A person who reads an error message at 04:00 cannot ask either.

Prose that has a voice keeps its voice.

## Two groups of rules

**Structural rules** remove ambiguity and cost nothing. They are always on at levels 1 to 3:

- Keep a sentence to 25 words or fewer. Keep an instruction to 20 words or fewer.
- Write one instruction in each sentence.
- Use the active voice.
- Put the condition before the command: "If the build fails, run `bun run check`."
- Use a verb, not a noun made from a verb: "configure", not "perform configuration".

**Lexical rules** flatten the writing, because a range of words is part of a voice. They apply at
levels 2 and 3 only:

- Use one term for one concept in a document. Do not change the word to avoid repeating it.
- At level 3, use the approved STE dictionary, and write a ruling for each project term that is not in it.

## Level map

| Level | Applies to                                                                                                                                                                     | What is applied                           |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| 0     | `README.md` opening pitch, `tagline` and `description` in `src/lib/site.config.ts`, CMS and blog content, commit messages, pull request descriptions, `CONTRIBUTING.md` voice  | Nothing                                   |
| 1     | `docs/*.md`, `FEATURES.md`, `SETUP.md`, `CUSTOMIZE.md`, `QUICK_REFERENCE.md`                                                                                                   | Structural rules. Vocabulary is free      |
| 2     | Error messages, setup failure text, the procedures in `docs/LOCAL_SETUP.md` and `docs/CLOUDFLARE_SETUP.md`                                                                     | Structural rules and one term per concept |
| 3     | `AGENTS.md`, `CLAUDE.md`, the tool and parameter descriptions in `src/lib/webmcp.ts`, `src/routes/auth.md/+server.ts`, `src/lib/agent-discovery.ts`, `docs/AGENT_READINESS.md` | Structural and lexical rules              |

The `tagline` and `description` strings are marketing text. They are level 0 although they live in a
`.ts` file.

## Why level 3 matters most

`src/lib/webmcp.ts` ships tool definitions that a model reads directly. `auth.md` is written for
agents. A guessed meaning in these files becomes a wrong call, and nobody sees it happen.

## How to apply the levels

- Apply a level when you edit a file. Do not sweep the whole repository in one change.
- Do the level 3 files first. They are the smallest surface and have the most value.
- If a file is not in the map, use level 1 for documentation and level 0 for anything with a voice.
- Out of scope: marketing copy, the README pitch, blog and CMS content, commit messages, pull request descriptions.

## Known gaps

This file states the standard. These files are not yet rewritten to it:

- The six level 3 files.
- Error messages and the two level 2 procedures.
- `docs/*.md` at level 1. Fold this into edits that touch each file.

Tracked in [issue #10](https://github.com/starspacegroup/NebulaKit/issues/10).
