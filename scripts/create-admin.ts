import "dotenv/config";
import { prisma } from "../app/lib/prisma";
import { hashPassword } from "../app/lib/auth/password";

function normalizeUsername(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase();
}

function validateUsername(username: string): void {
  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) {
    throw new Error(
      "ADMIN_USERNAME 3–32 karakter olmalı; küçük harf, rakam, nokta, tire ve alt çizgi kullanın.",
    );
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

async function createAdmin(): Promise<void> {
  const rawUsername = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;

  if (!rawUsername?.trim() || !password) {
    throw new Error("ADMIN_USERNAME ve ADMIN_PASSWORD ortam değişkenlerini sağlayın.");
  }

  const username = normalizeUsername(rawUsername);
  validateUsername(username);

  if (Array.from(password).length < 12 || Buffer.byteLength(password, "utf8") > 1024) {
    throw new Error("ADMIN_PASSWORD en az 12 karakter olmalı ve 1024 baytı aşmamalı.");
  }

  const existingAdmin = await prisma.admin.findUnique({
    where: { username },
    select: { id: true },
  });

  if (existingAdmin) {
    throw new Error(`'${username}' kullanıcı adıyla bir admin zaten mevcut.`);
  }

  const passwordHash = await hashPassword(password);

  try {
    await prisma.admin.create({
      data: { username, passwordHash },
      select: { id: true },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new Error(`'${username}' kullanıcı adıyla bir admin zaten mevcut.`);
    }

    throw new Error("Admin hesabı oluşturulamadı; DATABASE_URL ve veritabanı erişimini kontrol edin.");
  }

  console.info(`Admin hesabı başarıyla oluşturuldu: ${username}`);
}

createAdmin()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Admin hesabı oluşturulamadı.");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
