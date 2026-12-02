import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { UserModel } from '../models/UserModel.js';
import { prisma } from '../db.js';
import { clearAuthCookie, createAuthToken, setAuthCookie } from '../middleware/auth.js';

const credentialsSchema = z.object({
  email: z.string().email().transform((value) => value.toLowerCase()),
  password: z.string().min(8),
});

const registrationSchema = credentialsSchema.extend({
  name: z.string().trim().min(2).max(100),
  studentId: z.string().trim().min(1).max(50).optional(),
});

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    studentId: user.studentId,
    profileImage: user.profileImage,
  };
}

export async function register(request, response, next) {
  try {
    const input = registrationSchema.parse(request.body);
    const existingUser = await UserModel.findByEmail(input.email);
    if (existingUser) {
      response.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await UserModel.create({
      name: input.name,
      email: input.email,
      passwordHash,
      role: 'STUDENT',
      studentId: input.studentId,
    });
    setAuthCookie(response, createAuthToken(user));
    response.status(201).json({ data: publicUser(user) });
  } catch (error) {
    if (error instanceof z.ZodError) {
      response.status(400).json({ error: 'Invalid registration data', details: error.flatten().fieldErrors });
      return;
    }
    next(error);
  }
}

export async function login(request, response, next) {
  try {
    const input = credentialsSchema.parse(request.body);
    const user = await UserModel.findByEmail(input.email);
    const passwordMatches = user && user.isActive
      ? await bcrypt.compare(input.password, user.passwordHash)
      : false;
    if (!passwordMatches) {
      response.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    setAuthCookie(response, createAuthToken(user));
    response.json({ data: publicUser(user) });
  } catch (error) {
    if (error instanceof z.ZodError) {
      response.status(400).json({ error: 'Invalid login data' });
      return;
    }
    next(error);
  }
}

export function me(request, response) {
  response.json({ data: publicUser(request.user) });
}

export function logout(_request, response) {
  clearAuthCookie(response);
  response.status(204).send();
}

const organizerApplicationSchema = z.object({
  organizationName: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().default(''),
});

export async function applyAsOrganizer(request, response, next) {
  try {
    const input = organizerApplicationSchema.parse(request.body);
    const existing = await prisma.organizerProfile.findUnique({
      where: { userId: request.user.id },
    });
    if (existing?.approvalStatus === 'APPROVED') {
      response.status(409).json({ error: 'Your organizer account is already approved' });
      return;
    }

    const profile = await prisma.organizerProfile.upsert({
      where: { userId: request.user.id },
      create: {
        userId: request.user.id,
        organizationName: input.organizationName,
        description: input.description,
        approvalStatus: 'PENDING',
      },
      update: {
        organizationName: input.organizationName,
        description: input.description,
        approvalStatus: 'PENDING',
      },
    });
    response.status(201).json({ data: profile });
  } catch (error) {
    if (error instanceof z.ZodError) {
      response.status(400).json({ error: 'Invalid organizer application', details: error.flatten().fieldErrors });
      return;
    }
    next(error);
  }
}
