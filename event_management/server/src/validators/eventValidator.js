import { z } from 'zod';

const dateField = z.string().datetime({ offset: true });

export const eventInputSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(10).max(5000),
  category: z.string().trim().min(2).max(80),
  location: z.string().trim().min(2).max(200),
  startDate: dateField,
  endDate: dateField,
  registrationDeadline: dateField,
  capacity: z.coerce.number().int().min(1).max(100000),
  price: z.coerce.number().finite().min(0).max(1000000).default(0),
  posterUrl: z.string().url().max(2048).optional().or(z.literal('')),
}).superRefine((input, context) => {
  const startDate = new Date(input.startDate);
  const endDate = new Date(input.endDate);
  const registrationDeadline = new Date(input.registrationDeadline);

  if (endDate <= startDate) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['endDate'], message: 'End date must be later than start date' });
  }
  if (registrationDeadline > startDate) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['registrationDeadline'], message: 'Registration deadline must be on or before the start date' });
  }
});
