import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

// Prisma CLI config (migrate, studio, generate, seed).
// Migrations use Neon's direct connection; the app itself uses the pooled DATABASE_URL.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed.ts' },
  datasource: { url: env('DIRECT_URL') },
});
