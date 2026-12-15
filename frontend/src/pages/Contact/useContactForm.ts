import { useMutation } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useSearchParams } from 'react-router-dom'

import { submitContactForm } from '../../api/contactApi'
import { getApiErrorMessage } from '../../lib/apiError'
import {
  composeContactMessage,
  defaultContactValues,
  contactSchema,
  ENQUIRY_TYPES,
  type ContactFormValues,
} from './contactSchema'
import type { ContactSentDetails } from './ContactSent'

interface UseContactFormResult {
  register: ReturnType<typeof useForm<ContactFormValues>>['register']
  handleSubmit: ReturnType<typeof useForm<ContactFormValues>>['handleSubmit']
  watch: ReturnType<typeof useForm<ContactFormValues>>['watch']
  setValue: ReturnType<typeof useForm<ContactFormValues>>['setValue']
  errors: ReturnType<typeof useForm<ContactFormValues>>['formState']['errors']
  isSubmitting: boolean
  serverError: string | null
  /** Who the message was sent as, once it has gone; null before that and after "send another". */
  sent: ContactSentDetails | null
  sendAnother: () => void
  onSubmit: (values: ContactFormValues) => void
}

export function useContactForm(): UseContactFormResult {
  const [searchParams] = useSearchParams()

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setError,
    setValue,
    formState: { errors },
  } = useForm<ContactFormValues>({
    defaultValues: defaultContactValues,
    mode: 'onBlur',
  })

  useEffect(() => {
    const emailFromQuery = searchParams.get('email')?.trim()
    if (emailFromQuery) {
      setValue('email', emailFromQuery, { shouldDirty: true })
    }
    const servicesFromQuery = searchParams.get('services')?.trim().slice(0, 1000)
    if (servicesFromQuery) {
      setValue('subject', 'Custom project enquiry', { shouldDirty: true })
      setValue('message', `Selected services: ${servicesFromQuery}\n\nProject details:\n`, {
        shouldDirty: true,
      })
    }
    const enquiryFromQuery = searchParams.get('enquiryType')?.trim()
    if (
      enquiryFromQuery &&
      (ENQUIRY_TYPES as readonly string[]).includes(enquiryFromQuery)
    ) {
      setValue('enquiryType', enquiryFromQuery as ContactFormValues['enquiryType'], {
        shouldDirty: true,
      })
    }
  }, [searchParams, setValue])

  const mutation = useMutation({
    mutationFn: submitContactForm,
    onSuccess: () => reset(),
  })

  const onSubmit = (values: ContactFormValues) => {
    const parsed = contactSchema.safeParse(values)
    if (!parsed.success) {
      parsed.error.issues.forEach((issue) => {
        const field = issue.path[0]
        if (typeof field === 'string') {
          setError(field as keyof ContactFormValues, {
            type: 'manual',
            message: issue.message,
          })
        }
      })
      return
    }

    mutation.mutate({
      name: parsed.data.name,
      email: parsed.data.email,
      subject: parsed.data.subject,
      message: composeContactMessage(parsed.data),
      website: parsed.data.website ?? '',
    })
  }

  return {
    register,
    handleSubmit,
    watch,
    setValue,
    errors,
    isSubmitting: mutation.isPending,
    serverError: mutation.isError
      ? getApiErrorMessage(mutation.error, 'Could not send your message. Please try again.')
      : null,
    sent: mutation.isSuccess && mutation.variables
      ? {
          name: mutation.variables.name,
          email: mutation.variables.email,
          subject: mutation.variables.subject,
        }
      : null,
    sendAnother: mutation.reset,
    onSubmit,
  }
}
