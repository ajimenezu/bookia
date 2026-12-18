-- Shop.slug is declared @unique in schema.prisma but production never got the index.
-- Verified 2026-12-18: no duplicate or null slugs, so this is safe to apply.
CREATE UNIQUE INDEX "Shop_slug_key" ON "Shop"("slug");
