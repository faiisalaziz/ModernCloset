-- The first version read NEW."orderId" inside a CASE, which PL/pgSQL evaluates even for "Order" rows
-- (they have no such column). Pick the order id with IF instead.
CREATE OR REPLACE FUNCTION order_discount_matches() RETURNS trigger AS $$
DECLARE
  oid TEXT;
  total INTEGER;
  lines INTEGER;
BEGIN
  IF TG_TABLE_NAME = 'Order' THEN
    oid := NEW."id";
  ELSE
    oid := NEW."orderId";
  END IF;
  SELECT "discountTotal" INTO total FROM "Order" WHERE "id" = oid;
  SELECT COALESCE(SUM("discountAmount"), 0) INTO lines FROM "OrderItem" WHERE "orderId" = oid;
  IF total IS NOT NULL AND total <> lines THEN
    RAISE EXCEPTION 'Order % discountTotal % does not equal the sum of its line discounts %', oid, total, lines
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
