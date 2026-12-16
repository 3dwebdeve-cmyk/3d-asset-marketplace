import { z } from 'zod'

export const CONTACT_TOPICS = [
  'Order or payment',
  'Download problem',
  'Refund request',
  'Complaint',
  'Account or sign-in',
  'Question about a model or plugin',
  'License or bulk purchase',
  'Other',
] as const

export type ContactTopic = (typeof CONTACT_TOPICS)[number]

export const contactSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters.')
    .max(120, 'Name must be at most 120 characters.'),
  email: z.email('Enter a valid email address.'),
  topic: z
    .string()
    .refine(
      (value): value is ContactTopic => (CONTACT_TOPICS as readonly string[]).includes(value),
      'Choose what your message is about.',
    ),
  orderNumber: z.string().trim().max(80, 'Order number must be at most 80 characters.'),
  subject: z
    .string()
    .trim()
    .min(3, 'Subject must be at least 3 characters.')
    .max(200, 'Subject must be at most 200 characters.'),
  message: z
    .string()
    .trim()
    .min(10, 'Message must be at least 10 characters.')
    // The topic and order number lines are added to the message, and the server takes 5000.
    .max(4800, 'Message must be at most 4800 characters.'),
  privacyAccepted: z
    .boolean()
    .refine((value) => value === true, 'Please agree to the Privacy Policy to continue.'),
  website: z.string().optional(),
})

export type ContactFormValues = {
  name: string
  email: string
  topic: ContactTopic | ''
  orderNumber: string
  subject: string
  message: string
  privacyAccepted: boolean
  website?: string
}

export const defaultContactValues: ContactFormValues = {
  name: '',
  email: '',
  topic: '',
  orderNumber: '',
  subject: '',
  message: '',
  privacyAccepted: false,
  website: '',
}

/** The message as the team's email reads it (backend/contact/services.py splits these lines). */
export function composeContactMessage(values: {
  topic: string
  orderNumber: string
  message: string
}): string {
  const orderNumber = values.orderNumber.replace(/\s+/g, ' ').trim()
  return [
    `Topic: ${values.topic}`,
    ...(orderNumber ? [`Order number: ${orderNumber}`] : []),
    '',
    values.message.trim(),
  ].join('\n')
}
