-- PF typed as a rupee amount a month per person (owner decision 2026-12-09), replacing the on/off switch. A row with an
-- amount sets the PF from its month on, until set again; rows from before keep their switch (cut at the PF rate or not),
-- so months already worked out stay as they were. The amount is cut by its share of the month's salary
-- (src/lib/wages.ts, pfFor), so a month with no salary cuts nothing.
alter table salary_pf add column amount_paise bigint check (amount_paise >= 0);
