const state = globalThis.__adminLoginMockState ??= {
  rows: [],
  nextId: 1,
  transactionTail: Promise.resolve(),
};
const rows = state.rows;

function matches(row, where = {}) {
  if (where.id !== undefined && row.id !== where.id) return false;
  if (where.ipHash !== undefined && row.ipHash !== where.ipHash) return false;
  if (where.usernameHash !== undefined && row.usernameHash !== where.usernameHash) return false;
  if (where.status !== undefined) {
    if (typeof where.status === "string" && row.status !== where.status) return false;
    if (where.status.in && !where.status.in.includes(row.status)) return false;
  }
  if (where.attemptedAt?.gte && row.attemptedAt < where.attemptedAt.gte) return false;
  if (where.attemptedAt?.lt && row.attemptedAt >= where.attemptedAt.lt) return false;
  if (where.OR && !where.OR.some((part) => matches(row, part))) return false;
  return true;
}

const tx = {
  $queryRaw: async () => [],
  adminLoginAttempt: {
    count: async ({ where }) => rows.filter((row) => matches(row, where)).length,
    findFirst: async ({ where, orderBy }) => {
      const found = rows.filter((row) => matches(row, where)).sort((a, b) => a.attemptedAt - b.attemptedAt);
      if (orderBy?.attemptedAt === "desc") found.reverse();
      return found[0] ? { attemptedAt: found[0].attemptedAt } : null;
    },
    create: async ({ data }) => {
      const row = { id: `admin-attempt-${state.nextId++}`, attemptedAt: new Date(), ...data };
      rows.push(row);
      return { id: row.id };
    },
    updateMany: async ({ where, data }) => {
      let count = 0;
      for (const row of rows) {
        if (matches(row, where)) {
          Object.assign(row, data);
          count += 1;
        }
      }
      return { count };
    },
    deleteMany: async ({ where }) => {
      const originalLength = rows.length;
      for (let index = rows.length - 1; index >= 0; index -= 1) {
        if (matches(rows[index], where)) rows.splice(index, 1);
      }
      return { count: originalLength - rows.length };
    },
  },
};

export const prisma = {
  admin: {
    findUnique: async ({ where }) => where.username === "adminarda"
      ? { id: "test-admin-id", username: "adminarda", passwordHash: "test-password-hash" }
      : null,
  },
  $transaction: async (callback) => {
    let release;
    const previous = state.transactionTail;
    state.transactionTail = new Promise((resolve) => { release = resolve; });
    await previous;
    try {
      return await callback(tx);
    } finally {
      release();
    }
  },
};

export function resetAdminLoginPrisma() {
  rows.length = 0;
  state.nextId = 1;
  state.transactionTail = Promise.resolve();
}

export function getAdminLoginAttemptRows() {
  return rows.map((row) => ({ ...row }));
}
