import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import aioboto3
from botocore.config import Config

from src.shared.config import settings


class PayloadTooLargeError(ValueError):
    """Raised when a streamed upload exceeds the configured byte ceiling."""


class S3StorageService:
    """Asynchronous S3 Storage Service for MinIO and AWS S3 object operations."""

    def __init__(self) -> None:
        self.endpoint_url = settings.MINIO_ENDPOINT
        self.public_endpoint_url = getattr(
            settings, "MINIO_PUBLIC_ENDPOINT", self.endpoint_url
        )
        self.access_key = settings.MINIO_ACCESS_KEY
        self.secret_key = settings.MINIO_SECRET_KEY
        self.bucket_name = settings.MINIO_BUCKET_NAME
        self.use_ssl = settings.MINIO_SECURE

        self.session = aioboto3.Session(
            aws_access_key_id=self.access_key,
            aws_secret_access_key=self.secret_key,
        )
        self.botocore_config = Config(
            signature_version="s3v4",
            s3={"addressing_style": "path"},
        )

    def to_public_url(self, url: str) -> str:
        """Replace internal minio endpoint with public endpoint for browser access."""
        internal_base = self.endpoint_url.rstrip("/")
        public_base = self.public_endpoint_url.rstrip("/")
        if internal_base != public_base and url.startswith(internal_base):
            return url.replace(internal_base, public_base, 1)
        return url

    def build_public_url(self, object_key: str, bucket_name: str | None = None) -> str:
        """Construct the public browser-accessible URL for an S3/MinIO object key."""
        target_bucket = bucket_name or self.bucket_name
        clean_key = object_key.lstrip("/")
        return self.to_public_url(
            f"{self.endpoint_url.rstrip('/')}/{target_bucket}/{clean_key}"
        )

    def build_asset_url(self, object_key: str, bucket_name: str | None = None) -> str:
        """Construct the browser-accessible URL for an uploaded S3/MinIO asset.

        Objects under ``public/`` are anonymously readable directly from MinIO/S3.
        All other objects are private in the bucket and must be accessed through
        the same-origin ``/{bucket}/{object_key}`` media proxy (JWT cookie + Range 206).
        """
        target_bucket = bucket_name or self.bucket_name
        clean_key = object_key.lstrip("/")
        if clean_key.startswith("public/"):
            return self.build_public_url(clean_key, bucket_name=target_bucket)
        return f"/{target_bucket}/{clean_key}"

    def extract_object_key_from_url(
        self, url: str, bucket_name: str | None = None
    ) -> str | None:
        """Extract S3 object key strictly if URL points to this service's MinIO bucket (SSRF guard)."""
        if not url:
            return None
        stripped = url.strip().split("?", 1)[0]
        target_bucket = bucket_name or self.bucket_name
        prefixes = {
            f"{self.endpoint_url.rstrip('/')}/{target_bucket}/",
            f"{self.public_endpoint_url.rstrip('/')}/{target_bucket}/",
            f"/{target_bucket}/",
        }
        for prefix in prefixes:
            if stripped.startswith(prefix):
                key = stripped[len(prefix) :].lstrip("/")
                if key and ".." not in key.split("/"):
                    return key
        return None

    def get_client(self):
        """Get an async S3 client for internal operations (upload, download, bucket mgmt)."""
        return self.session.client(
            "s3",
            endpoint_url=self.endpoint_url,
            use_ssl=self.use_ssl,
            config=self.botocore_config,
        )

    def get_public_client(self):
        """Get an async S3 client using public endpoint for presigned URL generation.

        Presigned URLs include the host in the AWS4-HMAC-SHA256 signature.
        If we generate the URL with 'minio:9000' but the browser sends it to
        'localhost:9000', the signature will not match and MinIO rejects the request.
        This client uses the public endpoint so the signature matches the browser's Host header.
        """
        return self.session.client(
            "s3",
            endpoint_url=self.public_endpoint_url,
            use_ssl=self.use_ssl,
            config=self.botocore_config,
        )

    async def ensure_bucket_exists(self, bucket_name: str | None = None) -> None:
        """Verify that target S3 bucket exists or create it automatically."""
        target_bucket = bucket_name or self.bucket_name
        async with self.get_client() as s3_client:
            try:
                await s3_client.head_bucket(Bucket=target_bucket)
            except Exception:  # noqa: BLE001
                try:
                    await s3_client.create_bucket(Bucket=target_bucket)
                    # Set public read policy for media assets
                    import json

                    policy = {
                        "Version": "2012-10-17",
                        "Statement": [
                            {
                                "Sid": "PublicRead",
                                "Effect": "Allow",
                                "Principal": "*",
                                "Action": ["s3:GetObject"],
                                "Resource": [f"arn:aws:s3:::{target_bucket}/public/*"],
                            }
                        ],
                    }
                    await s3_client.put_bucket_policy(
                        Bucket=target_bucket, Policy=json.dumps(policy)
                    )
                except Exception:  # noqa: BLE001, S110
                    pass

            # Always configure CORS policy to allow direct frontend uploads
            try:
                cors_configuration = {
                    "CORSRules": [
                        {
                            "AllowedHeaders": ["*"],
                            "AllowedMethods": ["GET", "PUT", "POST", "HEAD", "DELETE"],
                            "AllowedOrigins": ["*"],
                            "ExposeHeaders": ["ETag"],
                        }
                    ]
                }
                await s3_client.put_bucket_cors(
                    Bucket=target_bucket, CORSConfiguration=cors_configuration
                )
            except Exception:  # noqa: BLE001, S110
                pass

    async def upload_file(
        self,
        file_bytes: bytes,
        object_key: str,
        content_type: str = "application/octet-stream",
        bucket_name: str | None = None,
    ) -> str:
        """Upload raw file bytes to S3/MinIO and return the object key."""
        target_bucket = bucket_name or self.bucket_name
        async with self.get_client() as s3_client:
            await s3_client.put_object(
                Bucket=target_bucket,
                Key=object_key,
                Body=file_bytes,
                ContentType=content_type,
            )
        return object_key

    async def upload_stream(
        self,
        chunk_iterator: AsyncIterator[bytes],
        object_key: str,
        content_type: str = "application/octet-stream",
        max_bytes: int | None = None,
        part_size: int = 8 * 1024 * 1024,
        bucket_name: str | None = None,
    ) -> tuple[str, int]:
        """Stream bytes into S3/MinIO using bounded RAM (single PUT for small files, S3 Multipart for large files).

        Enforces ``max_bytes`` incrementally as chunks arrive and aborts any in-flight
        multipart upload on error or ceiling breach so MinIO never leaks orphan parts.
        """
        target_bucket = bucket_name or self.bucket_name
        effective_part_size = max(part_size, 5 * 1024 * 1024)  # S3 minimum part size
        buf = bytearray()
        total_bytes = 0
        upload_id: str | None = None
        parts: list[dict[str, object]] = []
        part_number = 1

        async with self.get_client() as s3_client:
            try:
                async for chunk in chunk_iterator:
                    if not chunk:
                        continue
                    total_bytes += len(chunk)
                    if max_bytes is not None and total_bytes > max_bytes:
                        max_mb = max_bytes // (1024 * 1024)
                        raise PayloadTooLargeError(
                            f"Dung lượng tệp vượt quá giới hạn cho phép (tối đa {max_mb}MB)."
                        )
                    buf.extend(chunk)

                    while len(buf) >= effective_part_size:
                        if upload_id is None:
                            create_resp = await s3_client.create_multipart_upload(
                                Bucket=target_bucket,
                                Key=object_key,
                                ContentType=content_type,
                            )
                            upload_id = create_resp["UploadId"]

                        part_bytes = bytes(buf[:effective_part_size])
                        del buf[:effective_part_size]
                        part_resp = await s3_client.upload_part(
                            Bucket=target_bucket,
                            Key=object_key,
                            PartNumber=part_number,
                            UploadId=upload_id,
                            Body=part_bytes,
                        )
                        parts.append(
                            {
                                "ETag": part_resp["ETag"],
                                "PartNumber": part_number,
                            }
                        )
                        part_number += 1

                if upload_id is None:
                    await s3_client.put_object(
                        Bucket=target_bucket,
                        Key=object_key,
                        Body=bytes(buf),
                        ContentType=content_type,
                    )
                else:
                    if buf:
                        part_resp = await s3_client.upload_part(
                            Bucket=target_bucket,
                            Key=object_key,
                            PartNumber=part_number,
                            UploadId=upload_id,
                            Body=bytes(buf),
                        )
                        parts.append(
                            {
                                "ETag": part_resp["ETag"],
                                "PartNumber": part_number,
                            }
                        )
                    await s3_client.complete_multipart_upload(
                        Bucket=target_bucket,
                        Key=object_key,
                        UploadId=upload_id,
                        MultipartUpload={"Parts": parts},
                    )
            except Exception:
                if upload_id is not None:
                    try:
                        await s3_client.abort_multipart_upload(
                            Bucket=target_bucket,
                            Key=object_key,
                            UploadId=upload_id,
                        )
                    except Exception:  # noqa: BLE001, S110
                        pass
                raise

        return object_key, total_bytes

    async def download_file(
        self,
        object_key: str,
        bucket_name: str | None = None,
    ) -> bytes:
        """Download file bytes from S3/MinIO by object key."""
        target_bucket = bucket_name or self.bucket_name
        async with self.get_client() as s3_client:
            response = await s3_client.get_object(
                Bucket=target_bucket,
                Key=object_key,
            )
            async with response["Body"] as stream:
                return await stream.read()

    async def download_file_to_path(
        self,
        object_key: str,
        dest_path: Path,
        max_bytes: int | None = None,
        bucket_name: str | None = None,
        chunk_size: int = 1024 * 1024,
    ) -> int:
        """Stream an S3/MinIO object directly to disk without buffering the full file in RAM."""
        target_bucket = bucket_name or self.bucket_name
        total_written = 0
        async with self.get_client() as s3_client:
            response = await s3_client.get_object(
                Bucket=target_bucket,
                Key=object_key,
            )
            content_length = response.get("ContentLength")
            body = response["Body"]
            async with body:
                if (
                    max_bytes is not None
                    and isinstance(content_length, int)
                    and content_length > max_bytes
                ):
                    raise ValueError(
                        f"Tệp vượt quá giới hạn dung lượng cho phép ({max_bytes // (1024 * 1024)} MB)."
                    )
                try:
                    with dest_path.open("wb") as fp:
                        while True:
                            chunk = await body.read(chunk_size)
                            if not chunk:
                                break
                            total_written += len(chunk)
                            if max_bytes is not None and total_written > max_bytes:
                                raise ValueError(
                                    f"Tệp vượt quá giới hạn dung lượng cho phép ({max_bytes // (1024 * 1024)} MB)."
                                )
                            await asyncio.to_thread(fp.write, chunk)
                except Exception:
                    dest_path.unlink(missing_ok=True)
                    raise
        return total_written

    async def generate_presigned_download_url(
        self,
        object_key: str,
        expiration: int = 3600,
        bucket_name: str | None = None,
    ) -> str:
        """Generate a presigned GET URL for secure temporary file downloading/streaming."""
        target_bucket = bucket_name or self.bucket_name
        async with self.get_public_client() as s3_client:
            return await s3_client.generate_presigned_url(
                "get_object",
                Params={"Bucket": target_bucket, "Key": object_key},
                ExpiresIn=expiration,
            )

    async def generate_presigned_upload_url(
        self,
        object_key: str,
        content_type: str = "application/octet-stream",
        expiration: int = 3600,
        bucket_name: str | None = None,
    ) -> str:
        """Generate a presigned PUT URL for client-side direct file uploading."""
        target_bucket = bucket_name or self.bucket_name
        async with self.get_public_client() as s3_client:
            return await s3_client.generate_presigned_url(
                "put_object",
                Params={
                    "Bucket": target_bucket,
                    "Key": object_key,
                    "ContentType": content_type,
                },
                ExpiresIn=expiration,
            )

    async def delete_file(
        self,
        object_key: str,
        bucket_name: str | None = None,
    ) -> None:
        """Delete an object from S3/MinIO bucket by key."""
        target_bucket = bucket_name or self.bucket_name
        async with self.get_client() as s3_client:
            await s3_client.delete_object(
                Bucket=target_bucket,
                Key=object_key,
            )


_s3_storage_service: S3StorageService | None = None


def get_s3_storage_service() -> S3StorageService:
    """Get or create singleton instance of S3StorageService."""
    global _s3_storage_service
    if _s3_storage_service is None:
        _s3_storage_service = S3StorageService()
    return _s3_storage_service
