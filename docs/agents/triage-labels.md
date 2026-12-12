# Triage labels

Skill role names map to Linear statuses and open questions, never to Linear labels:

| Role | In Linear | Meaning |
| --- | --- | --- |
| `needs-triage` | Status `Triage` | The issue still has to be sharpened |
| `needs-info` | Status `Triage`, plus a comment naming the missing information; when only Eric can answer, an open Helm item or T3 question instead of the comment | Waiting on Eric or the reporter |
| `ready-for-agent` | Status `Todo` | Sharp, testable acceptance criteria and a blast radius; an agent can pick it up |
| `ready-for-human` | An open Helm item or T3 question linked to the issue; the status stays where the work is | Eric must do or decide something |
| `wontfix` | Status `Canceled`, with a comment saying why | Will not be actioned |
