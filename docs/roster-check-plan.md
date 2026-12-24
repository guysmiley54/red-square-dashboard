# Roster Check: build plan

Status: built and tested on the `roster-check` branch, 24 December 2026. **Nothing is live.** The database, scripts and page still have to be installed, and it has never run on real rosters.

This repo is public, so this file holds no staff names, pay, sales figures or access details. Keep it that way.

## What it's for

The front of house manager writes the roster in Deputy one to two weeks ahead, without seeing what it costs or how it lines up with expected trade. By the time the numbers exist, the money is spent.

Roster Check reads the roster she has built, compares it with what that day usually takes, and points out where to push, pull or add. It is as much about service as cost: some of its answers should be "you're thin here".

She still builds and changes the roster in Deputy. Roster Check only reads it.

**Scope:** Red Square Cambridge front of house only, the one team she rosters. Not the Cambridge kitchen, Luma or Glenorchy.

## How she'd use it

1. Build the week in Deputy as normal.
2. Open Roster Check on her phone or computer and sign in.
3. See the week as seven days, each marked fine, heavy or thin.
4. Open a day to see staff on against expected sales, half hour by half hour, with a few plain suggestions.
5. Mark a day as busier or quieter than usual if she knows something the history doesn't.
6. Change the roster in Deputy, tap Refresh, and check again.

## What she sees, and doesn't

| She sees | She doesn't see |
|---|---|
| Cambridge front of house shifts | Kitchen shifts or costs |
| Total rostered cost for her team in dollars, by day and week | Any one person's rate or shift cost |
| Her team's cost as a share of expected sales | Whole-company wages |
| Expected Cambridge sales by half hour | Luma or Glenorchy |

These limits have to be enforced in the database, not just hidden on the page. The page asks for totals and only ever receives totals.

**Known gap:** if only one or two people are on, a total can give away a rate. So cost is shown by day and week, never by half hour. On a day with fewer than three people, only the week total shows. Someone determined could still work out a rate by moving a shift and comparing totals. The owner has accepted that for the trial. If it becomes a problem, switch to wage percentage bands.

## How the checks work

**Expected sales.** The last eight normal same weekdays, minus the best and worst, averaged for each half hour. A single freak day can't skew it. (The middle value was tried first, but it came out low every time.) Days when the sales feed dropped out are left out, because their sales land in one lump. Public holidays are left out too.

**Her own knowledge.** History doesn't know about school holidays, events or the weather. She can mark a day busier or quieter by a percentage, with a short note. The tool then keeps score of how those calls turned out.

**Staff on.** Each shift is spread over the half hours it covers, with breaks taken out.

**Too many or too few.** Compare expected sales per staff hour with that venue's own normal range for that part of the day. The range comes from its history and is agreed with the owner before launch. It is not an industry figure.

## Rules for suggestions

These come from how the venues really run, and matter more than the maths.

- **Move an hour before adding a body.** Pushing or pulling an hour is easy. An extra person is a big step.
- **Only suggest an extra person for a real shift**, at least three hours of useful work, and only when the gap turns up most weeks. Otherwise there isn't enough in it to keep them.
- **Never suggest a start or finish time nobody works** without saying it would be a new shift.
- **Quiet time isn't waste.** Set-up, cleaning, stock rotation, putting away deliveries and training all need hours. Each venue gets an allowance for these before anything is called heavy.
- **Rushes need experienced people.** If the busiest stretch is mostly juniors, say so, even when the headcount is right.
- **Permanent staff have contracted hours.** Don't suggest cutting below them. Suggest useful work for the quiet stretch or a different start time, and note that changes to regular hours need consultation.
- **Keep a minimum on the floor** at open and close, set per venue.
- **Three suggestions a day at most**, biggest first. If the day is fine, say so and stop.

## What exists already

| Piece | State |
|---|---|
| Sales history in the private database | Built. Needs to be up to date before this can rely on it |
| Private roster table | Built, empty, owner access only |
| Script that pulls rosters from Deputy: last week, this week, next four | `apps-script/sales-feed/deputy-rosters.gs`. Tested on made-up shifts. Not installed |
| Refresh button | `apps-script/sales-feed/roster-refresh.gs`. Tested on made-up shifts. Not installed |
| Access limits, forecast and totals | `supabase/roster-check.sql`. Tested in a throwaway database. Not applied |
| Sign-in and roles | Tables exist. No logins created yet |
| Roster Check page | `roster-check.html`. Add `?demo` to the address to see it with made-up data |

## Build steps

Each step has to pass its check before the next one starts.

**1. Get the data flowing**
- Confirm the sales feed is reaching the private database and stays current.
- Install the roster script, do a read-only run, then set it to run every 30 minutes.
- *Check:* one published week matches Deputy for shifts, hours and cost. **Draft shifts must come through before she publishes.** If they don't, the whole idea needs a rethink, so test this first.

**2. Forecast and backtest**
- Build expected sales by half hour.
- Run it over the last eight weeks as if each week hadn't happened yet.
- *Check:* the owner sees how far off it was by venue and weekday, and decides whether that's good enough to roster to.

**3. Logins and limits**
- Create the owner and manager logins.
- Add a team limit (venue plus area) to the access rules, which only cover venue today.
- Return costs through a function that gives totals only.
- *Check:* signed in as the manager, try to fetch individual costs, kitchen shifts and another venue. All three must fail.

**4. The page**
- Week view, day view, busier/quieter marker and suggestions. Built for a phone first.
- Refresh button that pulls the latest roster straight away. A 30-minute wait is too long while she's editing.
- *Check:* change a shift in Deputy, tap Refresh, and see it within a minute.

**5. Trial**
- Cambridge front of house, four weeks. The owner sees the same view.
- Log which suggestions she took and which she ignored, and ask why.
- *Check:* did it change any rosters, and was service better or worse? If suggestions are mostly ignored, fix the rules or stop.

**6. Widen it**, only if the trial earns it: other venues, then kitchen.

## Installing it

1. Find out why the sales and timesheet feeds stopped, and get them running.
2. Add `deputy-rosters.gs` to the Sales Feed project and run `inspectRosters`. It writes nothing. The "Future shifts" line in the log answers the big question: `draft` is how many unpublished shifts came through, `draftCosted` is how many had a cost. **If either is zero while there's an unpublished roster in Deputy, stop here.**
3. Run `pushRosters`, compare a week with Deputy, then run `installRosterTrigger`.
4. Apply `supabase/roster-check.sql`.
5. The owner creates the two logins in Supabase, then adds them to `app_users`, and the manager to `team_access` (venue 1, area FOH). Don't add her to `user_venues`.
6. Enter the thresholds in `roster_rules`. They come from real takings, so they don't go in this repo.
7. Deploy `roster-refresh.gs` and put its address in the page.
8. Sign in as the manager and check that kitchen, Luma, Glenorchy and single-shift costs are all out of reach. Then merge the branch.

Tests: `node tests/test-roster-scripts.js` and `node tests/test-roster-check.mjs` (needs `npm i @electric-sql/pglite`).

## Limits to know about

- Deputy doesn't say when breaks fall, so they're spread evenly across each shift.
- It doesn't know who is experienced or junior, or anyone's contracted hours. It reminds her to check instead.
- It leans on the last couple of months, so it runs low when trade is climbing, such as the weeks before Christmas. That's what the busier button is for.

## Not in this version

- Changing anything in Deputy
- Writing the roster automatically
- Kitchen rosters
- Payroll. Roster costs are estimates and won't match a pay run

## Decisions needed

1. Does she see actual sales, or only busy and quiet levels?
2. Minimum people at open and close at Cambridge, and how much time to allow for cleaning, stock and training?

**Decided 24 December 2026:** the manager's view covers Cambridge front of house only, so that's also where the trial runs. Team cost shows in dollars, by day and week.

## Risks

- **Draft rosters may not be readable.** Tested in step 1, before anything else is built.
- **A feed can stop without anyone noticing.** The page shows when sales and rosters last updated, and gives no suggestions if either is out of date.
- **History isn't demand.** If a venue has always been short at 9am, past sales already reflect that. Thin spots are worth a trial, not a guarantee.
- **It becomes another thing nobody opens.** It only works if it fits into the time she's already building the roster.
