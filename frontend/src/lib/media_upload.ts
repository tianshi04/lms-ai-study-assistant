export interface StreamMediaUploadResult {
  fileUrl: string;
  objectKey: string;
}

interface StreamMediaUploadOptions {
  folder: string;
  contentType?: string;
  onProgress?: (percent: number) => void;
}

/**
 * Fallback streaming upload via Backend REST endpoint (POST /api/v1/media/upload).
 * Streams the File directly from disk using XHR (no file.arrayBuffer() heap buffering)
 * into Backend S3 Multipart Upload (8 MiB bounded RAM chunks).
 */
export function uploadMediaStreamFallback(
  file: File,
  { folder, contentType, onProgress }: StreamMediaUploadOptions,
): Promise<StreamMediaUploadResult> {
  const params = new URLSearchParams({
    filename: file.name,
    folder,
  });
  const url = `/api/v1/media/upload?${params.toString()}`;
  const resolvedContentType = contentType || file.type || "application/octet-stream";

  return new Promise<StreamMediaUploadResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Content-Type", resolvedContentType);

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText) as {
            file_url?: string;
            object_key?: string;
          };
          if (!parsed.file_url || !parsed.object_key) {
            reject(new Error("Phản hồi tải tệp từ máy chủ không hợp lệ."));
            return;
          }
          resolve({ fileUrl: parsed.file_url, objectKey: parsed.object_key });
        } catch {
          reject(new Error("Không thể đọc phản hồi tải tệp từ máy chủ."));
        }
        return;
      }

      try {
        const errBody = JSON.parse(xhr.responseText) as { detail?: string };
        reject(new Error(errBody.detail || `Tải tệp thất bại (HTTP ${xhr.status}).`));
      } catch {
        reject(new Error(`Tải tệp thất bại (HTTP ${xhr.status}).`));
      }
    };

    xhr.onerror = () => reject(new Error("Lỗi kết nối mạng khi tải tệp lên máy chủ."));
    xhr.send(file);
  });
}
