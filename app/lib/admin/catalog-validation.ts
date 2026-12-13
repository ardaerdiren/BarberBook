export type BarberInput = { name: string; isActive: boolean };
export type BarberPatch = { name?: string; isActive?: boolean };
export type ServiceInput = {
  name: string;
  price: number;
  durationMinutes: number;
  isActive: boolean;
};
export type ServicePatch = Partial<ServiceInput>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFC").trim().replace(/\s+/gu, " ");
  return name.length >= 2 && name.length <= 80 && !/[\u0000-\u001f\u007f]/u.test(name) ? name : null;
}

function validPrice(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 1_000_000;
}

function validDuration(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0 && (value as number) <= 720;
}

export function parseBarberInput(value: unknown): BarberInput | null {
  if (!isRecord(value) || Object.keys(value).some((key) => !["name", "isActive"].includes(key))) return null;
  const name = normalizeName(value.name);
  const isActive = value.isActive === undefined ? true : value.isActive;
  return name && typeof isActive === "boolean" ? { name, isActive } : null;
}

export function parseBarberPatch(value: unknown): BarberPatch | null {
  if (!isRecord(value) || Object.keys(value).length === 0 || Object.keys(value).some((key) => !["name", "isActive"].includes(key))) return null;
  const result: BarberPatch = {};
  if ("name" in value) {
    const name = normalizeName(value.name);
    if (!name) return null;
    result.name = name;
  }
  if ("isActive" in value) {
    if (typeof value.isActive !== "boolean") return null;
    result.isActive = value.isActive;
  }
  return result;
}

export function parseServiceInput(value: unknown): ServiceInput | null {
  if (!isRecord(value) || Object.keys(value).some((key) => !["name", "price", "durationMinutes", "isActive"].includes(key))) return null;
  const name = normalizeName(value.name);
  const isActive = value.isActive === undefined ? true : value.isActive;
  if (!name || !validPrice(value.price) || !validDuration(value.durationMinutes) || typeof isActive !== "boolean") return null;
  return { name, price: value.price, durationMinutes: value.durationMinutes, isActive };
}

export function parseServicePatch(value: unknown): ServicePatch | null {
  if (!isRecord(value) || Object.keys(value).length === 0 || Object.keys(value).some((key) => !["name", "price", "durationMinutes", "isActive"].includes(key))) return null;
  const result: ServicePatch = {};
  if ("name" in value) {
    const name = normalizeName(value.name);
    if (!name) return null;
    result.name = name;
  }
  if ("price" in value) {
    if (!validPrice(value.price)) return null;
    result.price = value.price;
  }
  if ("durationMinutes" in value) {
    if (!validDuration(value.durationMinutes)) return null;
    result.durationMinutes = value.durationMinutes;
  }
  if ("isActive" in value) {
    if (typeof value.isActive !== "boolean") return null;
    result.isActive = value.isActive;
  }
  return result;
}

export function parseServiceIds(value: unknown): string[] | null {
  if (!isRecord(value) || Object.keys(value).length !== 1 || !Array.isArray(value.serviceIds) || value.serviceIds.length > 100) return null;
  const ids = value.serviceIds;
  if (ids.some((id) => typeof id !== "string" || id.length < 1 || id.length > 191)) return null;
  const uniqueIds = [...new Set(ids as string[])];
  return uniqueIds.length === ids.length ? uniqueIds : null;
}

export async function readJsonBody(request: Request, maxBytes = 8 * 1024): Promise<
  { ok: true; value: unknown } | { ok: false; status: 400 | 413 | 415; error: string }
> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") return { ok: false, status: 415, error: "İstek JSON biçiminde olmalıdır." };
  const length = request.headers.get("content-length");
  if (length && Number(length) > maxBytes) return { ok: false, status: 413, error: "İstek boyutu izin verilen sınırı aşıyor." };
  try {
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) return { ok: false, status: 413, error: "İstek boyutu izin verilen sınırı aşıyor." };
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 400, error: "Geçerli bir JSON gövdesi gönderilmelidir." };
  }
}
