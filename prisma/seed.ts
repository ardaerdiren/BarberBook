import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { barbers, seedCatalog, services } from "./seed-catalog";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL tanımlı değil. Seed için PostgreSQL bağlantısı gerekli.");
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

async function main() {
  await prisma.$transaction(async (tx) => {
    await seedCatalog(tx);
  });

  console.log(`Seed tamamlandı: ${barbers.length} berber ve ${services.length} hizmet hazır.`);
}

main()
  .catch((error: unknown) => {
    console.error("Seed işlemi başarısız oldu:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
