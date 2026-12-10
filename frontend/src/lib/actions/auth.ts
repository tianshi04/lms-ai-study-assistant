"use server";

import { cookies } from "next/headers";
import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { EmailOtpPurpose, IdentityService, UserRole } from "@/gen/identity/v1/identity_pb";
import { normalizeUserRole } from "@/lib/jwt";
import { getInternalApiUrl } from "@/lib/server_connect_client";

const ACCESS_TOKEN_MAX_AGE = 60 * 60; // 1 hour (matches backend 60m expiry)
const REFRESH_TOKEN_MAX_AGE = 7 * 24 * 60 * 60; // 7 days (matches backend 7d expiry)

function getCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

function formatActionError(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    return err.message.replace(/^\[[a-z_]+\]\s*/i, "") || fallback;
  }
  return fallback;
}

function getUnauthenticatedBackendClient() {
  const transport = createConnectTransport({
    baseUrl: getInternalApiUrl(),
  });
  return createClient(IdentityService, transport);
}

export async function loginAction(email: string, password: string) {
  try {
    const client = getUnauthenticatedBackendClient();
    const res = await client.login({ email, password });

    if (!res.accessToken || !res.user) {
      return { success: false, error: "Email hoặc mật khẩu không chính xác" };
    }

    const cookieStore = await cookies();
    cookieStore.set("access_token", res.accessToken, getCookieOptions(ACCESS_TOKEN_MAX_AGE));
    if (res.refreshToken) {
      cookieStore.set("refresh_token", res.refreshToken, getCookieOptions(REFRESH_TOKEN_MAX_AGE));
    }

    return {
      success: true,
      user: {
        id: res.user.id,
        fullName: res.user.fullName,
        email: res.user.email,
        role: normalizeUserRole(String(res.user.role)),
        avatarUrl: res.user.avatarUrl,
      },
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: formatActionError(err, "Đăng nhập thất bại. Vui lòng thử lại."),
    };
  }
}

export async function refreshSessionAction() {
  try {
    const cookieStore = await cookies();
    const refreshToken = cookieStore.get("refresh_token")?.value;
    if (!refreshToken) {
      return { success: false, error: "No refresh token available" };
    }

    const client = getUnauthenticatedBackendClient();
    const res = await client.refreshToken({ refreshToken });

    if (!res.accessToken) {
      cookieStore.delete("access_token");
      cookieStore.delete("refresh_token");
      return { success: false, error: "Invalid refresh token" };
    }

    cookieStore.set("access_token", res.accessToken, getCookieOptions(ACCESS_TOKEN_MAX_AGE));
    if (res.refreshToken) {
      cookieStore.set("refresh_token", res.refreshToken, getCookieOptions(REFRESH_TOKEN_MAX_AGE));
    }

    return { success: true };
  } catch {
    const cookieStore = await cookies();
    cookieStore.delete("access_token");
    cookieStore.delete("refresh_token");
    return { success: false, error: "Token refresh failed" };
  }
}

export async function googleRegisterVerifyAction(
  authorizationCode: string,
  nonce: string,
  redirectUri: string = "",
) {
  try {
    const client = getUnauthenticatedBackendClient();
    const res = await client.googleRegisterVerify({ authorizationCode, nonce, redirectUri });
    return {
      success: true,
      tempToken: res.tempToken,
      email: res.email,
      fullName: res.fullName,
      avatarUrl: res.avatarUrl,
      isAlreadyRegistered: res.isAlreadyRegistered,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Xác minh Google thất bại.";
    return { success: false, error: msg };
  }
}

export async function completeGoogleRegistrationAction(
  tempToken: string,
  password: string,
  fullName: string,
  role: number,
) {
  try {
    const client = getUnauthenticatedBackendClient();
    const res = await client.completeGoogleRegistration({
      tempToken,
      password,
      fullName,
      role,
    });

    if (!res.accessToken || !res.user) {
      return { success: false, error: "Hoàn tất đăng ký thất bại." };
    }

    const cookieStore = await cookies();
    cookieStore.set("access_token", res.accessToken, getCookieOptions(ACCESS_TOKEN_MAX_AGE));
    if (res.refreshToken) {
      cookieStore.set("refresh_token", res.refreshToken, getCookieOptions(REFRESH_TOKEN_MAX_AGE));
    }

    return {
      success: true,
      user: {
        id: res.user.id,
        fullName: res.user.fullName,
        email: res.user.email,
        role: normalizeUserRole(String(res.user.role)),
        avatarUrl: res.user.avatarUrl,
      },
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Đăng ký thất bại.";
    return { success: false, error: msg };
  }
}

export async function googleLoginAction(
  authorizationCode: string,
  nonce: string,
  redirectUri: string = "",
) {
  try {
    const client = getUnauthenticatedBackendClient();
    const res = await client.googleLogin({ authorizationCode, nonce, redirectUri });

    if (!res.accessToken || !res.user) {
      return { success: false, error: "Đăng nhập bằng Google thất bại." };
    }

    const cookieStore = await cookies();
    cookieStore.set("access_token", res.accessToken, getCookieOptions(ACCESS_TOKEN_MAX_AGE));
    if (res.refreshToken) {
      cookieStore.set("refresh_token", res.refreshToken, getCookieOptions(REFRESH_TOKEN_MAX_AGE));
    }

    return {
      success: true,
      user: {
        id: res.user.id,
        fullName: res.user.fullName,
        email: res.user.email,
        role: normalizeUserRole(String(res.user.role)),
        avatarUrl: res.user.avatarUrl,
      },
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Đăng nhập bằng Google thất bại.";
    return { success: false, error: msg };
  }
}

export async function googleResetPasswordVerifyAction(
  authorizationCode: string,
  nonce: string,
  redirectUri: string = "",
) {
  try {
    const client = getUnauthenticatedBackendClient();
    const res = await client.googleResetPasswordVerify({ authorizationCode, nonce, redirectUri });
    return {
      success: true,
      tempToken: res.tempToken,
      email: res.email,
      fullName: res.fullName,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Xác minh Google thất bại.";
    return { success: false, error: msg };
  }
}

export async function completeResetPasswordAction(tempToken: string, newPassword: string) {
  try {
    const client = getUnauthenticatedBackendClient();
    const res = await client.completeResetPassword({
      tempToken,
      newPassword,
    });

    if (!res.accessToken || !res.user) {
      return { success: false, error: "Đặt lại mật khẩu thất bại." };
    }

    const cookieStore = await cookies();
    cookieStore.set("access_token", res.accessToken, getCookieOptions(ACCESS_TOKEN_MAX_AGE));
    if (res.refreshToken) {
      cookieStore.set("refresh_token", res.refreshToken, getCookieOptions(REFRESH_TOKEN_MAX_AGE));
    }

    return {
      success: true,
      user: {
        id: res.user.id,
        fullName: res.user.fullName,
        email: res.user.email,
        role: normalizeUserRole(String(res.user.role)),
        avatarUrl: res.user.avatarUrl,
      },
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Cập nhật mật khẩu thất bại.";
    return { success: false, error: msg };
  }
}

export async function logoutAction() {
  const cookieStore = await cookies();
  cookieStore.delete("access_token");
  cookieStore.delete("refresh_token");
  return { success: true };
}

/**
 * Returns the Google OAuth Client ID resolved dynamically from runtime environment variables.
 * Allows Docker production containers to use server-provided GOOGLE_CLIENT_ID without rebuilding images.
 */
export async function getGoogleClientIdAction(): Promise<string> {
  return process.env.GOOGLE_CLIENT_ID || "";
}

export async function sendEmailOtpAction(email: string, purpose: "REGISTER" | "RESET_PASSWORD") {
  try {
    const client = getUnauthenticatedBackendClient();
    const protoPurpose =
      purpose === "REGISTER" ? EmailOtpPurpose.REGISTER : EmailOtpPurpose.RESET_PASSWORD;
    const res = await client.sendEmailOtp({
      email: email.trim(),
      purpose: protoPurpose,
    });
    return {
      success: res.success,
      message: res.message,
      expiresInSeconds: res.expiresInSeconds,
      resendCooldownSeconds: res.resendCooldownSeconds,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: formatActionError(err, "Không thể gửi mã xác thực OTP. Vui lòng thử lại."),
    };
  }
}

export async function verifyEmailOtpAction(
  email: string,
  otpCode: string,
  purpose: "REGISTER" | "RESET_PASSWORD",
) {
  try {
    const client = getUnauthenticatedBackendClient();
    const protoPurpose =
      purpose === "REGISTER" ? EmailOtpPurpose.REGISTER : EmailOtpPurpose.RESET_PASSWORD;
    const res = await client.verifyEmailOtp({
      email: email.trim(),
      otpCode: otpCode.trim(),
      purpose: protoPurpose,
    });
    if (!res.tempToken) {
      return { success: false, error: "Mã OTP không hợp lệ hoặc đã hết hạn." };
    }
    return {
      success: true,
      tempToken: res.tempToken,
      email: res.email,
      fullName: res.fullName,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: formatActionError(err, "Xác minh mã OTP thất bại."),
    };
  }
}

export async function completeEmailRegistrationAction(
  tempToken: string,
  password: string,
  fullName: string,
) {
  try {
    const client = getUnauthenticatedBackendClient();
    const res = await client.completeEmailRegistration({
      tempToken,
      password,
      fullName: fullName.trim(),
      role: UserRole.LEARNER,
    });
    if (!res.accessToken || !res.user) {
      return { success: false, error: "Đăng ký tài khoản thất bại." };
    }
    const cookieStore = await cookies();
    cookieStore.set("access_token", res.accessToken, getCookieOptions(ACCESS_TOKEN_MAX_AGE));
    if (res.refreshToken) {
      cookieStore.set("refresh_token", res.refreshToken, getCookieOptions(REFRESH_TOKEN_MAX_AGE));
    }
    return {
      success: true,
      user: {
        id: res.user.id,
        fullName: res.user.fullName,
        email: res.user.email,
        role: normalizeUserRole(String(res.user.role)),
        avatarUrl: res.user.avatarUrl,
      },
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: formatActionError(err, "Hoàn tất đăng ký tài khoản thất bại."),
    };
  }
}
