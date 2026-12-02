import { AdminIcon } from '../../components/admin/AdminIcon'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'

import {
  deleteProductFile,
  deleteProductImage,
  uploadProductFile,
  uploadProductImage,
} from '../../api/productsApi'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { FormField } from '../../components/ui/FormField'
import { Input } from '../../components/ui/Input'
import { Spinner } from '../../components/ui/Spinner'
import { getApiErrorMessage } from '../../lib/apiError'
import {
  formatFormatLabel,
  isPreviewModelFile,
  PREVIEW_MODEL_FORMATS,
  PRODUCT_FILE_ACCEPT,
  PRODUCT_FILE_FORMAT_LABELS,
  PRODUCT_FILE_MAX_MB,
  PRODUCT_PREVIEW_MAX_MB,
  PRODUCT_IMAGE_ACCEPT,
  PRODUCT_IMAGE_FORMAT_LABELS,
  PRODUCT_IMAGE_MAX_MB,
} from '../../lib/productUpload'
import { formatFileSize } from '../../lib/format'
import { PACKAGE_LABELS, PACKAGE_ORDER, sortedPackages, type PackageKind } from '../../lib/packages'
import { FormatBadges } from '../../components/admin/FormatBadges'
import { SPIN_FRAME_COUNT, hasSpin } from '../../lib/spin'
import { ProductSpinViewer } from '../Products/ProductSpinViewer'
import { toast } from '../../lib/toast'
import type { AdminProduct } from '../../types/product'

interface ProductMediaSectionProps {
  productId: string
  product: AdminProduct
  /** Images that did not load in this browser (marked in the list). */
  failedImageIds?: ReadonlySet<string>
  onImageLoadError?: (imageId: string) => void
}

const ModelViewer = lazy(() => import('../../components/viewer/ModelViewer'))

export function ProductMediaSection({
  productId,
  product,
  failedImageIds,
  onImageLoadError,
}: ProductMediaSectionProps) {
  const queryClient = useQueryClient()
  const imageInputRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [mediaError, setMediaError] = useState<string | null>(null)
  const [fileVersion, setFileVersion] = useState('1.0')
  const [packageKind, setPackageKind] = useState<PackageKind | ''>('')
  const [isImageDragActive, setIsImageDragActive] = useState(false)
  const [isFileDragActive, setIsFileDragActive] = useState(false)

  const invalidateProduct = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'products'] })
    await queryClient.invalidateQueries({ queryKey: ['admin', 'products', productId] })
  }

  const imageUploadMutation = useMutation({
    mutationFn: (file: File) =>
      uploadProductImage(productId, { image: file, is_primary: true }),
    onSuccess: async () => {
      toast.success('Image uploaded and set as primary thumbnail')
      setMediaError(null)
      if (imageInputRef.current) {
        imageInputRef.current.value = ''
      }
      await invalidateProduct()
    },
    onError: (error) => {
      setMediaError(getApiErrorMessage(error, 'Could not upload image.'))
    },
  })

  const imageDeleteMutation = useMutation({
    mutationFn: (imageId: string) => deleteProductImage(productId, imageId),
    onSuccess: async () => {
      toast.success('Image removed')
      setMediaError(null)
      await invalidateProduct()
    },
    onError: (error) => {
      setMediaError(getApiErrorMessage(error, 'Could not remove image.'))
    },
  })

  const fileUploadMutation = useMutation({
    mutationFn: (file: File) =>
      uploadProductFile(productId, {
        file,
        version: fileVersion,
        // GLB/glTF always become the interactive preview (server also enforces this).
        is_preview: isPreviewModelFile(file),
        package_kind: isPreviewModelFile(file) ? undefined : packageKind || undefined,
      }),
    onSuccess: async (uploaded) => {
      toast.success(
        uploaded.is_preview && PREVIEW_MODEL_FORMATS.has(uploaded.file_format)
          ? 'Preview model uploaded for 3D viewer'
          : 'Model file uploaded',
      )
      setMediaError(null)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
      setPackageKind('')
      await invalidateProduct()
    },
    onError: (error) => {
      setMediaError(getApiErrorMessage(error, 'Could not upload file.'))
    },
  })

  const fileDeleteMutation = useMutation({
    mutationFn: (fileId: string) => deleteProductFile(productId, fileId),
    onSuccess: async () => {
      toast.success('File removed')
      setMediaError(null)
      await invalidateProduct()
    },
    onError: (error) => {
      setMediaError(getApiErrorMessage(error, 'Could not remove file.'))
    },
  })

  const uploadImage = (file: File) => {
    setMediaError(null)
    imageUploadMutation.mutate(file)
  }

  const uploadFile = (file: File) => {
    setMediaError(null)
    const maxMb = isPreviewModelFile(file) ? PRODUCT_PREVIEW_MAX_MB : PRODUCT_FILE_MAX_MB
    if (file.size > maxMb * 1024 * 1024) {
      setMediaError(`${isPreviewModelFile(file) ? 'Preview model' : 'File'} must be ${maxMb} MB or smaller.`)
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }
    if (!isPreviewModelFile(file) && !packageKind) {
      setMediaError('Choose which package this file is before uploading it.')
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }
    fileUploadMutation.mutate(file)
  }

  const onImageSelected = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) {
      uploadImage(file)
    }
  }

  const onFileSelected = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) {
      uploadFile(file)
    }
  }

  const onImageDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsImageDragActive(false)
    const file = event.dataTransfer.files?.[0]
    if (file) {
      uploadImage(file)
    }
  }

  const onFileDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsFileDragActive(false)
    const file = event.dataTransfer.files?.[0]
    if (file) {
      uploadFile(file)
    }
  }

  const packages = sortedPackages(product.files)
  const otherFiles = product.files.filter((file) => file.package_kind === '')
  const freeKinds = PACKAGE_ORDER.filter((kind) => !packages.some((row) => row.package_kind === kind))

  return (
    <section className="admin-media-section admin-media-section--product" aria-labelledby="product-media-title">
      <h2 id="product-media-title"><AdminIcon name="image" size={22} /> Images and model files</h2>
      <p className="home-page__subtitle">
        Upload gallery images for thumbnails and downloadable 3D model files for customers.
      </p>
      {mediaError ? <Alert variant="error" message={mediaError} /> : null}

      <div className="admin-media-panel">
        <h3 className="admin-media-panel__title"><AdminIcon name="box" size={22} /> 3D preview</h3>
        {product.preview_model ? (
          <Suspense fallback={<Spinner label="Loading 3D viewer..." />}>
            <ModelViewer
              key={product.preview_model}
              modelUrl={product.preview_model}
              ariaLabel={`3D preview of ${product.name}`}
            />
          </Suspense>
        ) : hasSpin(product.spin_images) ? (
          <p className="admin-media-panel__hint">No 3D preview - 360 only. The product page shows the 360° view.</p>
        ) : (
          <p className="home-page__subtitle">
            No 3D preview and no 360 - the product page shows the images only. To add a preview,
            upload a GLB or self-contained GLTF file (max {PRODUCT_PREVIEW_MAX_MB} MB) below to test the 3D preview. Other formats are downloads only.
          </p>
        )}
      </div>

      <div className="admin-media-panel">
        <h3 className="admin-media-panel__title"><AdminIcon name="clock" size={22} /> 360° view</h3>
        {hasSpin(product.spin_images) ? (
          <>
            <p className="admin-media-panel__hint">360: {SPIN_FRAME_COUNT} frames, from the uploader.</p>
            <ProductSpinViewer
              key={product.spin_images[0]}
              images={product.spin_images}
              productName={product.name}
              autoRotate={false}
              compact
            />
          </>
        ) : (
          <div className="admin-media-spin-empty">
            <span className="admin-media-spin-empty__icon"><AdminIcon name="box" size={64} /></span>
            <p className="admin-media-panel__hint">
              No 360. Set 360 Render to YES in the uploader sheet and upload the model again to add one.
            </p>
          </div>
        )}
      </div>

      <div className="admin-media-panel admin-media-panel--images">
        <h3 className="admin-media-panel__title"><AdminIcon name="image" size={22} /> Product images</h3>
        <p className="admin-media-panel__hint">
          Primary uploads become the product thumbnail automatically. Max {PRODUCT_IMAGE_MAX_MB}{' '}
          MB per image.
        </p>
        <FormatBadges labels={PRODUCT_IMAGE_FORMAT_LABELS} />

        <div className="admin-media-gallery">
          <div
            className={`admin-media-upload${isImageDragActive ? ' admin-media-upload--active' : ''}`}
            onDragEnter={(event) => {
              event.preventDefault()
              setIsImageDragActive(true)
            }}
            onDragOver={(event) => {
              event.preventDefault()
              setIsImageDragActive(true)
            }}
            onDragLeave={(event) => {
              event.preventDefault()
              setIsImageDragActive(false)
            }}
            onDrop={onImageDrop}
          >
            <input
              ref={imageInputRef}
              id="product-image-upload"
              className="admin-media-upload__input"
              type="file"
              accept={PRODUCT_IMAGE_ACCEPT}
              onChange={onImageSelected}
              disabled={imageUploadMutation.isPending}
            />
            <label htmlFor="product-image-upload" className="admin-media-upload__label">
              {imageUploadMutation.isPending ? (
                <Spinner label="Uploading image..." />
              ) : (
                <>
                  <AdminIcon name="upload" size={30} />
                  <strong>Choose image</strong> or drag and drop here
                </>
              )}
            </label>
          </div>

          {product.images.length ? (
            <ul className="admin-media-list">
              {product.images.map((image) => {
                const failed = failedImageIds?.has(image.id) ?? false
                return (
                <li key={image.id} className={`admin-media-item${failed ? ' admin-media-item--failed' : ''}`}>
                  <img
                    className="admin-media-thumb"
                    src={image.image_url}
                    alt={image.is_primary ? 'Primary product image' : 'Product gallery image'}
                    onError={() => onImageLoadError?.(image.id)}
                  />
                  <div className="admin-media-item__content">
                    <p className="admin-media-item__title">
                      {image.is_primary ? 'Primary thumbnail' : 'Gallery image'}
                      {failed ? <span className="admin-media-item__failed">Did not load</span> : null}
                    </p>
                    <p className="admin-media-item__meta">
                      {image.is_primary
                        ? 'Used on listings and dashboard'
                        : 'Additional gallery image'}
                    </p>
                    <div className="admin-media-item__actions">
                      <a
                        className="auth-link"
                        href={image.image_url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open
                      </a>
                      <Button
                        type="button"
                        variant="secondary"
                        isLoading={imageDeleteMutation.isPending}
                        onClick={() => window.confirm('Remove this image?') && imageDeleteMutation.mutate(image.id)}
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                </li>
                )
              })}
            </ul>
          ) : (
            <p className="home-page__subtitle">No images uploaded yet.</p>
          )}
        </div>
      </div>

      <div className="admin-media-panel admin-media-panel--packages">
        <h3 className="admin-media-panel__title"><AdminIcon name="layers" size={22} /> Packages</h3>
        <p className="admin-media-panel__hint">
          Each package is one zip, sold on its own. Prices are set on the Pricing page.
        </p>
        {packages.length ? (
          <table className="admin-packages-table">
            <thead>
              <tr>
                <th scope="col">Package</th>
                <th scope="col">File</th>
                <th scope="col">Size</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {packages.map((file) => (
                <tr key={file.id}>
                  <th scope="row">{file.package_label}</th>
                  <td>{file.file_name}</td>
                  <td>{formatFileSize(file.file_size)}</td>
                  <td>
                    <a className="auth-link" href={file.storage_path} target="_blank" rel="noreferrer">
                      Download
                    </a>{' '}
                    <Button
                      type="button"
                      variant="secondary"
                      isLoading={fileDeleteMutation.isPending}
                      onClick={() =>
                        window.confirm(`Remove the ${file.package_label} package? It will no longer be sold.`) &&
                        fileDeleteMutation.mutate(file.id)
                      }
                    >
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="home-page__subtitle">No packages yet: the model cannot be published.</p>
        )}
      </div>

      <div className="admin-media-panel admin-media-panel--files">
        <h3 className="admin-media-panel__title"><AdminIcon name="box" size={22} /> 3D model files</h3>
        <p className="admin-media-panel__hint">
          Upload source and delivery formats for this product. Packages max{' '}
          {PRODUCT_FILE_MAX_MB} MB. Interactive GLB/GLTF previews max {PRODUCT_PREVIEW_MAX_MB} MB
          (keep them light for the 3D viewer).
        </p>
        <FormatBadges labels={PRODUCT_FILE_FORMAT_LABELS} />

        <FormField id="product-file-package" label="Package (for a zip or model file)">
          <select
            id="product-file-package"
            className="ui-input"
            value={packageKind}
            onChange={(event) => setPackageKind(event.target.value as PackageKind | '')}
          >
            <option value="">Choose a package…</option>
            {freeKinds.map((kind) => (
              <option key={kind} value={kind}>
                {PACKAGE_LABELS[kind]}
              </option>
            ))}
          </select>
        </FormField>
        <FormField id="product-file-version" label="File version">
          <Input
            id="product-file-version"
            value={fileVersion}
            onChange={(event) => setFileVersion(event.target.value)}
          />
        </FormField>
        <p className="home-page__subtitle">
          GLB and GLTF uploads are always used as the interactive 3D preview.
          Any other file becomes the package chosen above, with no price until the Pricing page sets one.
        </p>

        <div
          className={`admin-media-upload${isFileDragActive ? ' admin-media-upload--active' : ''}`}
          onDragEnter={(event) => {
            event.preventDefault()
            setIsFileDragActive(true)
          }}
          onDragOver={(event) => {
            event.preventDefault()
            setIsFileDragActive(true)
          }}
          onDragLeave={(event) => {
            event.preventDefault()
            setIsFileDragActive(false)
          }}
          onDrop={onFileDrop}
        >
          <input
            ref={fileInputRef}
            id="product-file-upload"
            className="admin-media-upload__input"
            type="file"
            accept={PRODUCT_FILE_ACCEPT}
            onChange={onFileSelected}
            disabled={fileUploadMutation.isPending}
          />
          <label htmlFor="product-file-upload" className="admin-media-upload__label">
            {fileUploadMutation.isPending ? (
              <Spinner label="Uploading model file..." />
            ) : (
              <>
                <AdminIcon name="upload" size={30} />
                <strong>Choose model file</strong> or drag and drop here
              </>
            )}
          </label>
        </div>

        {otherFiles.length ? (
          <ul className="admin-media-list">
            {otherFiles.map((file) => (
              <li key={file.id} className="admin-media-item admin-media-item--file">
                <span className="admin-format-badge admin-format-badge--large">
                  {formatFormatLabel(file.file_format)}
                </span>
                <div className="admin-media-item__content">
                  <p className="admin-media-item__title">{file.file_name}</p>
                  <p className="admin-media-item__meta">
                    Version {file.version} · {formatFileSize(file.file_size)}
                    {file.is_preview && PREVIEW_MODEL_FORMATS.has(file.file_format)
                      ? ' · Interactive preview'
                      : ' · No package kind (older upload)'}
                  </p>
                  <div className="admin-media-item__actions">
                    <a
                      className="auth-link"
                      href={file.storage_path}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open
                    </a>
                    <Button
                      type="button"
                      variant="secondary"
                      isLoading={fileDeleteMutation.isPending}
                      onClick={() => window.confirm('Remove this package file? Buyers will no longer be able to download it.') && fileDeleteMutation.mutate(file.id)}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="home-page__subtitle">No preview file uploaded here.</p>
        )}
      </div>
    </section>
  )
}
