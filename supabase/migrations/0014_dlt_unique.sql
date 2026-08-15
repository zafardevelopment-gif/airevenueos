-- 0014_dlt_unique
--
-- One DLT registration per tenant.
--
-- A tenant registers with TRAI once per operator relationship, but for MVP
-- (single-operator, single-registration flow per the setup guide) one row per
-- tenant is the correct model — this constraint is what makes "submit again"
-- an update rather than an accumulating duplicate, and is what the
-- compliance action's upsert relies on.

alter table dlt_registrations
  add constraint dlt_registrations_tenant_unique unique (tenant_id);
