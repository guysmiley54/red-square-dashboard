# Roster Check: plan and install

Status: live since 24 December 2026, except the instant Refresh. Until that's installed, rosters update every 30 minutes and the Refresh button just reloads the page.

The go or no-go test passed: unpublished shifts come through from Deputy, and all of them carry a cost.

This repo is public, so this file holds no staff names, pay, sales figures, budgets or access details. Keep it that way.

## What it's for

Rosters are written a week or two ahead in Deputy. By the time anyone sees what one cost, the money is spent.

Roster Check reads the roster before the week happens, compares it with what those days usually take, and points out where cover looks thin or heavy. It's the owner's tool. It then writes the message to the section head, with the reason behind it, ready to copy or email.

It's as much about service as cost. Some of its answers should be "you're thin here".

**Scope:** Red Square Cambridge, front of house and kitchen. Not Luma or Glenorchy.

## How the owner uses it

1. The section heads build the roster in Deputy as normal.
2. Open Roster Check. **Everyone** shows both teams against one wage target.
3. Switch to either section head to see that team day by day, as they would see it.
4. Mark a day busier or quieter if there's something the history doesn't know. It counts for both teams.
5. Tap **Write to…**, untick anything not worth raising, edit the words, then copy or email.
6. They change it in Deputy. Look again after the next update.

Nothing sends by itself. Email opens a draft in the mail app.

## One target, two guides

- The whole-venue wage percentage is the number that counts. Each team has a guide inside it, plus an allowance for leave and trade school, which are real wages but never on a roster.
- The guides are the owner's only. People tend to spend up to a budget once they know it, and split budgets stop teams lending each other a hand.
- The message never mentions wages, budgets or savings. The owner sees a rough dollar value beside it.
- `share_budget` in `roster_teams` can show a team its guide later. It's off.

## How the checks work

**Expected sales.** The last eight normal same weekdays, minus the best and worst, averaged for each half hour. Public holidays are left out. So are days when the sales feed dropped out, because their sales land in one lump.

**What each team is measured on.** Front of house against all sales. Kitchen against food sales. Both teams' cost is shown as a share of all sales.

**Thin or heavy.** Expected sales per staff hour, against limits set for that team from its own history. It has to last an hour or more. Set-up and close-down aren't judged.

**The reason given.** What that stretch asks of each person, against the rest of the same day.

## Rules for suggestions

- If there's an open shift that covers a thin spot, fill that first.
- Move an hour before adding a body.
- Only mention an extra person if the gap is three hours or longer.
- Never suggest cutting a shift under three hours, going under the minimum on the floor, or trimming the closers.
- Never suggest trimming a salaried person. It saves nothing.
- If there's no easy hour to move, say it's a good time for stock, cleaning or training.
- Three suggestions a day at most, and thin spots come first. The same spot on several days becomes one point in the message.

## Who can see what

| | Owner | A section head, if ever given a login |
|---|---|---|
| Own team's shifts, day and week cost | Yes | Yes |
| The other team | Yes | No |
| Both teams against the target | Yes | No |
| Guides | Yes | No, unless switched on |
| Write a message | Yes | No |
| Cost of a single shift | Not on this page | No |

The database enforces this, not the page. If fewer than three people are on, that day's cost is hidden. Someone determined could still work out a rate by moving a shift and comparing totals. That only matters if a section head gets a login.

## What's here

| Piece | File |
|---|---|
| Page. Add `?demo` to the address for made-up data | `roster-check.html` |
| Database: access, forecast, totals, targets | `supabase/roster-check.sql` |
| Pulls rosters from Deputy: last week, this week, next four | `apps-script/sales-feed/deputy-rosters.gs` |
| Refresh button | `apps-script/sales-feed/roster-refresh.gs` |
| Tests | `tests/test-roster-scripts.js`, `tests/test-roster-check.mjs` |

The team names, guides and limits are in a separate settings file that isn't in this repo.

## Install

Steps 1 to 4 and 8 are done. In step 5 the owner's login is still to be made.

**Go or no-go**
1. Find out why the sales and timesheet feeds stopped, and get them running. Suggestions stay off while sales are more than three days old.
2. Add `deputy-rosters.gs` to the Sales Feed project and run `inspectRosters`. It writes nothing. In the log, "Future shifts" shows `draft` (unpublished shifts that came through) and `draftCosted` (how many had a cost). **If either is zero while an unpublished roster is sitting in Deputy, stop.**

**Switch on**

3. Run `pushRosters`. Compare one week with Deputy: shifts, hours, cost.
4. Run `installRosterTrigger`.
5. Apply `supabase/roster-check.sql`, then the private settings file.
6. The owner creates their own login in Supabase, and is added to `app_users` as owner. No other logins are needed.
7. Optional: add `roster-refresh.gs`, deploy it as a web app, and put its address in `CFG.refresh` in the page. The project already has a web page of its own, so check who that's open to first.
8. Merge the branch. Sign in on the phone, check a week, change a shift in Deputy, tap Refresh.

**To undo it:** remove the `pushRosters` trigger and the page. Nothing existing reads the new tables.

## Trial

Four weeks. Keep note of which suggestions were raised, which were taken, and whether service got better or worse. If most aren't worth raising, change the limits or stop.

## Limits to know about

- It leans on the last couple of months, so it runs low when trade is climbing, such as before Christmas.
- Past sales already reflect past staffing. If a team has always been short at noon, the sales show that too.
- **Public holidays can look too cheap.** Deputy had holiday rates on some holidays in its rosters and not others. The page says so when a week has one.
- Deputy doesn't say when breaks fall, so they're spread evenly across each shift.
- It doesn't know who is experienced, who is a junior, or anyone's contracted hours.
- Costs are estimates before super, and won't match a pay run.

## Still to decide

1. Minimum people at open and close for each team. It assumes two for now.
2. Whether the kitchen lead's view should take in the Luma kitchen too.

## Later, if the trial earns it

- Other venues, then logins for section heads.
- Changing shifts from the tool. Deputy may allow it, but it would be drafts only, with a person approving each one.
