/**
 * Reference files sent with a project enquiry. The backend checks the same rules
 * (backend/contact/serializers.py and attachment_checks.py), so keep the two in step.
 */
export const REFERENCE_FILE_ACCEPT = '.png,.jpg,.jpeg,.webp,.gif,.pdf,.zip,.obj,.fbx,.glb,.gltf,.blend,.stl,.step,.stp,.iges,.igs'
export const REFERENCE_FILE_HINT = 'Images, PDF, 3D, CAD or ZIP · up to 10 files, 10 MB in total'
export const REFERENCE_FILE_NOTE = 'Your files are sent to our team with the enquiry. Put other types (video, audio, AI, PSD) in a ZIP, or add a link to your brief.'

const MAX_FILES = 10
const MAX_TOTAL_BYTES = 10 * 1024 * 1024
const TYPES = REFERENCE_FILE_ACCEPT.split(',')

/** Why these files cannot be sent, or '' when they can. */
export function referenceFilesProblem(files: File[]): string {
  if (files.length > MAX_FILES || files.reduce((total, file) => total + file.size, 0) > MAX_TOTAL_BYTES) {
    return 'Choose up to 10 files, totalling no more than 10 MB.'
  }
  const wrong = files.find(file => !TYPES.includes(file.name.slice(file.name.lastIndexOf('.')).toLowerCase()))
  return wrong ? `“${wrong.name}” can't be sent. Choose images, PDF, 3D, CAD or ZIP files.` : ''
}
