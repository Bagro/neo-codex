# Product vision

NEO Codex helps an author record a detail, find it again, and see where it matters in the manuscript. A writer should be able to open a book from its cover, search for a name, and reach a useful passage or relationship without interrupting the writing session.

## Core workflows

- **Open a book.** Discover books in the author's existing NEO Library and show their current titles and covers. The cover opens the book's Codex workspace with Characters, Locations and Objects as the primary views.
- **Record people, places and other story details.** Give all three entity types names, aliases, free-form descriptions and relationships. Locations can represent cities, countries, geographical areas, buildings, rooms and fictional places. Objects can represent anything outside Characters and Locations, such as organizations, AI systems, vehicles, technology, religions, political groups or historical documents. Authors can define optional object categories and use them to filter the list. All objects share one record format. Locations use the common fields for all entities. Creating a record from a book links it to that book. Authors can link the same record to additional books, and any two entities can be related.
- **Find manuscript mentions.** Match names and explicit aliases automatically, including the first word of character names and supported possessive forms. Show the book, chapter, scene when available and a short contextual excerpt. Open the supporting read-only manuscript reader for additional context. [Matching rules](architecture.md#phase-2-book-workspace)
- **Track story time (Phase 3).** Record events with dates, optional times and relationships. Show dated events and scenes together in chronological order. Events can exist independently of any scene, and authors can leave a scene undated until its timing is known.

## Product boundaries

The NEO Library is strictly read-only. A separate NEO Codex Library holds portable authored data and library metadata. Authors can inspect and version their records with ordinary tools. Machine-specific preferences and runtime data live in the OS per-user application data directory. Codex runs offline on Linux, macOS and Windows and offers Swedish and English from the beginning.

Reuse selected NEO styling and interactions within Codex's own identity and navigation. Keep creation flows short and let a description carry detail before adding structured fields. Dashboards, mandatory templates, writing tools, accounts, cloud services, subscriptions and AI are outside the product.

The owner formally accepted Phase 2 after the redesigned workspace passed hands-on evaluation and the final corrections passed independent targeted re-review. Product requirements for Phase 3 events and the timeline will be discussed separately before implementation. [Phase 2 acceptance](phase-2-review.md#targeted-re-review-and-owner-acceptance)
