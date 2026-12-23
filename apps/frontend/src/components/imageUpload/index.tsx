import { Button } from '@heroui/react';
import { ImageIcon, X } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState, useMemo, HTMLAttributes } from 'react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { useToastMessage } from '../toastProvider';
import { processImageWithAutoScale, AutoScaleOptions } from './imageProcessing';

export interface ImageUploadProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onChange'> {
  id: string;
  label: string;
  onChange: (file: File | null) => void;
  disabled?: boolean;
  currentImageUrl?: string;
  /** When provided, input images are resized/compressed in-browser before upload */
  autoScale?: AutoScaleOptions;
}

export const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const MAX_FILE_SIZE = 10 * 1024 * 1024;

export function ImageUpload({
  id,
  label,
  onChange,
  disabled = false,
  // Accepted but not applied: it must not reach the wrapper through `rest`.
  className: _className = '',
  currentImageUrl,
  autoScale,
  ...rest
}: Readonly<ImageUploadProps>) {
  const { t } = useTranslations({
    en,
    de,
  });
  const [isDragActive, setIsDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const { error } = useToastMessage();
  const [imageWasChanged, setImageWasChanged] = useState(false);

  const imageUrlToDisplay = useMemo(() => {
    if (imageWasChanged) {
      return previewUrl;
    }

    return previewUrl || currentImageUrl;
  }, [previewUrl, currentImageUrl, imageWasChanged]);

  useEffect(() => {
    // Clean up the object URL when component unmounts or when a new file is selected
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  /** Whether the file type is accepted; `anyImage` accepts every image type (auto-scaling re-encodes them). */
  const hasAllowedType = useCallback(
    (file: File, anyImage = false): boolean => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (ALLOWED_MIME_TYPES.includes(file.type as any) || (anyImage && file.type.startsWith('image/'))) {
        return true;
      }
      error({
        title: t('invalidFileType'),
        description: t('invalidFileTypeDescription', {
          allowedTypes: ALLOWED_MIME_TYPES.join(', '),
        }),
      });
      return false;
    },
    [error, t],
  );

  const validateFile = useCallback(
    (file: File): boolean => {
      if (!hasAllowedType(file)) {
        return false;
      }

      // Check file size
      const effectiveMax = autoScale?.maxBytes ?? MAX_FILE_SIZE;
      if (file.size > effectiveMax) {
        error({
          title: t('fileTooLarge'),
          description: t('fileTooLargeDescription', {
            maxSize: Math.round((effectiveMax / 1024 / 1024) * 10) / 10,
          }),
        });
        return false;
      }

      return true;
    },
    [error, t, autoScale?.maxBytes, hasAllowedType],
  );

  /**
   * Rejects non-images before auto-scaling (which cannot decode them), then scales and validates the result.
   * Auto-scaling re-encodes to JPEG or WebP, so any image type the browser decodes (GIF, AVIF, …) is accepted.
   */
  const acceptFile = useCallback(
    async (originalFile: File): Promise<File | null> => {
      if (!hasAllowedType(originalFile, Boolean(autoScale))) {
        return null;
      }
      const processed = autoScale ? await processImageWithAutoScale(originalFile, autoScale) : originalFile;
      return validateFile(processed) ? processed : null;
    },
    [autoScale, hasAllowedType, validateFile],
  );

  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const originalFile = e.target.files?.[0] || null;
      if (!originalFile) {
        setSelectedFile(null);
        setPreviewUrl(null);
        onChange(null);
        return;
      }

      try {
        const processed = await acceptFile(originalFile);
        if (!processed) {
          e.target.value = '';
          setSelectedFile(null);
          setPreviewUrl(null);
          onChange(null);
          return;
        }

        setSelectedFile(processed);
        const url = URL.createObjectURL(processed);
        setPreviewUrl(url);
        onChange(processed);
      } catch (err) {
        console.error('Image processing failed', err);
        e.target.value = '';
        setSelectedFile(null);
        setPreviewUrl(null);
        onChange(null);
      }
    },
    [onChange, acceptFile],
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragActive(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragActive(false);
  }, []);

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragActive(false);

      const originalFile = e.dataTransfer.files[0];
      if (!originalFile) return;

      try {
        const processed = await acceptFile(originalFile);
        if (!processed) {
          setSelectedFile(null);
          setPreviewUrl(null);
          onChange(null);
          return;
        }

        setSelectedFile(processed);
        const url = URL.createObjectURL(processed);
        setPreviewUrl(url);
        onChange(processed);
      } catch (err) {
        console.error('Image processing failed', err);
        setSelectedFile(null);
        setPreviewUrl(null);
        onChange(null);
      }
    },
    [onChange, acceptFile],
  );

  const handleRemoveFile = useCallback(() => {
    // Clear the input too, or choosing the same file again fires no change event.
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      // The remove button unmounts with the image: keep keyboard focus in the upload field.
      fileInputRef.current.focus();
    }
    setSelectedFile(null);
    setPreviewUrl(null);
    onChange(null);
    setImageWasChanged(true);
  }, [onChange]);

  return (
    <div {...rest}>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
        {label}
      </label>
      <div
        className={`relative ${
          isDragActive ? 'border-accent' : 'border-field-border'
        } border-2 border-dashed rounded-lg p-4 transition-colors`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          data-cy="image-upload-file-input"
          type="file"
          id={id}
          accept={ALLOWED_MIME_TYPES.join(',')}
          onChange={handleFileChange}
          disabled={disabled}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
        />

        {!imageUrlToDisplay && (
          <div className="text-center">
            <ImageIcon className="mx-auto h-12 w-12 text-gray-400" />
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{t('dragAndDrop')}</p>
            <p className="mt-1 text-xs text-gray-400 dark:text-gray-500">
              {t('acceptedFormats', { maxSize: (autoScale?.maxBytes ?? MAX_FILE_SIZE) / 1024 / 1024 })}
            </p>
          </div>
        )}

        {imageUrlToDisplay && (
          <div className="relative">
            <Button
              isIconOnly
              variant="danger-soft"
              size="sm"
              aria-label={t('removeImage')}
              isDisabled={disabled}
              onPress={handleRemoveFile}
              className="absolute z-10 -top-2 -right-2 rounded-full"
              data-cy="image-upload-remove-button"
            >
              <X className="h-4 w-4" />
            </Button>
            <div className="relative w-full aspect-video">
              <img src={imageUrlToDisplay} alt={t('previewAlt')} className="w-full h-full object-contain rounded-lg" />
            </div>
            {selectedFile && (
              <p className="mt-2 text-sm text-gray-500 dark:text-gray-400 text-center">
                {t('preview', {
                  fileName: selectedFile.name,
                  fileSize: (selectedFile.size / 1024 / 1024).toFixed(2),
                })}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
