import { Router } from 'express';
import {
  downloadCertificate,
  issueCertificates,
  listMyCertificates,
  verifyCertificate,
} from '../controllers/certificateController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const certificateRoutes = Router();
certificateRoutes.get('/certificates/verify/:code', verifyCertificate);
certificateRoutes.get('/users/me/certificates', requireAuth, requireRole('STUDENT'), listMyCertificates);
certificateRoutes.get('/certificates/:id/download', requireAuth, requireRole('STUDENT', 'ADMIN'), downloadCertificate);
certificateRoutes.post('/events/:id/certificates', requireAuth, requireRole('ORGANIZER', 'ADMIN'), issueCertificates);

export default certificateRoutes;
