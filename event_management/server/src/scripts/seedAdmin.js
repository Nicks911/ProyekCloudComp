import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { loadRuntimeSecrets } from '../config/gcpSecrets.js';
import { db, getDbMode } from '../db/index.js';
import { normalizeKey } from '../db/helpers.js';
import { UserModel } from '../models/UserModel.js';

const DEFAULT_CATEGORIES = [
  { name: 'Technology', description: 'Workshops, hackathons, and tech talks' },
  { name: 'Academic', description: 'Seminars, lectures, and study groups' },
  { name: 'Arts', description: 'Exhibitions, performances, and creative events' },
  { name: 'Sports', description: 'Tournaments, fitness sessions, and intramurals' },
  { name: 'Career', description: 'Career fairs, resume clinics, and networking' },
  { name: 'Social', description: 'Club socials, mixers, and campus festivals' },
];

async function seed() {
  await loadRuntimeSecrets();
  console.log(`Seeding database [mode=${getDbMode()}, project=${process.env.GOOGLE_CLOUD_PROJECT?.trim() || 'none'}]...`);

  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || '';
  const adminName = (process.env.ADMIN_NAME || 'Campus Admin').trim();

  for (const category of DEFAULT_CATEGORIES) {
    const id = normalizeKey(category.name);
    await db.collection('categories').doc(id).set(
      { name: category.name, description: category.description, updatedAt: new Date() },
      { merge: true },
    );
  }
  console.log(`Seeded ${DEFAULT_CATEGORIES.length} default event categories.`);

  if (!adminEmail || !adminPassword) {
    console.log('ADMIN_EMAIL / ADMIN_PASSWORD not set; skipped admin user bootstrap.');
    return;
  }
  if (adminPassword.length < 8) {
    throw new Error('ADMIN_PASSWORD must be at least 8 characters.');
  }

  const existing = await UserModel.findByEmail(adminEmail);
  if (existing) {
    await db.collection('users').doc(existing.id).update({
      role: 'ADMIN',
      isActive: true,
      updatedAt: new Date(),
    });
    console.log(`Updated existing user ${adminEmail} to ADMIN role.`);
    return;
  }

  const passwordHash = await bcrypt.hash(adminPassword, 12);
  const created = await UserModel.create({
    name: adminName,
    email: adminEmail,
    passwordHash,
    role: 'ADMIN',
  });
  console.log(`Bootstrapped initial ADMIN account (${created.email}, id=${created.id}).`);
}

seed()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (typeof db.terminate === 'function') {
      await db.terminate().catch(() => {});
    }
  });
