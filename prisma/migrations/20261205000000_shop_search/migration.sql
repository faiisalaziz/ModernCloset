-- Shop search: trigram matching so typos ("jaket") still find products ("Jacket").
-- pg_trgm ships with PostgreSQL and is available on Neon.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateIndex
CREATE INDEX "Product_name_trgm_idx" ON "Product" USING GIN ("name" gin_trgm_ops);
