import "dotenv/config";
import { prisma } from "../app/lib/prisma";
import { hashPassword } from "../app/lib/auth/password";

const targetUsername = "adminarda";

class SafeResetError extends Error {}

function readHiddenInput(prompt: string): Promise<string> {
  const input = process.stdin;

  if (!input.isTTY || typeof input.setRawMode !== "function") {
    throw new SafeResetError("Şifreyi gizli almak için etkileşimli bir terminal açıp komutu orada çalıştırın.");
  }

  return new Promise((resolve, reject) => {
    let value = "";
    let finished = false;

    const cleanup = () => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write("\n");
    };

    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      cleanup();
      if (error) reject(error);
      else resolve(value);
    };

    const onData = (chunk: string) => {
      for (const character of chunk) {
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }

        if (character === "\u0003") {
          finish(new SafeResetError("İşlem iptal edildi."));
          return;
        }

        if (character === "\u007f" || character === "\b") {
          value = Array.from(value).slice(0, -1).join("");
          continue;
        }

        if (/[\u0000-\u001f]/u.test(character)) {
          finish(new SafeResetError("Desteklenmeyen kontrol tuşu. İşlemi yeniden başlatın."));
          return;
        }

        value += character;
      }
    };

    process.stdout.write(prompt);
    input.setEncoding("utf8");
    input.setRawMode(true);
    input.on("data", onData);
    input.resume();
  });
}

async function resetAdminPassword(): Promise<void> {
  if (process.argv.length > 2) {
    throw new SafeResetError("Yeni şifre komut satırı argümanı olarak verilmemeli; terminal istemini kullanın.");
  }

  const password = await readHiddenInput("Yeni admin şifresi: ");
  const confirmation = await readHiddenInput("Yeni şifreyi tekrar girin: ");

  if (password !== confirmation) {
    throw new SafeResetError("Şifreler eşleşmiyor. Hiçbir değişiklik yapılmadı.");
  }

  const passwordHash = await hashPassword(password);

  const revokedSessionCount = await prisma.$transaction(async (tx) => {
    const admin = await tx.admin.findUnique({
      where: { username: targetUsername },
      select: { id: true },
    });

    if (!admin) {
      throw new SafeResetError(`'${targetUsername}' admin hesabı bulunamadı. Hiçbir değişiklik yapılmadı.`);
    }

    await tx.admin.update({
      where: { id: admin.id },
      data: { passwordHash },
      select: { id: true },
    });

    const revokedSessions = await tx.adminSession.deleteMany({
      where: { adminId: admin.id },
    });

    return revokedSessions.count;
  });

  console.info(`'${targetUsername}' admin hesabının şifresi güncellendi; ${revokedSessionCount} oturum iptal edildi.`);
}

resetAdminPassword()
  .catch((error: unknown) => {
    if (error instanceof SafeResetError) {
      console.error(error.message);
    } else {
      console.error("Admin şifresi güncellenemedi. Veritabanı bağlantısını kontrol edin.");
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
