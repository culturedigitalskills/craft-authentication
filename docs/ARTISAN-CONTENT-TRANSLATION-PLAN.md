# Artisan content translation plan

The interface is translated into 11 languages (see `LANGUAGE-AND-SEO-PLAN.md`), which deferred what artisans write and say. Artisans come from many countries (India, Turkey, Greece and elsewhere) and mostly speak one language, so this work makes their words readable to every visitor without asking anything of them.

## Goals

- **Frictionless for artisans.** They write and record in their own language. Nothing to configure, no translations to write, no per-item buttons.
- **Frictionless for visitors.** Every visitor, including other artisans, reads artisan content in their site language by default.
- **The original stays the record.** Translations are labelled machine aids, kept next to the original, never overwrite it, and are never signed into content credentials.
- **Private by default.** Only published content is sent for translation, never drafts. Providers run with zero data retention. Artisans can switch it off.

## Behaviour

- Each translatable field is translated into all 11 site languages in the background when it is published or edited, and backfilled the first time a page is viewed. Pages never wait for a translation.
- The page shows the translation for the visitor's language, marked "Machine-translated from {language} · Show original". The original is in the same page, so the toggle is instant and the original words stay on the page for readers and search engines.
- Text that is already in the visitor's language is shown as-is, unlabelled.
- Names, places and craft terms are kept untranslated.
- Translations are cached per field and target language, keyed by a hash of the source text. Editing the text invalidates them and queues a re-translation.
- Search: artisan, craft and community pages keep their single unprefixed canonical (unchanged), so translated renderings are not indexed as separate pages.

### What gets translated

| Phase | Content |
|---|---|
| 1 | Artisan bio and "learned from"; handcrafted product title, description, materials, technique, inspiration and care; published story summary and written answers |
| 2 | Spoken story answers and films: captions in the speaker's language, translated into every site language |
| 3 | Community names and descriptions, product cards in listings, search |

## Consent and privacy

- On by default for published content, disclosed in the privacy policy, with an opt-out under account settings ("Translate what I publish automatically"). Opting out stops sending text and deletes the stored translations.
- Captions (Phase 2) move from a per-recording button to the same account-level setting, on by default. The privacy text is updated in all languages before release.
- Account erasure deletes all translations of the artisan's content. Hiding a profile hides its translations with it.

## Providers

- Behind a small provider interface (`translate`, later `transcribe`), selected by configuration, so a better provider can replace the default without touching pages.
- Default: Groq, already used for captions and summaries and already in the privacy policy. Model via `GROQ_TRANSLATE_MODEL`.
- A `pseudo` provider exists for local development and tests only. It is refused in production.
- Before release: compare Groq against OpenAI and Google on consented sample recordings and texts in our 11 languages plus at least one Indian regional language and one mixed-language clip, with native-speaker scoring.

### Account owner actions (not code)

1. Move the Groq account to the project organisation, with a named owner, a backup admin and a spending cap.
2. Switch on Zero Data Retention in Groq's Data Controls.
3. Use separate keys for development, staging and production. The production key lives only on the server.
4. Check and keep Groq's data processing terms on record (international transfer, retention, no training).

## Phase 2: keep the original spoken words (captions)

Status: built. Captions are now made automatically when a story is published or its film featured, under the account-level setting (on by default); the per-recording request remains for checking captions before publishing.

The caption job currently calls Groq's `audio/translations` endpoint, which returns English only and discards the artisan's own words. It will:

1. Call `audio/transcriptions` (same model and price) with a language hint from the artisan's country or site language, and store the original-language segments and the detected language.
2. Translate the segment text line by line, keeping timings, into each site language.
3. Serve one caption track per language. The player defaults to the visitor's language and offers the original.
4. Make "Edit captions" edit the original words, and refresh the translations after edits.
5. Keep existing English-only transcripts as the English track until they are re-run.

## Phase 1 build order

1. `ContentTranslation` table (polymorphic: entity type, entity id, field, target language, source hash, detected source language, text, provider, model) and an `Artisan.autoTranslate` setting.
2. Provider interface, Groq provider (JSON output, glossary rules), pseudo provider for development.
3. Translation service: a background queue with one job at a time per server, a stale check by source hash, and triggers on save and publish plus lazy backfill on view.
4. `TranslatedText` component with label and "Show original", rendering both versions with correct `lang` and `dir`.
5. Wire it into the artisan page, the product page and the published story.
6. Account opt-out, erasure cleanup, privacy text in 11 languages.
7. Tests: unit (hashing, staleness, same-language skip, opt-out, provider parsing), e2e with the pseudo provider, and a production rehearsal.

## Open questions

- Is machine translation quality acceptable for the lowest-resource languages we see? Decided by the provider comparison.
- Should artisans be able to correct a translation of their own text later (Phase 3+)? Not required for launch.
