# Gather

Gather is a household-management app. Everything a household keeps track of —
recipes, tasks, a baby's log, what's in stock at home — lives inside a Group that
its members share.

## Language

### Boundaries

**Group**:
The ownership boundary. Group content belongs to exactly one Group, and every
Member of that Group can see it; some content may later be marked **Public** so
authenticated Members of other Groups can read it too.
_Avoid_: Space, Organization, Team, Household, Workspace

**Group appearance**:
The visual identity a Group presents to its Members: an optional prepared
picture or a chosen icon, with a stable fallback when neither is set. It helps
a person recognize whether they are in their household, hockey club, or another
Group; the name and appearance they choose are important user-facing identity.
It does not change membership, privacy, permissions, or which Modules are
available.
_Avoid_: Group type, Group mode, Enabled features

**Member**:
A person within a Group. Any Member may let somebody in; **admins** may
additionally rename the Group, delete it, change roles, and put somebody out
(ADR-0006).
_Avoid_: Owner, Participant. (A *user* is a person; a Member is a person
*within* a Group.)

**Invite code**:
The code that admits somebody to a Group. Any Member may read it and pass it on
— inviting a housemate is not an administrative act. It is a capability rather
than a property of the Group: it is asked for by name, and it changes whenever
somebody is removed, because a code that outlives a removal undoes it. An
**invite link** is the address that carries the code
(`https://gather.appelent.nl/join?code=…`), not a second kind of invite.
_Avoid_: Token, Join key

**Slug**:
Legacy short, readable identifier used by the old Group-addressed web URLs. It
is not part of the new ambient Group model and is not user-facing Group
identity. Group identity is the database identity; recognition comes from the
Group name and **Group appearance**.

**Current Group**:
The Group a person is currently using in the app. It is selected explicitly by
the person, retained by the client, and validated against their memberships;
it is not a hidden default that changes ownership or access. A person with no
Current Group is outside the Group-scoped product until they join or create a
Group.

### Scope

**Group-scoped**:
Content owned by a Group and visible to its Members — recipes, tasks, a baby's
log, integration connections.

**Personal**:
Retired scope for records *about a person* that followed them across every
Group and belonged to none. Its last user, the Nutrition Module, is retired
(ADR-0041), so nothing in Gather is Personal. Pins are one person's, but are
about a Group and are kept per Group (ADR-0005).

**Catalog**:
Reference data owned by nobody and readable by everybody — the well-known
cheeses, wines and beers (see **Tasting catalog**) and the shops a
Loyalty card comes from (see **Retailer catalog**). Not Group-scoped. A Catalog entry has no author
and nobody may edit it; it changes only when a new version of Gather ships a
different one.
_Avoid_: Global data, Public data

**Finance record**:
Group content about its money that Members edit in place — a House, a Mortgage
calculation, a Recurring cost, a Savings goal, an Investment holding. Every
figure in one was typed by a Member: Gather connects to no bank, imports no
file, and looks nothing up.
_Avoid_: Account, Statement, Ledger

**Recurring costs**:
The Money Module containing a Group's repeating financial commitments and their
monthly and annual totals.
_Avoid_: Fixed costs, Fixed cost overview, Bills

**Shared costs**:
The Money Module containing a Group's **Pots**: shared expenses, the running
**Balance** per participant, and **Settlements** (ADR-0048). Until APP-328
migrates them, it also holds the **Payment split** calculator and its
**Saved scenarios**.
_Avoid_: Temporary costs, Temporary cost overview, Expense ledger

**Pot**:
A named record in **Shared costs** that a circle of participants shares
expenses in, such as a household's groceries or a weekend away. Its
participants are current Members plus optional named guests, who are names and
not accounts. A pot is open while expenses are added; a closed pot is
read-only and keeps its history. Pots never net out against each other.
_Avoid_: Potje (in English text), Group balance, Tab, Account

**Expense**:
A cost one participant paid for a **Pot**, with an amount, a date, a
description and how it splits over the pot's participants. Every figure in it
is one a Member typed or confirmed.
_Avoid_: Bill, Payment, Transaction

**Automatic expense**:
An **Expense** a Recurring cost posted into the **Pot** it is linked to, on the
1st of a month it falls due, paid by the participant the link names and split
by the cost's **Split ratio** (APP-327). A Member confirmed it by linking the
cost; it edits and deletes like any other expense, and unlinking stops only
the posts still to come.
_Avoid_: Standing order, Direct debit, Subscription

**Receipt**:
The photo of the till slip on an **Expense**, at most one. "Read receipt"
suggests its amount, date and shop with one AI request; a Member ticks what to
use, so a figure read off it is still one the Member confirmed.
_Avoid_: Bon (in English copy), Scan

**Balance**:
What a participant in a **Pot** paid minus their share of its expenses,
adjusted by **Settlements**. It is derived and never typed, and a pot's
balances sum to zero. It is bookkeeping between participants, not a loan, and
Gather never collects it.
_Avoid_: Debt, Loan, Owed amount

**Settlement**:
A Member's record that one participant in a **Pot** paid another to even out
their **Balances**. Gather may suggest who pays whom, but moves no money; a
payment-request link on it is one a Member pasted.
_Avoid_: Payment, Transfer (for a recorded one), Refund

**Savings goals**:
The Money Module containing a Group's **Savings goals** and their manually
entered progress.
_Avoid_: Saving goals, Savings accounts

**Finance calculator**:
A Group money tool that estimates an outcome from values a Member enters and
keeps nothing unless asked. **Payment split** is the only one, kept as "Split
once" under the **Pots** (the approved Shared costs design); keeping its result
makes a closed **Pot** (APP-328, ADR-0048). Every other money tool stores
Finance records.
_Avoid_: Ledger, Account statement

**Saved scenario**:
An immutable Group snapshot of the inputs and result of a **Payment split**.
Members change a scenario by duplicating it, so a comparison always retains the
assumptions it was made from. A Mortgage calculation is not a scenario: it is a
record, and duplicating one is how a Member asks what if. Retiring: since
APP-328 each one is also a closed **Pot** showing its frozen result, and the
table goes once installed phones stop listing it (`docs/migrations/`).
_Avoid_: Editable draft, Live calculation

**House**:
A home a Group entered by hand — the one they live in, or one they are only
considering. Gather looks nothing up: there is no property register and no
automatic valuation, so a House is worth whatever a Member last said it was. It
is the container for what a home costs, holding one **Home-buying costs** and
one or more **Mortgage calculations**. Adding one asks for a name and nothing
else.
_Avoid_: Property, Address, Home (the word Home already names a Group's shared
surface)

**Mortgage calculation**:
A named estimate of what a House's mortgage costs, belonging to that House,
which a Group may have several of. It is a record Members edit in place rather
than a disposable result, and a Member asks what if by **duplicating** it. It is
not a loan account: Gather holds no balance a lender would recognise. Its
figures are the sum of its **Loan parts**, and because each part's fix ends on
its own date, its fixed-rate-expiry answer is a series of dated steps rather
than one figure.
_Avoid_: Mortgage account, Mortgage scenario

**Loan part**:
One piece of a Mortgage calculation, with its own amount, structure (annuity,
linear, or interest-only), interest rate, fixed-rate end date, and remaining
term. A mortgage is a combination of parts rather than one loan, so a part is
priced on its own and the calculation's totals are their sum. Extra repayments
and an optional Member-entered early-repayment charge belong to the part whose
interest they change.
_Avoid_: Tranche, Sub-loan, Line

**Recurring cost**:
A repeating financial commitment of a Group that a Member entered — rent,
utilities, insurance, a subscription. It carries an amount, how often it
repeats, a **category** from a fixed set, and a **split ratio**; together they
produce the Group's monthly and annual totals and each Member's share. It has
its own screen, which is where comparing what it could be bought for will
eventually live. It is not a one-off invoice, a reimbursement, a payment between
Members, a payment tracker, or a due-date reminder.
_Avoid_: Bill, Expense, Invoice, Reimbursement, Subscription ledger

**Split ratio**:
How a Recurring cost is divided between current Group Members, as shares that
total the whole. It says who bears what and nothing else: no debt accrues from
it and nothing is ever settled, which is what separates it from a **Payment
split**.
_Avoid_: Debt share, Owed amount

**Savings goal**:
A Group target with a desired amount, date, and manually entered saved amount.
It estimates the monthly amount required and the expected completion date; it
does not derive progress from transactions.
_Avoid_: Savings account, Budget envelope

**Home-buying costs**:
A Netherlands-specific estimate of the cash needed to buy a home and the
monthly mortgage payment that follows, belonging to one **House** — a purchase
not yet made is simply a House the Group does not own. Every rate and fee in it
is one a Member entered, and Gather never claims one is current. It does not
assess what a Group can afford or recommend a loan.
_Avoid_: Affordability assessment, Mortgage advice

**Net worth snapshot**:
A dated Group record of manually entered current asset and liability values,
plus three **derived** figures the Group has already modelled elsewhere: a
House's value, that House's mortgage balance, and the calculated current value
of the Portfolio overview. A Member saves a snapshot explicitly to compare over
time; a saved one freezes the derived figures too, including the moment the
prices came from, and is never edited afterwards. It is not a bank-connected
account view.
_Avoid_: Account aggregation, Financial statement

**Payment split**:
A Finance calculator in **Shared costs** that divides one event's costs among current Group
Members, equally or by custom amount. It may collect several payments that
different Members made, then shows who should contribute; it does not retain
debts, balances, or settlements. Retiring with APP-328: **Pots** replace it
(ADR-0048).
_Avoid_: Bill, Expense claim, Settlement

**Portfolio overview**:
A Group-owned, information-only view of its listed-stock and ETF holdings. It
uses delayed or end-of-day market prices with their timestamp and never makes
investment recommendations or predictions.
_Avoid_: Brokerage, Investment adviser, Market research

**Investment holding**:
A Group's position in one listed stock or ETF. A Member may establish it from a
current quantity and average purchase price on a date, or from a history of
investment transactions; later transactions build on that dated opening
position. Its trading currency may differ from the Group's home currency.
_Avoid_: Account, Security

**Investment transaction**:
A recorded buy, sale, dividend, or fee used to establish an Investment
holding's position and informational performance. It is not required when a
Member starts from a current position, and it is never a tax record.
_Avoid_: Bank transaction, Tax record

**Average cost**:
The informational cost basis of an Investment holding: the total acquisition
cost divided across its current units. Gather uses it for realized and
unrealized performance, not tax reporting.
_Avoid_: FIFO, Tax basis

**Manual adjustment**:
A Member-entered correction to an Investment holding for a stock split, merger,
or ETF change. It is used instead of silently applying a provider's corporate
action.
_Avoid_: Automatic corporate action

**Stale valuation**:
A Portfolio overview value based on the last known price or exchange rate after
fresh data could not be retrieved. Its timestamp and age remain visible.
_Avoid_: Current price, Missing value

**Group home currency**:
The currency of a Group's combined money totals: always the euro
([ADR-0040](docs/adr/0040-a-group-counts-in-euros.md)). A Portfolio overview
preserves each holding's trading currency; one that is not the euro counts
one-to-one and shows as a Stale valuation.
_Avoid_: Base currency, Default currency

### Content

**Module**:
A feature area — Recipes, Tasks, Baby log, Groceries. Every live Module is
available in every Group; a Group never enables or disables one. A Module with
nothing in it is not *off* — it is **empty**, and an empty Module invites you to
make its first thing rather than offering a switch (ADR-0022).
_Avoid_: Feature, App, Section, Widget

**Group search**:
One place to find selected kinds of records across the Group a Member is
currently in. It is not a collection filter and never reaches into another
Group.
_Avoid_: Global search, Universal search, Module search

**Recent records**:
A Member's personal, Group-specific record of searchable things they opened.
It is persisted only on their device, helps them return to a record, and is not
shared activity or a Group history.
_Avoid_: Search history, Recent activity

**Emergency kit** (Noodpakket):
The Group's reserve of supplies, with a target and unit for each item.

**Kit batch** (Partij):
An amount of one kit item stored together, with its own optional place and label date.

**Review day** (Controledag):
The calendar day the household wants to inspect a batch, calculated from its label date and the Group's lead time.

**Grocery list**:
The zero-or-one ordinary Task list a Group selects as the list it uses while
shopping. It may be local or externally sourced and retains that list's available
capabilities; the selection gives it a purpose without creating a second
checklist model.
_Avoid_: Grocery item list, Shopping-list module

**Chores** (Klusjes):
The phone Module for a Group's household chores (APP-1089). It shows the Task
lists of kind `chores`, the way Groceries shows grocery lists; a chore is an
ordinary Task. On the web a chores list stays in Tasks.
_Avoid_: Chore model, Chore table

**Turns** (Om de beurt):
The Members who take turns at a repeating chore, in order, stored as the
chore's `rotation`. Completing an occurrence gives the chore to the next
Member after whoever completed it, skipping anyone who left the Group; undo
gives it back. The Member whose turn it is is simply the chore's assignee.
Set on the phone and in web Tasks (APP-2204).
_Avoid_: Rota, Schedule, Roster

**Who did what** (Wie deed wat):
How many occurrences of a chores list's repeating chores each Member completed
in the last four weeks, counted for whoever did them (APP-2204). On the phone,
in Chores.
_Avoid_: Fair share, Leaderboard, Score

**Meal library**:
A Group-owned, editable collection of dinners from which its Meal planner
chooses. A library meal may be a quick name rather than a Recipe; Recipes are
also direct candidates for planning and are not duplicated as library meals.
_Avoid_: Meal catalog, Recipe catalog

**Quick dinner**:
A planned dinner day with a maximum preparation time of 10, 20, or 30 minutes.
Random planning considers only candidates with a recorded time no greater than
that maximum; an ordinary dinner day may use any candidate.
_Avoid_: Easy dinner, Fast meal

**Planned meal**:
The one meal a Group has assigned to one date and Meal slot in a Monday–Sunday
planner week. It refers directly to any Recipe visible in the Group or carries a
free-text meal; when a referenced Recipe disappears, its last known title and
time remain as the meal's snapshot. It may name who eats along, a number of
servings and a note; without them, the Group's defaults apply.
_Avoid_: Planned dinner (older name, still the table's), Recipe copy

**Meal slot**:
Breakfast, lunch or dinner: the moments of a day a Group plans. A day holds at
most one Planned meal per slot. Which slots a Group plans, and on which days,
is one of its meal preferences.
_Avoid_: Meal moment, Meal time

**Staple**:
Something a Group always wants in the house, kept in Groceries' **In stock**
view (APP-314). A Staple is *in stock* or *running low*: running low puts it on
the Group's grocery list, and checking it off there puts it back in stock. It
is a reminder of what to keep, not a count or a purchase history.
_Avoid_: Pantry entry (the retired Module's rows, still in `pantryEntries`
until the contract step), Stock movement, Inventory transaction

**Task list**:
A Group-owned collection of Tasks, kept in Gather or supplied by an external
provider. Other Modules may use an ordinary Task list for a specific purpose,
as Grocery list does.

**Task section**:
A named part of a local Task list that Tasks sit in, in an order the Group
sets: "Clothes" on a packing list, "Kitchen" on a chores list. A Task in no
section, or in one that was deleted, sits under "No section"; deleting a
section never deletes its Tasks.
_Avoid_: Group (that is a Group), Category (that is a grocery aisle), Heading

**Task**:
Something a Group needs done, with at most one responsible current Member and
an explicit completion state. It may be unassigned or repeat on a fixed schedule
or after an interval measured from completion.

**Subtask**:
A Task that is a step of another Task on the same Task list, one level deep: a
Subtask has no Subtasks of its own and does not repeat on its own. It keeps its
own completion, assignee and due date. When its parent repeats, its Subtasks
reopen with the next occurrence; deleting the parent deletes them.
_Avoid_: Child task, Checklist item (that belongs to a Note), Step

**Smart list**:
A view of open Tasks across every Task list of a Group, chosen by a rule rather
than stored: Today (due today or overdue), My tasks (assigned to the person
looking), Upcoming (due in the next seven days) and Unassigned (nobody's, on
lists of jobs rather than items). Each Member may hide one on their own phone.
_Avoid_: Filter, Saved search, Virtual list

**Note**:
A Group-owned document of information its Members want to keep. Checkboxes in
its contents belong to the document; they are not Tasks with assignments,
due dates or reminders. A Note can hold photos, each on a line of
its own (APP-349).

**Recently deleted** (Notes):
Where a deleted Note waits 30 days before the daily purge deletes it for good
(APP-346). It is the Group's: every Member sees it, restores from it, deletes
one for good or empties it. A Note in it is hidden from every other read.
_Avoid_: Trash, Bin, Archive

**Calendar**:
A named, Group-scoped collection of events. A Group may have none, one, or many;
a member chooses which calendars are shown in the Calendar Module.
_Avoid_: The calendar, Schedule (when referring to the collection)

**Subscription** (Calendar):
A Calendar whose events come from an iCal link a Member pasted (a school, a
club, a Google Calendar), refreshed hourly and read-only in Gather (APP-332).
Its link stays on the server; Members see only its end.
_Avoid_: Sync, Import, Feed (in the UI)

**Calendar event**:
A Group-scoped occurrence in a Calendar, either all-day or timed, which may
span several days, cross midnight, or repeat. It may involve zero or more current
Members and carry a location and notes; an event from an external subscription
is read-only in Gather.

**Occurrence**:
One date on which a repeating Calendar event happens. Occurrences are worked
out from the event's repeat rule when a window is read, never stored; one is
named by its event and its date.
_Avoid_: Instance, Copy

**Exception**:
The one stored change to a single Occurrence: it is moved or edited ("This
event only"), or cancelled. A cancelled Occurrence leaves the rest of the
series as it was. Exceptions are kept when the series is edited.

**Calendar visibility**:
One Member's choice of which shared Calendars to show in one Group. It changes
only that Member's view; it never changes a Calendar or its events.
_Avoid_: Hide calendar (when it suggests a shared change)

**Pin**:
One person's choice to keep a Module in their own sidebar **in one Group**. A
Pin is always one person's — never a Group's, and never visible to the rest of
it — but it is kept per Group, because what you reach for first in a wine club
is not what you reach for first at home (ADR-0005). Pinning never enables a
Module: every Module is available in every Group either way.

The web keeps a Member's Pins on their membership row; the phone keeps its own
list on the handset, and the two do not sync (ADR-0033).
_Avoid_: Favourite, Shortcut, Bookmark, Enabled module

**Hidden Module**:
One person's choice to keep a Module off their own All screen, on one phone, in
one Group. Nobody else sees it, and it does not travel to their other devices
(ADR-0033). Hiding is a display choice and nothing more: a hidden Module is
still available, still reachable from Search, from Home and from every deep
link, and it is still listed under Hidden at the bottom of the screen that hid
it. It is never a switch that turns a Module off, because there is no such
switch (ADR-0022). Hiding a Module also takes it off the top, since a shortcut
to something deliberately out of sight is a contradiction.
_Avoid_: Disabled, Removed, Turned off, Archived, Deactivated

**Home**:
A Group's shared surface — what a Member sees on opening it (the web calls it
Start). It shows the Group's day first: the Now card while something is overdue,
the Today rail, what is due anytime today and the Member's Pins, both clients
deciding these with `@gather/core/home-today`. Under them, a summary of the
Group's recent activity, where conversation will live. A
summary and not an archive: every entry links to the Module that holds the whole
record, which is why there is nothing older to page back to (ADR-0008).
_Avoid_: Dashboard, Command center

**Attribution**:
The person who created a piece of Group-scoped content. Attribution records
*who*; it never confers ownership or access. Every table holding a Group's
content carries it (ADR-0008).
_Avoid_: Owner, Author

**Public**:
A visibility choice for Group-scoped content that makes it readable from other
Groups. Public means readable by authenticated Gather users, not by signed-out
visitors. Public content remains owned by its home Group; public visibility does
not grant other Groups the right to edit or delete it.
_Avoid_: Shared into, Cross-posted

**Private**:
A visibility choice for Group-scoped content that limits it to Members of its
home Group. Privacy comes from the Group boundary rather than from a personal
owner or private flag on an individual person.

**Share**:
Legacy term for making Group-scoped content visible to an additional Group.
Gather is retiring this Group-to-Group visibility model in favor of **Public**
and **Private**. (**Copy** is a different verb — see below — and not a synonym
for this one.)

**Move**:
Changing which Group a piece of content lives in.

**Copy**:
Making an independent recipe out of one you can see, in a Group of your own. The
copy has its own life: the original may change or be deleted and the copy will
not notice. Recipes only — a recipe you cooked and changed *is* a different
recipe, and no other Module is like that, so Copy is not a verb of the boundary
the way Share and Move are (ADR-0007).
_Avoid_: Clone, Duplicate, Fork

**Import**:
Making a recipe out of a page on the web. What arrives is a **reading** of that
page — partly parsed from structured data the page published, partly guessed by
a model from its prose — so it is never a recipe until a person has looked at
it and saved it. That review is the point of the verb and not a step in front
of it: an import nobody confirmed is not something the Group has. Recipes only,
today.
_Avoid_: Scrape, Sync, Fetch. (**Copy** is a different verb — that one starts
from a recipe already in Gather.)

**Drop**:
What another app hands to Gather through the phone's share sheet — a link, some
text, a photo — before it is anything in Gather. A Drop has no Group and no
Module until a person names them, and an abandoned Drop leaves nothing behind.
It is one payload at a time, not a queue: a second Drop replaces the first
(ADR-0028).
_Avoid_: Share (that word already means making Group content visible to a
second Group), Import (a Drop aimed at Recipes *becomes* one), Attachment.

**Drop target**:
A destination a Drop can be aimed at — a new recipe, a note, a line on the
grocery list, a photo on a tasting subject. A target either **creates** a thing
from the Drop or **appends** it to one that exists, and the appending ones ask
which. Every Module declares its targets, including the ones that declare none.
_Avoid_: Handler, Receiver, Intent

**Provenance**:
A reference back to what something was created from — a copied recipe
recording the one it was taken from, an imported recipe recording the address it
was read off. Provenance never
grants access: it is checked on read, and it may point at something the reader
can no longer see.

It may also point **outside Gather**, at a page nobody here controls, which may
change under it or stop existing. That is not a weaker kind of provenance and
does not need repairing: it records where this came from, which stays true
whatever happens to the page.
_Avoid_: Link, Source

**Prepare**:
What happens to a photo between being chosen and being stored — the person frames
it, Gather shrinks it. What Gather keeps is the prepared photo; the file that was
chosen is never stored (ADR-0010). What preparing does depends on where the photo
will be shown.
_Avoid_: Resize, Compress, Optimise, Process

**Child**:
The person a Baby log is kept for. One Child belongs to one Group, and every
Member of that Group reads and writes the same log. The word a person reads is
always *child*; **Baby log** names the Module, and `babies` is only what the
table is called.
_Avoid_: Baby (for the person), Kid, Infant

**Tracked types**:
The event types a Child's log **offers** — which quick-log buttons exist and
what the event-type picker contains. Chosen per Child, because a newborn and a
three-year-old do not keep the same log. Turning one off shrinks what you are
offered and nothing else: entries already logged stay, stay visible and stay
editable, so this is never a filter on the log and never a way to delete
(ADR-0022).

A Child tracks every type **except** the ones somebody has turned off, and the
record stores those refusals rather than the acceptances. A type nobody has
refused is offered — which is what lets a type added to the catalogue reach
households that made their choice before it existed.
_Avoid_: Enabled types, Active types, Visible types

**Tasting**:
One person's record of having tasted something on a day — a score out of five,
what they tasted in it, and their notes. Group-scoped and carrying
**Attribution**, so two Members of a wine club each keep their own Tasting of
the same bottle rather than overwriting one figure. It is the thing a person
*makes*: a Tasting subject comes into being because somebody logged a Tasting
against it, never as a separate first step (ADR-0024). It carries the day it
happened, which is not the day it was written down.
_Avoid_: Rating, Review, Note, Entry (the Baby log already has entries)

**Tasting subject**:
The thing tasted — a cheese, a wine, a beer. Group-scoped, and the thing the
household accumulates a relationship with: the photo of the label, the note that
you buy the aged one, every Tasting anybody has made of it. It holds the facts
that do not change between tastings (producer, vintage, milk type); what you
thought on the night belongs to the Tasting.

The shared word appears only where the Kind genuinely is not known. A person
never reads "subject" or "item" — they read *cheese*, *wine*, *beer*.
_Avoid_: Item, Product, Bottle (per-Kind words for the shared concept), Entry

**Kind**:
Which of cheese, wine or beer a Tasting subject is. A Kind is *data*, not code:
it declares the fields its subjects and their Tastings have, the vocabularies
those fields draw on, and whether a Tasting catalog ships for it. Adding a
fourth Kind is an entry in that table plus its messages — not a new Module
backend. The Kind is fixed by the address a page is at, so the Wines Module can
never show a cheese.
_Avoid_: Type, Category, Class

**Tasting catalog**:
The list of well-known subjects Gather ships for a Kind — the cheeses everybody
has heard of. Catalog in the established sense: owned by nobody, read-only,
reconciled by `seedKey`, present in every environment. A Kind may have none, and
wine and beer deliberately have none: the set of wines is unbounded and every
vintage differs.

It is a **picker and not a store**. Nothing in a Group ever points at a catalog
row: choosing one creates that Group's own Tasting subject, prefilled from it,
which is thereafter ordinary Group content — editable, photographable, and the
only thing every list and query sees (ADR-0024).

Distinct from a Kind's **vocabularies** — the grape varieties, regions, styles
and aroma descriptors its fields offer. Those ship too, but they are field
options rather than subjects, and every Kind has them even when it has no
catalog.
_Avoid_: Presets, Templates, Library

**Address** (Energy):
A home whose energy the Energy Module follows (`energySites`; NL _Adres_).
Group content with a name ("Thuis"), optionally linked to a **House**;
deleting the House only clears the link. Everything else in Energy hangs off
an Address: its contract, sources, meters, solar panels and battery, and price
source (ADR-0051).
_Avoid_: Site (in copy), Location, Connection

**Source** (Energy):
Where an Address's readings come from (NL _Bron_): Home Assistant, Enelogic,
HomeWizard, or meter readings a Member types. Read-only: Gather caches what a
source reports and never writes to it or controls a device (ADR-0051). Typing
meter readings is a full source, not a fallback. A source's token never leaves
the server, except HomeWizard's: its meters answer only on the home network,
so a Member's phone reads them there with the token pairing gave (APP-498).
_Avoid_: Integration, Connection, Device

**Channel** (Energy):
One meter or sensor of an Address, supplied by exactly one **Source** (NL
_Kanaal_): grid import or export (per tariff), solar, battery charge and
discharge, battery charge level, gas. A meter swap retires a channel and starts
a new one.
_Avoid_: Sensor, Meter (for the record)

**Replaced meter** (Energy):
A typed **Channel** retired by a meter swap (NL _Vervangen meter_,
`retiredReason` `meterSwap`). Its readings stay and count in history, and
unlike a typed meter a connected **Source** measures whole, connecting or
disconnecting never brings it back.
_Avoid_: Old channel, Archived meter

**Price source** (Energy):
Where an Address's hourly prices come from (NL _Prijsbron_). A market price
(EnergyZero, ENTSO-E) is reference data owned by no Group; an account price
(Tibber, with the Member's own key) belongs to its Group and goes with it.
_Avoid_: Price feed (in copy), Tariff

**Loyalty card**:
A store card a Group keeps — the Bonuskaart, the Kruidvat card — with the
number its barcode encodes, the barcode format, who holds it, and photos of
both sides. Group content: any Member may show, edit or delete it, and showing
it at the till moves it to the top of the list. Two cards may come from the same
store; they are told apart by holder and number.
_Avoid_: Membership card, Customer card, Pass, Wallet card

**Retailer catalog**:
The shops active in the Netherlands that Gather ships for the Loyalty cards
Module, each with its brand colour, domain, aliases and the barcode format its
card prints. Catalog in the established sense: owned by nobody, read-only,
reconciled by `seedKey`. Like the **Tasting catalog** it is a **picker and not
a store**: choosing a retailer copies it onto a new Loyalty card, and the card
keeps only its key as Provenance (ADR-0043). A format no public source confirms
is marked a guess.
_Avoid_: Store list, Brands, Merchants

**Card name**:
What a retailer's programme calls its card — Bonuskaart, IKEA Family — as the
programme prints it, never translated. Kept per Retailer catalog `seedKey` in
`@gather/core/retailer-card-names`, beside the logos, not on the Catalog row
or the card; a card finds it through its key, as it finds its logo. A custom
store and a retailer whose programme has no name of its own have none. Shown
on the Apple Watch's loyalty-card widget (APP-1194). Not the holder's name.
_Avoid_: Programme name (in copy), Card title

**Sample household**:
A complete, fake Group — members, recipes, tasks, a baby's log —
that exists so a test or preview environment can be looked at. Never present in
production. Not Catalog: the Catalog is real data everyone gets, the Sample
household is pretend data nobody outside testing ever sees.
_Avoid_: Demo data, Dummy data, Test data, Seed data

### Runtime states

**Connected-only**:
Gather mobile v1's network posture. A live connection is required for service
data and service actions; it promises neither cached content nor offline writes.
Groceries on the phone are the one exception
([ADR-0057](docs/adr/0057-groceries-work-offline-on-the-phone.md)): without
signal, the last synced grocery lists still show, and check, uncheck, put back
and a free-text add wait in the **Grocery outbox**.

**Grocery outbox**:
The ordered changes made to grocery lists on the phone without signal, kept
on the phone per account until `groceryChanges.apply` has taken each one, once
per change id. A change the server cannot apply is reported, never dropped
silently.

**Unavailable**:
The state in which Gather cannot reach the service it needs while a person's
identity is still unresolved or retained. It is distinct from being signed out:
an unavailable person is not sent to the welcome screen merely because a
connection or refresh failed.
_Avoid_: Signed out, Offline mode
