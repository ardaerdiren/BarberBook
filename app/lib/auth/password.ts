import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const SCRYPT_COST = 2 ** 17;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELIZATION = 1;
const SCRYPT_MAX_MEMORY = 256 * 1024 * 1024;
const SALT_BYTES = 16;
const KEY_BYTES = 64;
const HASH_VERSION = "scrypt$v=1";

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      KEY_BYTES,
      {
        N: SCRYPT_COST,
        r: SCRYPT_BLOCK_SIZE,
        p: SCRYPT_PARALLELIZATION,
        maxmem: SCRYPT_MAX_MEMORY,
      },
      (error, derivedKey) => {
        if (error) {
          reject(error);
          return;
        }

        resolve(Buffer.from(derivedKey));
      },
    );
  });
}

function isPasswordValid(password: string): boolean {
  if (typeof password !== "string") {
    return false;
  }

  const characterCount = Array.from(password).length;
  const byteCount = Buffer.byteLength(password, "utf8");

  return characterCount >= 12 && byteCount <= 1024;
}

export async function hashPassword(password: string): Promise<string> {
  if (!isPasswordValid(password)) {
    throw new Error("Şifre en az 12 karakter olmalı ve 1024 baytı aşmamalı.");
  }

  const salt = randomBytes(SALT_BYTES);
  const derivedKey = await deriveKey(password, salt);

  return [
    HASH_VERSION,
    `N=${SCRYPT_COST},r=${SCRYPT_BLOCK_SIZE},p=${SCRYPT_PARALLELIZATION}`,
    salt.toString("base64url"),
    derivedKey.toString("base64url"),
  ].join("$");
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  if (
    typeof password !== "string" ||
    typeof storedHash !== "string" ||
    !isPasswordValid(password)
  ) {
    return false;
  }

  const parts = storedHash.split("$");

  if (parts.length !== 5 || `${parts[0]}$${parts[1]}` !== HASH_VERSION) {
    return false;
  }

  const expectedParameters =
    `N=${SCRYPT_COST},r=${SCRYPT_BLOCK_SIZE},p=${SCRYPT_PARALLELIZATION}`;

  if (parts[2] !== expectedParameters) {
    return false;
  }

  const saltEncoded = parts[3];
  const keyEncoded = parts[4];

  if (!/^[A-Za-z0-9_-]+$/.test(saltEncoded) || !/^[A-Za-z0-9_-]+$/.test(keyEncoded)) {
    return false;
  }

  const salt = Buffer.from(saltEncoded, "base64url");
  const expectedKey = Buffer.from(keyEncoded, "base64url");

  if (
    salt.length !== SALT_BYTES ||
    expectedKey.length !== KEY_BYTES ||
    salt.toString("base64url") !== saltEncoded ||
    expectedKey.toString("base64url") !== keyEncoded
  ) {
    return false;
  }

  const actualKey = await deriveKey(password, salt);
  return timingSafeEqual(actualKey, expectedKey);
}
