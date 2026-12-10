-- Phase 1 permissions for the built-in roles of organizations that already exist.
-- New organizations get them from src/server/authz/system-roles.ts at provisioning; this keeps both in step.
INSERT INTO role_permission (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
FROM role r
JOIN (VALUES
  ('super_admin','business.setup'),('super_admin','accounting.policy.manage'),('super_admin','coa.read'),('super_admin','coa.manage'),
  ('super_admin','cashbank.manage'),('super_admin','voucher.read'),('super_admin','voucher.create'),('super_admin','voucher.approve'),
  ('super_admin','voucher.post'),('super_admin','voucher.reverse'),('super_admin','period.manage'),('super_admin','import.run'),
  ('super_admin','import.approve'),('super_admin','reports.finance.read'),
  ('owner','business.setup'),('owner','accounting.policy.manage'),('owner','coa.read'),('owner','coa.manage'),
  ('owner','cashbank.manage'),('owner','voucher.read'),('owner','voucher.create'),('owner','voucher.approve'),
  ('owner','voucher.post'),('owner','voucher.reverse'),('owner','period.manage'),('owner','import.run'),
  ('owner','import.approve'),('owner','reports.finance.read'),
  ('accountant','coa.read'),('accountant','coa.manage'),('accountant','cashbank.manage'),('accountant','voucher.read'),
  ('accountant','voucher.create'),('accountant','voucher.approve'),('accountant','voucher.post'),('accountant','voucher.reverse'),
  ('accountant','period.manage'),('accountant','import.run'),('accountant','reports.finance.read'),
  ('data_entry','voucher.read'),('data_entry','voucher.create')
) AS p(role_key, permission) ON p.role_key = r.key
WHERE r.is_system
ON CONFLICT DO NOTHING;
