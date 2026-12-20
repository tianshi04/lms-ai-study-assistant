import base64
import re
from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # 1. Server settings
    ENV: str = Field(default="development", description="Environment mode")
    BACKEND_HOST: str = Field(default="0.0.0.0", description="Backend bind host")
    BACKEND_PORT: int = Field(default=8000, description="Backend port")
    FRONTEND_URL: str = Field(
        default="http://localhost:3000",
        description="Public URL of the frontend application",
    )
    CORS_ORIGINS: str = Field(
        default="http://localhost:3000,http://127.0.0.1:3000",
        description="Comma-separated list of allowed CORS origins",
    )
    CORS_ORIGIN_REGEX: str = Field(
        default="",
        description="Optional regex pattern for allowed CORS origins (empty by default for Same-Domain Model 1)",
    )

    @property
    def allowed_cors_origins(self) -> frozenset[str]:
        """Exact-match origin allow-list built from FRONTEND_URL and CORS_ORIGINS."""
        origins = {"http://localhost:3000", "http://127.0.0.1:3000"}
        if self.FRONTEND_URL:
            origins.add(self.FRONTEND_URL.strip().rstrip("/"))
        for raw in self.CORS_ORIGINS.split(","):
            cleaned = raw.strip().rstrip("/")
            if cleaned:
                origins.add(cleaned)
        return frozenset(origins)

    @property
    def cors_origin_pattern(self) -> re.Pattern[str] | None:
        """Compiled regex pattern for CORS_ORIGIN_REGEX, or None if empty."""
        if not self.CORS_ORIGIN_REGEX:
            return None
        return re.compile(self.CORS_ORIGIN_REGEX)

    def is_allowed_origin(self, origin: str) -> bool:
        """Return True only for an exact allow-listed origin or a regex-matched deployment."""
        if not origin:
            return False
        if origin in self.allowed_cors_origins:
            return True
        pattern = self.cors_origin_pattern
        return bool(pattern.fullmatch(origin)) if pattern else False

    # 2. PostgreSQL Database URL & Redis Cache/Broker URL
    DATABASE_URL: str = Field(
        default="postgresql+asyncpg://coursera_admin:coursera_password123@localhost:5432/coursera_lms",
        description="Async PostgreSQL connection URL",
    )
    REDIS_URL: str = Field(
        default="redis://localhost:6379",
        description="Redis connection URL for caching and message broker",
    )

    # 3. MinIO / S3 Object Storage credentials for SDK Client & Presigned URLs
    MINIO_ENDPOINT: str = Field(
        default="http://localhost:9000", description="MinIO endpoint URL"
    )
    MINIO_PUBLIC_ENDPOINT: str = Field(
        default="http://localhost:9000",
        description="MinIO public endpoint URL for client access",
    )
    MINIO_ACCESS_KEY: str = Field(
        default="minio_admin", description="MinIO access key / root user"
    )
    MINIO_SECRET_KEY: str = Field(
        default="minio_password123", description="MinIO secret key / root password"
    )
    MINIO_BUCKET_NAME: str = Field(
        default="coursera-assets", description="Default bucket name"
    )
    MINIO_SECURE: bool = Field(
        default=False, description="Use HTTPS for MinIO connection"
    )

    # 4. JWT Authentication
    JWT_SECRET: str = Field(
        default="coursera_super_secret_jwt_key_production_2026_x99_secure_hmac_sha256",
        description="JWT secret key",
    )
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(
        default=60,
        description="Access token expiration in minutes",
    )
    REFRESH_TOKEN_EXPIRE_DAYS: int = Field(
        default=7,
        description="Refresh token expiration in days",
    )

    # 5. OpenTelemetry & OpenObserve Observability (Spec-compliant)
    OTEL_EXPORTER_OTLP_ENDPOINT: str | None = Field(
        default=None,
        description="Unified OpenTelemetry OTLP gRPC Endpoint for Traces and Metrics (e.g. http://localhost:5081)",
    )
    ZO_ROOT_USER_EMAIL: str = Field(
        default="admin@coursera.local",
        description="OpenObserve Root User Email for OTLP ingestion authentication",
    )
    ZO_ROOT_USER_PASSWORD: str = Field(
        default="OpenObserve@Password123!",
        description="OpenObserve Root User Password for OTLP ingestion authentication",
    )
    OPENOBSERVE_ORG: str = Field(
        default="default",
        description="OpenObserve organization identifier for OTLP ingestion",
    )
    OPENOBSERVE_STREAM: str = Field(
        default="default",
        description="OpenObserve stream name for OTLP ingestion",
    )

    @property
    def otlp_headers(self) -> dict[str, str]:
        """Build lowercase gRPC metadata headers for OpenObserve OTLP ingestion."""
        if not self.ZO_ROOT_USER_EMAIL or not self.ZO_ROOT_USER_PASSWORD:
            return {}
        credentials = f"{self.ZO_ROOT_USER_EMAIL}:{self.ZO_ROOT_USER_PASSWORD}"
        encoded = base64.b64encode(credentials.encode("utf-8")).decode("ascii")
        return {
            "authorization": f"Basic {encoded}",
            "organization": self.OPENOBSERVE_ORG,
            "stream-name": self.OPENOBSERVE_STREAM,
        }

    # 6. VNPay Sandbox Gateway Configuration
    VNPAY_TMN_CODE: str = Field(
        default="",
        description="VNPay Merchant Terminal Code (vnp_TmnCode)",
    )
    VNPAY_HASH_SECRET: str = Field(
        default="",
        description="VNPay Secret Key for HMAC-SHA512 checksum calculation",
    )
    VNPAY_PAYMENT_URL: str = Field(
        default="https://sandbox.vnpayment.vn/paymentv2/vpcpay.html",
        description="VNPay Sandbox Payment Endpoint URL",
    )
    VNPAY_RETURN_URL: str = Field(
        default="http://localhost:3000/payment/vnpay-return",
        description="Default Client Return URL after VNPay transaction",
    )
    VNPAY_API_URL: str = Field(
        default="https://sandbox.vnpayment.vn/merchant_webapi/api/transaction",
        description="VNPay Merchant WebAPI Endpoint",
    )

    # 7. Google OAuth 2.0
    GOOGLE_CLIENT_ID: str = Field(default="", description="Google OAuth 2.0 Client ID")
    GOOGLE_CLIENT_SECRET: str = Field(
        default="", description="Google OAuth 2.0 Client Secret (Server-side only)"
    )

    # 8. Transactional Email System (SMTP / Resend)
    EMAIL_PROVIDER: str = Field(
        default="disabled",
        description="Email transport provider: disabled | smtp | resend",
    )
    EMAIL_FROM_ADDRESS: str = Field(
        default="no-reply@lmsaiplatform.click",
        description="Sender email address (e.g. no-reply@yourdomain.com)",
    )
    EMAIL_FROM_NAME: str = Field(
        default="LMS AI Platform",
        description="Sender display name shown in recipient inbox",
    )
    EMAIL_REPLY_TO: str = Field(
        default="contact@lmsaiplatform.click",
        description="Optional Reply-To email address",
    )
    SMTP_HOST: str = Field(default="localhost", description="SMTP server host")
    SMTP_PORT: int = Field(default=1025, description="SMTP server port")
    SMTP_USERNAME: str = Field(default="", description="SMTP authentication username")
    SMTP_PASSWORD: str = Field(default="", description="SMTP authentication password")
    SMTP_USE_TLS: bool = Field(
        default=False, description="Use implicit TLS connection (typically port 465)"
    )
    SMTP_STARTTLS: bool = Field(
        default=False,
        description="Upgrade connection with STARTTLS (typically port 587)",
    )
    SMTP_TIMEOUT_SECONDS: float = Field(
        default=15.0, description="SMTP network timeout in seconds"
    )
    RESEND_API_KEY: str = Field(
        default="",
        description="Optional Resend HTTP API key when EMAIL_PROVIDER=resend",
    )
    RESEND_API_URL: str = Field(
        default="https://api.resend.com/emails",
        description="Resend HTTP emails endpoint",
    )

    # 9. Partner ECDSA Key Encryption & Coding Lab Sandbox
    PARTNER_KEY_ENCRYPTION_SECRET: str = Field(
        default="",
        description="Optional secret key to encrypt Partner ECDSA private keys at rest (falls back to JWT_SECRET if empty)",
    )
    SANDBOX_USE_DOCKER: bool = Field(
        default=False,
        description="Run coding lab submissions inside isolated Docker containers when True",
    )
    SANDBOX_DOCKER_IMAGE: str = Field(
        default="python:3.13-slim",
        description="Docker image used when SANDBOX_USE_DOCKER is enabled",
    )

    # 10. Video Subtitle Auto-Generation & AI Translation (Groq / OpenAI-compatible)
    STT_PROVIDER: str = Field(
        default="groq",
        description="Audio transcription provider: groq | openai | disabled",
    )
    STT_API_KEY: str = Field(
        default="",
        description="API key for Groq / OpenAI-compatible Whisper & LLM subtitle translation",
    )
    STT_API_BASE_URL: str = Field(
        default="https://api.groq.com/openai/v1",
        description="OpenAI-compatible base URL for Whisper transcription and LLM translation",
    )
    STT_MODEL: str = Field(
        default="whisper-large-v3",
        description="Whisper model ID for speech-to-text",
    )
    SUBTITLE_TRANSLATE_API_KEY: str = Field(
        default="",
        description="Optional dedicated API key for subtitle LLM translation (falls back to STT_API_KEY when empty)",
    )
    SUBTITLE_TRANSLATE_API_BASE_URL: str = Field(
        default="https://generativelanguage.googleapis.com/v1beta/openai",
        description="OpenAI-compatible base URL for subtitle LLM translation (defaults to Gemini OpenAI endpoint)",
    )
    SUBTITLE_TRANSLATE_MODEL: str = Field(
        default="gemini-2.5-flash",
        description="LLM model ID used to translate .vtt subtitle cues",
    )
    ENABLE_YOUTUBE_AUDIO_FALLBACK: bool = Field(
        default=True,
        description="Fallback to yt-dlp + Whisper when a YouTube video has no captions",
    )
    FFMPEG_BIN: str = Field(default="ffmpeg", description="Path to ffmpeg executable")
    FFPROBE_BIN: str = Field(
        default="ffprobe", description="Path to ffprobe executable"
    )
    YTDLP_BIN: str = Field(default="yt-dlp", description="Path to yt-dlp executable")

    @property
    def async_database_url(self) -> str:
        """Ensure database connection URL uses asyncpg driver format."""
        url = self.DATABASE_URL
        if url.startswith("postgresql://"):
            url = url.replace("postgresql://", "postgresql+asyncpg://", 1)
        return url


@lru_cache
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()


settings = get_settings()
