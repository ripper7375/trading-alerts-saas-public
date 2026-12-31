# AI search and crawler discovery (davintrade.app)

**Goal:** a new visitor who asks an AI assistant about davintrade.app gets an accurate answer: what
it is, who it suits, its main features, why use it and how to start.

## Parts

| Part                                                         | Address               | Source                                         |
| ------------------------------------------------------------ | --------------------- | ---------------------------------------------- |
| Crawl rules                                                  | `/robots.txt`         | `app/robots.ts`                                |
| Page list                                                    | `/sitemap.xml`        | `app/sitemap.ts`, `lib/seo/site.ts`            |
| Reading guide for AI agents (English)                        | `/llms.txt`           | `app/llms.txt/route.ts`, `lib/seo/llms-txt.ts` |
| Questions and answers (20 locales)                           | `/what-is-davintrade` | `lib/seo/guide-content.ts`                     |
| Structured data (Organization, SoftwareApplication, FAQPage) | in the guide page     | `lib/seo/structured-data.ts`                   |

## Decisions

- **The HTML page carries the message; `llms.txt` is a supplement.** Search engines and AI search
  read ordinary pages; support for `llms.txt` is limited and not promised by the large providers.
- **One source for the answers.** The page, its structured data and `llms.txt` all come from
  `buildGuide()`.
- **No figure is written in code.** Prices, the alert limit and the trial length come from
  SystemConfig; a figure that cannot be read is left out.
- **The AI analyst is stated as not available** until `replyAvailability()` answers `live`. The
  landing hero names conversational AI ahead of launch, so this stops an assistant from reporting it
  as usable.
- **All crawlers are treated alike**, AI search and AI training included (the same as with no
  robots.txt). To refuse training crawlers only, add rules for `GPTBot`, `Google-Extended`,
  `CCBot` in `app/robots.ts`; leave the search agents allowed.
- **Left out of the sitemap:** `/blog`, `/academy`, `/careers` (nothing published), `/affiliate`
  (Phase 1), `/xaux-vs-usdx` while the currency index entrances are closed, and `noindex` pages.

## Keeping it true

- A new feature, plan or public page: update `guide-content.ts` or `publicPages()`.
- A new `guide.*` key needs all 20 dictionaries (`.claude/rules/i18n-compliance.md`).

## After deploy (owner)

1. Check that `/robots.txt`, `/sitemap.xml`, `/llms.txt` and `/what-is-davintrade` answer 200.
2. Google Search Console: add the domain property and submit `sitemap.xml`.
3. Bing Webmaster Tools: the same (several AI assistants search through Bing).
4. A few weeks later, ask ChatGPT, Perplexity, Gemini and Claude "What is davintrade.app?" and
   compare the answers with the guide page.
