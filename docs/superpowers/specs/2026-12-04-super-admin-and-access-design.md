# Super-admin and access per person: design

Status: approved 2026-12-04. Stage 1 built (super-admin, Delete, Change and move firm, Recycle bin); Stages 2 and 3 to come.

## Why

A wrong entry cannot be put right easily today. Example: the client added a party bill under the wrong firm. Entries can be cancelled already (an entry's page → "Cancel this entry"), but the box is folded away, any owner or office login can use it, and moving a bill to the other firm takes three separate steps. The owner also wants to decide, person by person, what each login can see and what it can change.

## Owner decisions (2026-12-04)

1. The **super-admin is a separate login**, above the owner. It is not the client's owner login.
2. **Only the super-admin can cancel, change or delete.** Owner and office lose the Cancel box.
3. **Ticks for each feature**, for each person: no access, **View** (can only look), or **Change** (can also add and alter).

## What exists today (starting point)

- Four fixed roles in `profiles.role` (`app_role`: owner, office, supervisor, labour). Access is written as role checks: about 96 `app_my_role()` uses in the database read rules and about 90 `profile.role` / `requireProfile(...roles)` checks in the app.
- Admin → Users (`/users`) lets the owner create logins and set their role (`createUser`, `updateUser`).
- Ledger entries are never deleted. Cancelling posts the exact opposite on the **original's date** (`app_reverse_entry` → `reverse_entry`), so the pair nets to nothing in any period. The permission check sits in one place, `app_assert_can_cancel`: today the owner can cancel anything, even in a closed month, and others only unverified entries (their own, or any for office) outside closed months. An entry ticked in Match with bank is refused by a trigger. Cancel-and-post-a-new-one in one step already exists in the database (`app_replace_entry`, which also checks the new entry with `app_assert_can_post`), but today only Money not yet known → Sort it out uses it.
- The Day book already hides a cancelled entry and its opposite behind a chip (`?cancelled=1`).
- Setup records go to the Recycle bin when deleted (owner only: `app_bin_delete`, `app_bin_restore`).
- A firm scope (which firms an office login works in) and a site scope (`user_sites`, a supervisor's sites) limit what rows each person sees.

## Part 1: super-admin

- **A flag, not a new role:** `profiles.is_superadmin boolean` on a login whose role is `owner`. Every existing owner check (about 53 read rules, `balance_totals`, the firm switcher, owner-only pages) then lets the super-admin through untouched. A new `app_role` value would fail all of them, which would pull Stage 2's whole rewrite into Stage 1. Only the things listed below check the flag. In Stage 2, `app_can` returns true for it.
- More than one super-admin is allowed, but the last active one can never be switched off or lose the flag (the same guard the owner has today in `updateUser`). The first is made once by script on live.
- **Used by the admin only to delete and remove** (owner decision 2026-12-04). The client's owner login keeps everything else it does today: creating logins, opening balances, closing a month, all pages.
- **Only the super-admin may do these:**
  - Cancel an entry (`app_assert_can_cancel` checks the flag; everyone else, owner included, is refused).
  - Change an entry (see Part 2).
  - Delete a record to the Recycle bin, restore it, empty the bin, and Clear demo data.
  - Set people's ticks (Stage 2), alongside the owner, who can also set them.
- Every action is written in the change log under the super-admin's own name, as now.

## Part 2: fixing a wrong entry (super-admin)

On an entry's page, and in a ⋯ menu on each ledger, bankbook and day book row:

- **Delete (owner decision 2026-12-04: called Delete on screen, cancel-and-hide underneath):** a pop-up that shows what will go (firm, party, amount, GST, TDS, bank or cash), asks for a reason, and asks for the entry's number to be typed before the Delete button works. It saves through `app_reverse_entry`. From that moment the entry counts nowhere: the GST and TDS records only take live entries (`gst_rows`, `tds_rows`: `status in ('verified','unverified')`), and balances add the entry and its opposite to nothing. It also disappears from every list (below). Only the change log and a super-admin **Deleted entries** list (who, when, why, with Show) keep it.
- **Change (Stage 1: party and client bills, payments and receipts only):** the entry's own form, already filled in. Any field can be altered, including the **firm**. Saving cancels the old entry and posts the new one in one step (`app_replace_entry`), with a reason. The two entries are linked ("Replaced by …" / "Replaces …"). Moving a bill to the other firm is just Change → pick the firm → Save; the new entry gets the right firm's next bill number. Other entries get Cancel only for now: salary and labour payments (`app_pay`, whose `salary_money`, `labour_money`, `other_cost` and `machine_services` rows point at the entry), entries between our firms (`firm_bill`, `firm_transfer`, with mirrored dues in two firms) and bankbook entries. Change for those comes in Stage 3.
- **Deleted entries are hidden** from ledgers, statements, PDFs, the bankbook and every list, together with their opposite entry, as the Day book already does for cancelled ones. The opposite entry has the original's date, so the pair always falls in the same period and hiding both leaves every balance as it is. Only the super-admin sees them again, on the Deleted entries list.
- **Blocks:** like the owner today, the super-admin can cancel inside a closed month (the reason is recorded). An entry ticked in Match with bank is still refused; the pop-up says so and offers Untick in the same step.

Ledger entries are never erased from the database. That stays the rule (see "Not doing").

## Part 3: ticks for each person

### The list of features

One row per feature, grouped like the menu. Each row is set to **None / View / Change** for each person.

| Group | Features |
|---|---|
| Home | Home, Dashboard |
| Money | Parties, Clients, Day book, Bankbook (Pay, Receive, Withdraw, Deposit, Bank to bank), Bank and cash opening balances, Party and client opening balances, Borrowed money, Personal expenses, Bank charges, GST record, TDS record, Our other firms, Match with bank, Count cash, Close a month |
| Sites | Daily report, Stock, Assets, Rentals |
| Other business | Labour payment, Labour supplied, AJAX machines |
| Salary | Staff, Operators, Skill, Pay salaries |
| Admin | Setup (each list: firms, sites, parties, materials, units, works, GST rates, TDS rates, PF rates, workers and staff, bank accounts), History (change log) |

Users and the Recycle bin are not ticks: only the super-admin has them.

- **View:** the page opens and shows its figures, but no Add, Pay, Save or Change buttons, and the database refuses any write.
- **Change:** View, plus adding and altering (saving the daily report, paying, typing salary months, changing Setup records). Cancelling and deleting still belong to the super-admin only.

### Scope stays as it is

Ticks say *what* a person can do. *Where* stays as today: the firms an office person works in, and the sites given to a supervisor (`user_sites`). The Access page shows both next to the ticks.

### Roles become templates

The four roles stay as quick-fill buttons on the Access page: picking "Office" ticks what an office login can do today, and the super-admin then adjusts. On the day this goes live, every existing person gets exactly the ticks their role gives them now, so nobody's screen changes until the super-admin changes their ticks. `profiles.role` stays only to say who is the super-admin and which template a person started from.

### How it is enforced

- A table `user_access (user_id, feature, level)` where level is `view` or `change`. A missing row means no access. The feature names are a fixed list, checked in the database.
- One database function `app_can(feature, level)`. It is true for a super-admin; otherwise it reads the person's row. Every read rule and every saving function uses it in place of role checks, written the fast way (`(select app_can('bankbook','view'))`, once per query, as in `20261201100000_rls_once_per_query.sql`).
- In the app, one `can(feature, level)` helper decides the menu, the pages (`requireAccess` in place of `requireProfile(...roles)`) and which buttons show. The database is the real guard; the app only hides what would be refused.
- Proof before live: with the migration applied to a copy of live, every money view and table gives identical rows for each existing login (md5 per view, as checked on 2026-12-01), plus tests that a View-only person can read but not write each feature.

### The Access page

Admin → Users → a person → **Access**: the features grouped as above, with None / View / Change for each row, a None / View / Change for the whole group, the template buttons, and the firm and site boxes. Saving asks for confirmation and lists what changes ("Bankbook: View → Change"). It refreshes that person's open pages (the live refresh already does this).

## Order of work

1. **Stage 1 (fixes today's problem):** the super-admin role and login; cancel, change and delete for the super-admin only; the Cancel and Change pop-ups (with Change able to move the firm); cancelled entries hidden by default.
2. **Stage 2:** `user_access`, `app_can`, and rewriting the read rules and saving functions from role checks to ticks, proved with the same rows for every login; then the Access page.
3. **Stage 3:** Change and Delete for records that are not ledger entries (daily report lines, stock arrivals, material used, typed salary and labour months, machine services), super-admin only, through the Recycle bin.

## Not doing

- **A "request a cancel" flow** for office staff to ask the super-admin. Add it if the super-admin finds they are asked often.

## Decided (2026-12-04)

1. Delete on screen, cancel-and-hide underneath, with typed confirmation. Rows are never erased from the ledger tables (they are append-only by design), since erasing could silently break balances, bank matching and closed months.
2. The super-admin is a flag (`profiles.is_superadmin`) on an owner-level login, used by the admin only to delete and remove: entries (Delete, Change) and records (Recycle bin delete, restore, empty, Clear demo data). The owner loses only those.
3. The owner login keeps creating logins, opening balances and closing months.
4. Typed lines (part of Stage 3, brought forward): whoever typed an unpaid line may remove it on the day they typed it; any other line, and any paid line, only the super-admin. Removed lines go to the Recycle bin. One database function decides (`app_remove_line`); direct deletes are closed by restrictive policies.
5. A labour worker's delete stays super-admin only.
6. Change asks a reason and the entry's number typed, like Delete.
7. A ⋯ menu per row on the ledger statement, an account's bankbook and the Day book (super-admin): Open, Change, and Delete in a pop-up that lists what will go.
8. Deleting an entry ticked in Match with bank unticks it in the same step (`app_untick_and_delete`).

## Open questions

1. Stage 2: may the owner set people's ticks, or only the super-admin? (Written above as both.)
