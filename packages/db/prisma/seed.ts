import { SOURCES } from '@devbrief/sources';
import { prisma } from '../src/index.js';

async function main() {
  for (const s of SOURCES) {
    await prisma.source.upsert({
      where: { slug: s.id },
      update: {
        slug: s.id,
        name: s.name,
        type: s.type,
        url: s.url,
        categories: s.categories,
        trust_level: s.trustLevel,
        weight: s.weight,
        enabled: s.enabled,
      },
      create: {
        slug: s.id,
        name: s.name,
        type: s.type,
        url: s.url,
        categories: s.categories,
        trust_level: s.trustLevel,
        weight: s.weight,
        enabled: s.enabled,
      },
    });
  }
  const count = await prisma.source.count();
  console.log(`[seed] upserted ${SOURCES.length} sources; source table now has ${count} rows`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
