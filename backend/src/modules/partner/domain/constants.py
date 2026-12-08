"""Partner domain constants."""

MAX_PARTNER_NAME_LENGTH = 255
MAX_PARTNER_SLUG_LENGTH = 255

# Public consumer email domains prohibited from Partner.allowed_domains
# to prevent arbitrary users from claiming paid B2B Enterprise Seats.
PUBLIC_EMAIL_DOMAINS: frozenset[str] = frozenset(
    {
        "gmail.com",
        "googlemail.com",
        "yahoo.com",
        "yahoo.com.vn",
        "outlook.com",
        "hotmail.com",
        "live.com",
        "msn.com",
        "icloud.com",
        "me.com",
        "mac.com",
        "proton.me",
        "protonmail.com",
        "aol.com",
        "zoho.com",
        "yandex.com",
        "mail.com",
        "gmx.com",
    }
)
