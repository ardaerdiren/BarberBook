import type { Prisma } from "../generated/prisma/client";

export const barbers = [
  { id: "seed-barber-1", name: "Berber 1" },
  { id: "seed-barber-2", name: "Berber 2" },
  { id: "seed-barber-3", name: "Berber 3" },
];

export const services = [
  { id: "seed-service-haircut", name: "Saç Kesimi", durationMinutes: 30, price: 700 },
  { id: "seed-service-beard", name: "Sakal Kesimi", durationMinutes: 20, price: 200 },
  { id: "seed-service-care", name: "Bakım", durationMinutes: 10, price: 300 },
  { id: "seed-service-haircut-beard", name: "Saç + Sakal", durationMinutes: 60, price: 900 },
  { id: "seed-service-complete-care", name: "Saç + Sakal + Bakım", durationMinutes: 80, price: 1000 },
];

type AssignmentWriter = Pick<Prisma.TransactionClient, "barberService">;
type CatalogWriter = Pick<Prisma.TransactionClient, "barber" | "service" | "barberService">;

export async function seedBarberServiceAssignments(
  tx: AssignmentWriter,
  barberRecords: typeof barbers = barbers,
  serviceRecords: typeof services = services,
) {
  return tx.barberService.createMany({
    data: barberRecords.flatMap(({ id: barberId }) =>
      serviceRecords.map(({ id: serviceId }) => ({ barberId, serviceId })),
    ),
    skipDuplicates: true,
  });
}

export async function seedCatalog(tx: CatalogWriter) {
  for (const { id, name } of barbers) {
    await tx.barber.upsert({ where: { id }, update: {}, create: { id, name } });
  }
  for (const { id, ...data } of services) {
    await tx.service.upsert({ where: { id }, update: {}, create: { id, ...data } });
  }
  await seedBarberServiceAssignments(tx);
}
