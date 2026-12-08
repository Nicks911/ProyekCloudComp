import { randomUUID } from 'node:crypto';
import { db } from '../db/index.js';
import { docToObject, getMapByIds, normalizeKey, toIso } from '../db/helpers.js';
import { httpError } from '../utils/httpError.js';

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    studentId: user.studentId ?? null,
    profileImage: user.profileImage ?? null,
    isActive: user.isActive !== false,
    createdAt: toIso(user.createdAt),
    updatedAt: toIso(user.updatedAt),
  };
}

export class UserModel {
  static sanitize = sanitizeUser;

  static async findByEmail(email) {
    const normalizedEmail = email.trim().toLowerCase();
    const lockSnap = await db.collection('userEmails').doc(normalizedEmail).get();
    if (lockSnap.exists) {
      const userSnap = await db.collection('users').doc(lockSnap.data().userId).get();
      return docToObject(userSnap);
    }

    const querySnap = await db.collection('users')
      .where('email', '==', normalizedEmail)
      .limit(1)
      .get();
    return querySnap.empty ? null : docToObject(querySnap.docs[0]);
  }

  static async findById(id) {
    if (!id) return null;
    const snap = await db.collection('users').doc(id).get();
    return sanitizeUser(docToObject(snap));
  }

  static async create({ name, email, passwordHash, role = 'STUDENT', studentId = null }) {
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedStudentId = studentId ? studentId.trim() : null;
    const userId = randomUUID();
    const now = new Date();

    const userRecord = {
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role,
      studentId: normalizedStudentId,
      profileImage: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    await db.runTransaction(async (transaction) => {
      const emailLockRef = db.collection('userEmails').doc(normalizedEmail);
      const emailLockSnap = await transaction.get(emailLockRef);
      if (emailLockSnap.exists) {
        throw httpError(409, 'An account with this email already exists');
      }

      let studentLockRef = null;
      if (normalizedStudentId) {
        studentLockRef = db.collection('userStudentIds').doc(normalizeKey(normalizedStudentId));
        const studentLockSnap = await transaction.get(studentLockRef);
        if (studentLockSnap.exists) {
          throw httpError(409, 'An account with this student ID already exists');
        }
      }

      const userRef = db.collection('users').doc(userId);
      transaction.create(userRef, userRecord);
      transaction.create(emailLockRef, { userId, email: normalizedEmail, createdAt: now });
      if (studentLockRef) {
        transaction.create(studentLockRef, { userId, studentId: normalizedStudentId, createdAt: now });
      }
    });

    return sanitizeUser({ id: userId, ...userRecord });
  }

  static async listAllWithProfiles() {
    const snapshot = await db.collection('users').orderBy('createdAt', 'desc').get();
    const users = snapshot.docs.map(docToObject);
    const profilesMap = await getMapByIds('organizerProfiles', users.map((u) => u.id));

    return users.map((user) => {
      const profile = profilesMap.get(user.id);
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        isActive: user.isActive !== false,
        createdAt: toIso(user.createdAt),
        organizerProfile: profile
          ? { organizationName: profile.organizationName, approvalStatus: profile.approvalStatus }
          : null,
      };
    });
  }
}
