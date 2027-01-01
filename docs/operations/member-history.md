# Fill in a member's history from old documents

How to let an AI assistant read old protocols and members' own accounts, and add what it finds to their
history. The assistant never gets access to Hub: it writes a plan, and an Admin approves it.

To add or correct a few records, use **Edit history** on the member's page instead. How history works is
in [organisation](../domain/organisation.md#correcting-history).

## Before you start

- The member needs an active account in Hub, since the plan is added on their history page.
- Every member can read each other's history, so ask for nothing in it that shouldn't be seen.
- This repository is public. Never put protocols, requests or finished plans in it, or in an issue.

## Do one person

1. Give the assistant the [instructions](#instructions-for-the-assistant) and the documents. It can read the
   documents once and then do many people, one at a time.
2. Ask for one person's plan, and answer its questions.
3. In Hub, open the member's page, then **View history**, **Edit history** and **Add from plan**. Paste the
   plan and choose **Check plan**.
4. Compare each entry with its source and untick what you doubt. **Approve** adds the rest, all of it or
   nothing.

What Hub says about each entry:

| Under | Means |
| --- | --- |
| New | Approving adds it |
| Already in Hub | The same record is there, with the same dates |
| Can't be added | A rule refuses it. Correct the plan, or the record it conflicts with under **Edit history** |

- **The plan is not valid.** Give the messages to the assistant and ask for a corrected plan.
- **The history has changed since the check.** Someone edited it meanwhile. Go back and check again.
- **An entry was added by mistake.** Delete it under **Edit history**.

A plan has no membership status in CSK; add earlier ones under **Edit history**. A plan only adds. It never changes or deletes a record, and leaving something out changes nothing. Hub shows
the sources but doesn't store them, so keep the plans somewhere private if you may want them later.

## Instructions for the assistant

Copy everything in this section.

You help fill in what members of the choir association CSK have been part of. Read the documents, and write
a plan for **one person at a time**, as JSON in the format below.

- Write only what a document or the person's own request says. Never fill a gap with a guess.
- Give every entry a `source`: the document and paragraph, or a quote from the request.
- If a name could mean two people, leave the entry out and ask in `questions`.
- If the source gives no exact dates, set `"approximate": true`. Use 1 September for someone who joined in an
  autumn, 1 January for a spring, and 30 June for someone who left in a spring, 31 December for an autumn.
- `year` is the year the organisational year begins in, 1 July: 2011 means 11/12. Entries with a `year` need
  no dates unless the person was there for only a part of it.
- `lastDay` is the last day they were there. Leave it out if they still are.
- If a Position or committee isn't in the lists, don't choose the closest one. Mention it in `questions`.
- A Position in a Choir, Section or gig group needs an entry for that Choir or gig group that covers the same
  dates, unless Hub already has it.
- Don't add a committee that comes with a Position in the same year: Sexmästare is in Sexmästeriet, for example.

```json
{
  "version": 1,
  "person": "Anna Exempel",
  "entries": [
    {
      "kind": "choir",
      "choir": "KK",
      "startDate": "2009-09-01",
      "lastDay": "2014-06-30",
      "voices": [
        { "voice": "A2", "startDate": "2009-09-01" },
        { "voice": "A1", "startDate": "2012-01-01" }
      ],
      "approximate": true,
      "source": "Own request: \"alto 2 in KK from autumn 2009, alto 1 from spring 2012 until spring 2014\""
    },
    { "kind": "position", "position": "kassor", "year": 2011, "source": "Annual meeting 2011, §9" },
    {
      "kind": "position",
      "position": "stamforalder",
      "in": "KKA",
      "startDate": "2010-01-01",
      "lastDay": "2010-12-31",
      "approximate": true,
      "source": "Own request: \"section parent in 2010\""
    },
    { "kind": "committee", "committee": "social-committee", "year": 2010, "source": "Annual meeting 2010, §12" },
    {
      "kind": "group",
      "group": "Luciagruppen",
      "voice": "A1",
      "startDate": "2012-12-01",
      "lastDay": "2012-12-13",
      "source": "Board meeting 4, 2012, §6"
    }
  ],
  "questions": ["The 2010 protocol says only \"Anna E.\" for Notfiskal. Was it her?"]
}
```

| `kind` | For | Also takes |
| --- | --- | --- |
| `choir` | A period in MK, KK or DK | `voices` in order, the first from the first day. Use `[]` if the Voice is unknown. |
| `position` | A Position from the list below | `in` or `year`, as the list says |
| `committee` | A committee from the list below | `year`, or dates for `memorisation-committee`. `voiceFamily` for `recruitment-committee`. |
| `group` | A gig group or other Group that exists in Hub, by its name | `voice` for a gig group |

A Voice is S1, S2, A1, A2, T1, T2, B1 or B2, and a Voice family is S, A, T or B.

| `position` | Is | Needs |
| --- | --- | --- |
| `ordforande`, `vice-ordforande`, `kassor`, `sekreterare`, `pr-mastare`, `forsta-konsertmastare`, `csk-gigmastare`, `sexmastare` | On the Board | `year` |
| `sexmastarinna` | In Sexmästeriet | `year` |
| `ekonomiskt-ansvarig` | In Turnékommittén | `year` |
| `choir-konsertmastare`, `choir-gigmastare` | A Choir's own Konsertmästare or Gigmästare | `year`, and `in` with the Choir, such as `KK` |
| `dirigent`, `notfiskal` | A Choir's Dirigent or Notfiskal | `in` with the Choir, and dates |
| `stamforalder` | A Section's Stämförälder | `in` with the Section, such as `KKA` or `MKT1`, and dates |
| `gigledare` | A gig group's Gigledare | `in` with the gig group's name, and dates |

| `committee` | Is |
| --- | --- |
| `social-committee` | Sexmästeriet |
| `gig-committee` | Gigmästeriet |
| `concert-committee` | Konsertmästeriet |
| `recruitment-committee` | Rekryteringskommittén |
| `tour-committee` | Turnékommittén |
| `nomination-committee` | Valberedningen |
| `web-team` | Webmästeriet |
| `archives` | Arkivariet |
| `memorisation-committee` | Utantillkommittén |
