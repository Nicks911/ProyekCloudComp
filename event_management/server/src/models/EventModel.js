import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export class EventModel {
  static async findPublished() {
    return prisma.event.findMany({
      where: { status: 'PUBLISHED' },
      include: { category: true, organizer: { select: { id: true, name: true } } },
      orderBy: { startDate: 'asc' },
    });
  }

  static async findById(id) {
    return prisma.event.findUnique({
      where: { id },
      include: { category: true, organizer: { select: { id: true, name: true } } },
    });
  }
}
