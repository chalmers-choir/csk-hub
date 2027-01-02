# Posts

Who may write, read and manage a [Post](glossary.md#people-and-posts). All permissions require an
active, signed-in Member, and are decided afresh each time: having had access yesterday grants nothing
today. The rules are implemented in
[`post-policies.ts`](../../apps/api/src/core/authz/post-policies.ts); for how checks work in general, see
[authorization](../architecture/authorization.md).

## Publisher, creator and audience are separate

Every active Member can write a Post. They choose whether to publish personally or on
behalf of a Group, then explicitly choose an audience. Choirs and Föräldramötet can be audiences, but neither can
publish a Post, even through an Admin.

The original human creator is retained. A Group Post shows its publishing Group to readers.
Only Admins and current representatives who may publish for that Group see “Posted by” the
original creator and named editor attribution. Other readers receive neither name in the
feed/detail data and see edit timestamps without editor names. Personal Post attribution
remains visible to its readers. Personal edits show an edit timestamp without naming the editor.
The editor shows the chosen publisher as read-only. Cancel and start a new Post to choose another.
The publishing identity becomes fixed at first publication, including after recall.

Every member of a committee or the Board represents it, but only the Stämförälder a Section and only
the Gigledare a gig group: see
[Acting for a Group](../architecture/authorization.md#acting-for-a-group). An annual Group can be
published as only during its Organisational year. After it, those who were in it can choose it as an audience. A CSK-wide Group has no owning Choir.

## Choosing an audience

Personal Posts and Group Posts may address all CSK, and a Former member may too. Otherwise the author chooses
one or more Targets. Each names exactly one thing: a Group, a Voice capability, or every past committee of one
type. All CSK is never combined with Targets.

The editor for Posts and Events offers the audience as seven choices, one of which applies at a time:

| Choice | What it offers |
| --- | --- |
| CSK | Everyone |
| Choir | A checkbox for each Choir, greyed out where the author may not address it |
| Section | A checkbox for each Section the author may address |
| Can sing | A checkbox for each Voice capability, across CSK |
| Gig group | A checkbox for each gig group the author may address |
| Committees | A checkbox for each other Group the author may address, such as a committee, the Board or Föräldramötet |
| Pateter | One committee that is over: an annual Group of an earlier year, or an archived book committee, Jubileumskommitté or Other Group. Or every past committee of one type, such as all earlier Boards, with or without the sitting one |

A choice with nothing for the author to pick is left out.

All Targets in an audience are of one kind, so a Section together with a gig group is refused. The server counts
Committees and Pateter as one kind, because a committee joins its pateter when its year ends. To let others read
what KKB is asked about, address KKB and make the Post visible to KK.

The acting Member must qualify for **every** selected Group.

| Audience | Who may select it? |
| --- | --- |
| A Group they belong to | Any current Member of that Group |
| A Section | Any current Member of the Section's Choir |
| A whole Choir they do not belong to | A representative publishing **on behalf of the specific CSK-wide Group they represent** |
| A committee of any year, or every past one of its type | Anyone who is or has been in a committee of that type |
| An Other Group that is archived, for its pateter | Anyone who has been in it |
| Any of these | Admins, and the members of the sitting Board, also in a personal Post |
| Any other archived Group | Nobody may newly select it |

The general CSK-wide exception covers whole Choirs only, not their Sections or committees. It
does not apply to personal Posts or Posts published for a different Group. For example,
a member of Sexmästeriet can publish as Sexmästeriet to KK without belonging to KK.
A KK tenor can personally address the KK sopranos without belonging to that Section.

A Post for a committee or for pateter is private: nobody outside the audience is added as a reader, so Visibility
can't be chosen. Admins and those who manage the Post can still read it, as with every Post. Pateter start with every membership
status, as many of them no longer sing.

A Voice capability is available to every active Member: "Can sing B2" reaches everyone in CSK who has ticked B2.

Audience permission is checked at publication, republication and whenever the selected
publisher or audience changes. An ordinary text edit may retain an existing audience even if the
editor no longer belongs to it. Republication requires replacing/removing archived targets.

### Membership statuses

The audience editor also chooses which membership statuses the Post is for: Active, Passive and Former.
A new Post starts with Active only. Only members who match both the targets, or All CSK, and a chosen
status can read the Post, are notified and see it as unread. Today's status decides. An account without a
status counts as Active.

Active and Former together require Passive, and at least one status must be chosen.

### Visibility preferences

The audience always has access. In **Preferences**, the author can give additional members access
without notifying them or marking the Post unread. Active and Passive are selected from the start but no
Choir is, so the initial settings add nobody. A reader needs
both a selected membership status and a placement in at least one selected Choir today. Selecting
CSK covers members with or without a Choir. Clearing CSK clears all three Choirs.

A Choir that is a Target as a whole says that it is already in the audience, and with which membership
statuses. All CSK says the same when it is the audience. The switch still only controls who else has access.

Active and Former together require Passive. Selecting all three is allowed. With no membership
statuses or no Choirs selected, visibility adds nobody. An account without a status receives no
extra access through these settings.
Removing the last Target leaves the audience empty. Visibility alone cannot publish a Post.

## Reading

A published Post is readable by its audience, in the chosen membership statuses, and by those its
visibility adds. The status today decides, so someone who leaves loses earlier Posts too. For selected
targets, matching **any one** target is enough. A Group requires current Membership
in that exact Group. A Voice capability matches the reader’s current ticks, including those added by Choir
placement. Membership is checked when
reading: newcomers see earlier Posts; former Members lose audience-based access.
Previously reading a Post does not grant continued access after its audience changes.

Feed cards and Post details show all targets to managers and matching targets to other readers.
Extra readers can read the Post without seeing private target names. A personal Post by someone who has since left marks
them as Former. These labels do not grant any additional readership.

Permission to address a Section does **not** grant readership of that Section's Posts.
Choir Membership alone does not grant readership of Section-targeted Posts.

There are three additional grounds for access:

- The original creator can always read their own personal Post.
- Current representatives can read Posts published on behalf of their Group, even if
  they do not belong to an audience Group.
- Admins can read every published Post and every Recalled Group Post.

Historical credit grants no special access to a Group Post: a former representative
must qualify through the audience or current management authority.

These readership rules apply equally to the feed, search and direct links. Unread counts, unread IDs
and unread expiry information cover only the Posts that are for the member, so a Post with targets is never unread
for others who can read it. The editor requires the editing authority shown below.

## Languages

A Post has one original language (Swedish, English or German) and optionally authored translations.
Each language has its own title and editor document. The publisher, audience, visibility, publication,
revision, discussion, reactions, pin and read markers belong to the Post itself. News, Home, details
and references use the reader's current browser language, falling back to the original. Notifications
instead use the recipient's saved language, with the same fallback. Search indexes every version's
title and document text using its language's stemming, without duplicating results.

The editor changes every language together under the same revision check. Adding a translation alone
does not change the edit timestamp; changing or removing existing content does. Translation changes
do not republish the Post. Mentions are compared across all versions, so translating a mention does
not notify the same person twice.

## Editing, recall and discard

| State | Who may read and edit? | Who may publish or republish? |
| --- | --- | --- |
| Never-published Draft, including one intended for a Group | Its creator only, including against Admins | Its creator, with valid publisher and audience permissions |
| Published personal Post | Creator and Admins may edit; readers follow the audience rules above | Already published |
| Recalled personal Post | Its creator only; it is a private Draft again | Its creator, with a valid audience |
| Published Group Post | Current Group representatives and Admins may edit; audience Members may read | Already published |
| Recalled Group Post | Current Group representatives and Admins | Current representatives with a valid audience, or Admins |

Everyone who may edit a published Post may recall it. Personal recall creates a private
Draft; Group recall creates a shared Recalled Group Post. Current managers can find
Recalled Group Posts alongside their private Drafts. Group recall preserves creator, publisher
and editor attribution. Personal recall clears the edit timestamp. Republication receives a
new publication time.

Only the author can discard a private Draft. That removes it from application views and
retains the database record. Recalled Group Posts remain available to their managers.

A handover applies to existing Group Posts: new representatives gain management access;
former representatives lose it, including the original creator. When an annual Group's year is over,
the representatives of this year's Group of the same type take over: they can edit and recall its Posts,
but not publish them again in its name. A private Draft is never
shared merely because it names a Group as its intended publisher.

## Admin exceptions and archived Groups

Admins may publish or republish for an active Group without Membership or a Position,
and may select any active audience. They may manage published and recalled Group content
without representation. They cannot access another creator's never-published private
Draft, publish as a Choir, publish as an archived Group, or select an archived audience other than a
committee, which stands for its pateter.

Archiving an audience Group preserves historical access for its remaining current Members. A
committee that is archived keeps reaching everyone who was ever in it.
Archiving a publishing Group preserves its published Posts and attribution, but removes
representative management rights. Admins may edit, retarget to active audiences and recall
that Group's content. Republication requires an active publisher.

## Attribution, conflicting edits and unread status

Meaningful changes to title, body or audience update the edit timestamp on published Posts
and on Recalled Group Posts. Group Posts also record the acting Member as last editor.
Group recall and republication preserve editor information. Account inactivation retains
names. Erasure removes creator/editor identities and displays “Erased member” while
preserving timestamps.

An open editor retains its loaded version through background live updates. Saving,
recalling or discarding from an outdated screen is rejected rather than silently
overwriting another editor. The form keeps the submitted content; open the latest version
in a new tab to reconcile changes without losing the old text.

The normal News feed uses the member's own readership and publishing relationships, without
the Admin override. Admins can explicitly open All Posts for moderation. Unread counts,
Home unread Posts and read markers use the actual current audience, not publishing or
administrative authority. A moderation-only read is not a read marker; detail and editing
authorization is unchanged.

Existing read markers survive edits, recall and republication. A new audience Member is
unread if they have no marker and the Post falls within the existing 30-day unread window.
A new announcement should be a new Post.

Publishing, editing or recalling a published Post sends a content-free refresh to active
Members allowed to read it before or after the change. Readers who lose access still refresh
so the Post disappears from their open feed. The audience receives a publication notice.
A reader mentioned with `@` gets a mention notice instead, even if they can only read through
extra visibility. Editing a published Post notifies only newly mentioned readers. Recall and
republication stay silent. Nobody is notified of a mention in their own Post. A mention never changes the audience or grants access.

Memberships and appointments use Stockholm calendar dates. A term starts on its
start date and ends before its end date. An annual Group can be newly selected as
publisher or audience during its organisational year.

## Discussion

Anyone who can read a published Post can comment and react to the Post or its Comments. This includes
extra readers outside the audience. The News feed shows counts. Open the Post to join the discussion.

- A reader can add up to six different Reactions to a Post, and remove each independently. Each emoji counts once per reader. Comments and Messages still allow one Reaction per reader.
- A Comment always names its author, also on a Group's Post. Nothing shows that they wrote the Post itself.
- Authors can edit and delete their own Comments while they can still read the Post.
- Admins and those entitled to manage a published Group Post on behalf of its publisher can remove another person's
  Comment or reply. A personal Post's author cannot moderate other readers just by owning the Post. Nobody edits
  another person's Comment. The application's log records who removed it and whose it was, without the text.
- Recalling the Post hides its discussion. Republishing brings it back for whoever can read the Post now.
  Changing the audience or visibility also changes who can read earlier Comments.
- Replies are one level deep and shown separately beneath each root. Replying to another reply adds a sibling to that thread. Roots and each expanded thread page independently; the feed count includes live replies.
- Deleting a Comment removes its Reactions. If a root has replies, only an anonymous, empty placeholder remains until the last reply is removed. It does not count as a Comment and cannot be edited or reacted to. Erasure removes the User's Reactions and leaves Comments
  without their author. What someone wrote may still identify them.

Comments and replies may mention members and link to Posts and Events, like Messages. References store stable IDs or URLs, not cached names or titles. A reader's permissions determine which labels can be resolved; a link never grants access. Discussion never marks a Post unread or sends a notification, including mentions.

## Pins

The Board can keep two published Posts for all of CSK pinned, and a current Conductor one published
Post for their entire Choir. Admins may manage both kinds of pins within the same limits. The
audience, not the publisher, determines the slot. Its membership statuses must include Active. No other
audience can be pinned, even by an Admin: a Section, a voice, another Group or several Groups.

The personal News feed shows pinned Posts once, in a separate section above the ordinary feed, and
search filters them too. Only the audience sees a Post as pinned. Extra readers, and those who only manage
it, find it in its ordinary place. Pins do not affect unread counts, read markers, publication
timestamps or the Admin's chronological All Posts list.

When a slot is full, replacing its oldest pin requires confirmation for that specific Post. The
server checks again and changes both Posts in the same transaction. Pins do not expire. Recalling a
Post or changing its audience, membership statuses included, removes its pin. Changing its visibility does not.
