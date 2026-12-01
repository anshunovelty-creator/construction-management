-- Speed as the books grow (2026-12-01): indexes for what pages and read rules look up by and had none for.
-- With today's few hundred rows Postgres still reads whole tables; these pay off as entries run into the thousands.
create index if not exists entry_lines_firm_idx on entry_lines (firm_id);                                                      -- each firm's books
create index if not exists entry_lines_counter_firm_idx on entry_lines (counter_firm_id) where counter_firm_id is not null; -- between our firms
create index if not exists entry_lines_party_idx on entry_lines (party_id) where party_id is not null;                      -- a party's or client's ledger
create index if not exists entries_date_idx on entries (entry_date);                                                          -- day book, months
create index if not exists entries_created_by_idx on entries (created_by);                                                    -- what a supervisor may see
create index if not exists material_use_material_idx on material_use (material_id);                                           -- a material's passbook
create index if not exists stock_in_material_idx on stock_in (material_id);
