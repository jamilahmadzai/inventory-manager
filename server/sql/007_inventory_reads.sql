-- Changed products, daily sales and request cleanup use different access paths.
CREATE INDEX products_changed ON products (changed_revision DESC);
CREATE INDEX product_sales ON movements (product_id) INCLUDE (recorded,request_id,delta,total_cents)
  WHERE kind='sell';
CREATE INDEX pending_expiry ON pending_changes (created_at);

-- Membership is constant within one statement. Check it once instead of once per row.
ALTER POLICY active_inventory ON products USING ((SELECT trial_role()) IS NOT NULL);
ALTER POLICY active_history ON movements USING ((SELECT trial_role()) IS NOT NULL);
