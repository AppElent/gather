---
name: household-calendar
description: Use when the user asks about dates, "today", "this week" or "next Tuesday" in Gather, or wants to see what is on a Group's calendar.
metadata:
  version: "1"
  access: read
---

# Household calendar

Gather's dates are the Group's own calendar days, not UTC.

## Resolve "now"

1. Call `get_current_user` for `serverTime` (UTC) and `list_groups` for the
   Group's `timeZone`.
2. Convert `serverTime` to that time zone to get today's date. Without a
   `timeZone`, use the user's own zone if you know it, else UTC.
3. Count "tomorrow", "next Tuesday" and "this weekend" from that date. A week
   runs Monday to Sunday.

## Formats

- Days are `YYYY-MM-DD`.
- Times are local `HH:MM`, 24-hour, in the Group's time zone. Never send UTC
  times or offsets.

## Read the calendar

- To show the user a week, call `show_week_agenda` with any day of that week
  as `weekStart`. It shows every calendar of the Group, Monday to Sunday, in
  hosts with views, and the same data as JSON elsewhere.
- For a list or a search, call `list_calendars`, then `list_events` with
  `from` and `to`, the first day not included (at most 31 days apart).
- A repeating event appears once per occurrence, with its `occurrenceDate`.
- A calendar subscribed from an iCal link is read-only: its events change only
  in their source.
