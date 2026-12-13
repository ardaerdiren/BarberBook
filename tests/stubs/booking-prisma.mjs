let createdAppointment = null;

const tx = {
  $queryRaw: async () => [],
  bookingSetting: { findUnique: async () => ({ onlineBookingEnabled: true }) },
  appointment: {
    count: async () => 0,
    findMany: async () => [],
    findFirst: async () => null,
    create: async ({ data }) => {
      createdAppointment = { id: "test-appointment-id", status: "BOOKED", ...data };
      return createdAppointment;
    },
  },
  barber: { findFirst: async () => ({ id: "test-barber-id", name: "Test Berber" }) },
  service: { findFirst: async () => ({ id: "test-service-id", name: "Test Hizmet", durationMinutes: 30, price: 700 }) },
  barberService: { findUnique: async () => ({ barberId: "test-barber-id" }) },
  customer: { upsert: async () => ({ id: "test-customer-id" }) },
};

export const prisma = {
  $transaction: async (callback) => callback(tx),
};

export function getCreatedAppointment() {
  return createdAppointment;
}

export function resetBookingPrisma() {
  createdAppointment = null;
}
