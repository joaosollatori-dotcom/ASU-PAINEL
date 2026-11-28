SET LOCAL search_path TO asu;

CREATE INDEX profile_permissions_permission_idx ON profile_permissions(permission);
CREATE INDEX stock_movements_unit_item_idx ON stock_movements(unit, item);
CREATE INDEX user_access_profile_idx ON user_access(profile);
