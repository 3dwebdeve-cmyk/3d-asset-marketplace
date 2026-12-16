import { useMutation } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useSearchParams } from 'react-router-dom'

import { submitContactForm } from '../../api/contactApi'
import { getApiErrorMessage } from '../../lib/apiError'
import { referenceFilesProblem } from '../CustomProjects/referenceFiles'
import {
  composeContactMessage,
  defaultContactValues,
  contactSchema,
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
  /** Screenshots or documents to send with the message. */
  files: File[]
  filesError: string
  addFiles: (incoming: FileList | null) => void
  removeFile: (index: number) => void
  /** Who the message was sent as, once it has gone; null before that and after "send another". */
  sent: ContactSentDetails | null
  sendAnother: () => void
  onSubmit: (values: ContactFormValues) => void
}

export function useContactForm(): UseContactFormResult {
  const [searchParams] = useSearchParams()
  const [files, setFiles] = useState<File[]>([])
  const [filesError, setFilesError] = useState('')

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
  }, [searchParams, setValue])

  const mutation = useMutation({
    mutationFn: submitContactForm,
    onSuccess: () => {
      reset()
      setFiles([])
      setFilesError('')
    },
  })

  const addFiles = (incoming: FileList | null) => {
    if (!incoming?.length) return
    const next = [...files, ...Array.from(incoming)]
    const problem = referenceFilesProblem(next)
    setFilesError(problem)
    if (!problem) setFiles(next)
  }

  const removeFile = (index: number) => {
    setFiles((current) => current.filter((_, position) => position !== index))
    setFilesError('')
  }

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
      ...(files.length ? { attachments: files } : {}),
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
    files,
    filesError,
    addFiles,
    removeFile,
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
