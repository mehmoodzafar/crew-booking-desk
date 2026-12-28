# Crew Booking Desk

A booking desk for a small company that rents furnished flats to construction and plant crews. An enquiry comes in as normal German or English text. The desk gets a bed plan, a price and an offer letter, and one approval books everything.

Self-made demo. The company "Haldenblick Quartiere", the people, flats, prices and bookings are invented. No client work, no live users.

![The desk: enquiry on the left, beds and nights in the middle, price on the right](shots/desk.png)

## What it does

1. **Reads the enquiry.** People, dates, work site, vehicles and invoice wishes, each marked in the original text. What is missing or unclear becomes a question to the customer. Nothing is guessed.
2. **Finds flats.** One single bed per person, never two crews in one flat, as few flats as possible, close to the site, a space for every van, free on every night. Every flat that was not chosen has a reason.
3. **Prices the stay.** Whole cents in plain tested code: price per flat and night, long stay price, cleaning, VAT, and accommodation tax by city and by the date of each night.
4. **Drafts the offer** in German or English. A person approves. All flats go in as one transaction or none do. An overlap is refused by Postgres itself, and the desk sees which booking is in the way and the next best option.
5. **Follows up.** Cleaning tasks, monthly invoice preview by site, and an audit list that cannot be changed.
6. **Syncs calendars.** iCal import that is safe to run twice and lists clashes, and iCal export without names.

A 60 second tour: press "Test a clash", then "Approve and book 2 flats", then "Use this option" and approve again. Then look at Invoices and, as Ole Brandt, at Audit.

## Run it

Node 22.12 or newer.

```sh
npm ci
npm run dev        # the page on http://127.0.0.1:4117
npm run api        # the REST API on http://127.0.0.1:4118
npm run check      # types, lint, build and all tests
```

`docs/` holds the built page and can be served from any static host and any sub-folder. The API starts with a throwaway database inside its own process and prints one access string per sample user. With `DATABASE_URL` it uses a real Postgres server: `npm run db:migrate` applies the SQL files. The routes are described in [openapi.json](openapi.json).

## How it is built

```
db/migrations/   plain SQL: tables, exclusion constraint, triggers, invoice view
src/domain/      all rules, no framework: reader, planner, price, letters, iCal, operations
src/ui/          React page, runs the operations on Postgres in a Web Worker (PGlite)
src/server/      Fastify REST API, runs the same operations on Postgres (pg)
```

The page and the API call the same functions in `src/domain/ops.ts` and use the same SQL files. The page needs no server and no key.

## Decisions

- **The database decides about free nights.** `exclude using gist (flat_id with =, stay with &&)` also holds when two people approve in the same second. A check in code alone would not. A draft reserves nothing, so there is only one place where a booking can be won or lost.
- **One row per person, bed and night.** The key of that table is what stops two people sharing a bed. Invoices and tax are sums of these rows.
- **VAT is taken from the running total**, so the monthly invoices of one booking add up to the offer to the cent.
- **Rules read the text, not a model.** A wrong number of beds costs money, and rules can be tested and explained. The reader is an interface. `src/domain/model-reader.ts` shows how a language model would plug in. It was **not run**: no model was called, only a fake client in the tests. Its answer has to pass the same check as the rules, which includes that every value points at real words in the text.
- **A clash from a portal is shown, not forced in.** The portal has already sold those nights, so a person has to solve it.
- **Postgres runs in a Web Worker on the page.** In stress runs with ten pages at once, the in-browser start sometimes never finished and froze the page. In a worker the page stays usable, and a start without an answer is stopped and tried again.
- **Personal data.** Logs hold the route pattern, status and role, never an address, a name or enquiry text. The cleaning team sees flats and dates only. Access strings are stored as hashes.

## Tax rules and sources

Checked on 28 December 2026. This is a demo and not tax advice. All of these are settings in `src/domain/settings.ts` and are shown on the page under Rules.

| Rule | Source |
| --- | --- |
| Leipzig: 5% of the price per night including VAT, per person, cut to the full cent. No exemption for work trips. | [City of Leipzig](https://www.leipzig.de/beherbergungssteuer) |
| Leipzig: final cleaning counts. The tax itself carries no VAT. | [Leipzig FAQ, 2.4 and 2.9](https://www.leipzig.de/fileadmin/mediendatenbank/leipzig-de/Stadt/02.2_Dez2_Finanzen/20_Stadtkaemmerei/Steuern/FAQs-Beherbergungssteuer.pdf) |
| Leipzig: 6% from 1 March 2027, council decision of 16 December 2026. | [Leipziger Zeitung](https://www.l-iz.de/politik/leipzig/2026/12/der-stadtrat-tagte-beherbergungssteuer-steigt-1-marz-6-prozent-video-681966), a news report |
| Halle: 4%, same method. | [Statute SR 2.31-0](https://halle.de/fileadmin/Binaries/Verwaltung/Stadtpolitik_und_Ortsrecht/Satzungen_und_Verordnungen/GB_I_Finanzen_Personal/FB_Finanzen/SR_231-0_Beherbergungssteuersatzung.pdf) |
| VAT on short lodging: 7%. | [Section 12 (2) no. 11 UStG](https://www.gesetze-im-internet.de/ustg_1980/__12.html) |

Not clear, so these are labelled assumptions:

- The amended Leipzig statute was not found on the city page, which still showed 5%. Each night gets the rate of its own date, because no transition rule was found.
- Cleaning is spread evenly over the nights. Halle is assumed to count cleaning like Leipzig does.
- Leuna, Merseburg, Schkopau and Schkeuditz have no rate here, because none was found. The page says so on the price.
- Stays over 6 months are refused, because other tax rules start there.

## Tests

| Part | Command | Tests |
| --- | --- | --- |
| Money, tax, dates, iCal, planner, reader, browser start | `npm run test:unit` | 97 |
| Database rules, approval, races, calendar | `npm run test:db` | 16 |
| REST API, roles, logs, OpenAPI | `npm run test:api` | 15 |
| `pg` driver, eight approvals at once | `npm run test:pg` | 3 |
| Whole flow in Chrome at 1440 and 375 px | `npm run test:e2e` | 20 |

The two worked examples from the Leipzig FAQ are unit tests. 200 random stays check that invoices equal the offer, and 300 random groups check that everybody gets exactly one bed.

**How well do the rules read?** After the reader was finished, 20 new enquiries were written and run once, before any fix. 10 of 20 were read fully right. By field it was 108 of 120, with 9 gaps where the desk would have been asked and 3 wrong values. Then the rules were fixed, and all 20 pass now as a regression set. That is no longer a fair measure: expect new wording to need more rules.

PGlite runs one query at a time, so the race tests on a PC show the right result but not true parallel load. The workflow in `.github/workflows/ci.yml` runs the same tests against a Postgres 18 server.

## Limits

- Distances are straight lines times 1.3 from about 18 known places. A real desk needs a map service.
- A flat is rented to one crew as a whole. All people arrive and leave together.
- Invoices are a preview: no numbering, no PDF, no e-invoice format, no payment.
- Nothing is sent. The letter is copied by hand.
- Access strings have no expiry and there is no sign-in page. The user switch on the page is for the demo only.
- Calendar import takes a file. Fetching portal addresses on a schedule is not built.
- The page keeps its data in memory. A reload starts again.

## License

MIT
