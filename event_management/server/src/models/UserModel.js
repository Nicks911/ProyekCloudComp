import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export class UserModel {
  static async findByEmail(email) {
    return prisma.user.findUnique({ where: { email } });
  }

  static async findById(id) {
    return prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        studentId: true,
        profileImage: true,
        isActive: true,
      },
    });
  }

  static async create({ name, email, passwordHash, role, studentId }) {
    return prisma.user.create({
      data: { name, email, passwordHash, role, studentId },
    });
  }
}
