# Product vision

NEO Codex is a standalone story bible. Each Codex holds the people, places, objects and history of an independent story, world or book series. Authors can start before they have a manuscript and optionally connect an existing NEO Library.

## Core workflows

- **Open a Codex.** Choose a story bible from the NEO Codex Library. Browse Characters, Locations, Objects, Events, Timeline and Books.
- **Record story details.** Create entities with names, aliases, free-form descriptions, optional object categories and relationships within the open Codex. Each relationship can have an independent description from either endpoint. Authors may associate a record with several books and continue editing the same record.
- **Connect manuscripts.** Associate zero or more NEO books with each Codex. Use one optional active NEO Library across the app. Preserve NEO covers and shelf presentation in Books. Each book can be an active member of only one Codex. A Codex provides the grouping for a story or book series.
- **Find manuscript mentions.** Match names and explicit aliases automatically, including the first word of character names and supported possessive forms. Show the book, chapter, scene when available and a short contextual excerpt. Open the supporting read-only manuscript reader for additional context. [Matching rules](architecture.md#phase-2-book-workspace)
- **Track story time.** Record events independently of the manuscript and link them to the chapters and scenes where they appear, are remembered or are discussed. Assign dates in the manuscript structure and let scenes inherit the chapter date until they need an override.
- **Check continuity across books.** Browse dated chapters, scenes and events in story order, with undated entries available separately. Filter by book, character, location, object or entry type. Calculate ages at relevant dated entries from character birth dates. Explicit event relationships and textual mentions tell the author how each match was found.

## Product boundaries

NEO Codex is an opinionated story bible shaped by the owner's actual writing workflow. That workflow defines the scope of the open-source project and guides which worldbuilding features belong in it.

The NEO Library is strictly read-only. A separate NEO Codex Library holds portable authored data and library metadata. Authors can inspect and version their records with ordinary tools. Machine-specific preferences and runtime data live in the OS per-user application data directory. Codex runs offline on Linux, macOS and Windows and offers Swedish and English from the beginning.

Reuse selected NEO styling and interactions within Codex's own identity and navigation. Keep creation flows short and let a description carry detail before adding structured fields. Dashboards, mandatory templates, writing tools, accounts, cloud services, subscriptions and AI are outside the product.

The owner formally accepted Phase 2 after the redesigned workspace passed hands-on evaluation and the final corrections passed independent targeted re-review. For Phase 3, the owner approved the standalone Codex architecture, visual design and functional direction. The Phase 3 corrections await targeted independent re-review and final owner approval. [Phase 2 acceptance](phase-2-review.md#targeted-re-review-and-owner-acceptance) · [Phase 3 review](phase-3-review.md)
