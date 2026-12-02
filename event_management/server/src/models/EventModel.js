import { prisma } from '../db.js';

export class EventModel {
  static eventInclude = {
    category: true,
    organizer: { select: { id: true, name: true } },
    _count: { select: { registrations: { where: { registrationStatus: 'ACTIVE' } } } },
  };

  static async findPublished() {
    return prisma.event.findMany({
      where: { status: 'PUBLISHED', endDate: { gte: new Date() } },
      include: EventModel.eventInclude,
      orderBy: { startDate: 'asc' },
    });
  }

  static async findById(id, include = EventModel.eventInclude) {
    return prisma.event.findUnique({
      where: { id },
      include,
    });
  }

  static async findManagedByUser(user) {
    return prisma.event.findMany({
      where: user.role === 'ADMIN' ? {} : { organizerId: user.id },
      include: EventModel.eventInclude,
      orderBy: { startDate: 'asc' },
    });
  }

  static async create({ organizerId, ...input }) {
    return prisma.event.create({
      data: {
        ...input,
        organizerId,
        category: { connectOrCreate: { where: { name: input.category }, create: { name: input.category } } },
        status: 'DRAFT',
      },
      include: EventModel.eventInclude,
    });
  }

  static async update(id, input) {
    const { category, ...eventData } = input;
    return prisma.event.update({
      where: { id },
      data: {
        ...eventData,
        category: { connectOrCreate: { where: { name: category }, create: { name: category } } },
      },
      include: EventModel.eventInclude,
    });
  }

  static async cancel(id) {
    return prisma.event.update({
      where: { id },
      data: { status: 'CANCELLED' },
      include: EventModel.eventInclude,
    });
  }
}
