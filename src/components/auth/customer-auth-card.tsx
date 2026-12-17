import { useState } from "react";
import { toast } from "sonner";

import { GoogleAuthButton } from "@/components/common/google-auth-button";
import { MakermanLogo } from "@/components/layout/makerman-logo";
import { Button } from "@/components/ui/button";
import {
  useForgotPassword,
  useGoogleLogin,
  useGoogleRegister,
  useLogin,
  useRegister,
  useResendOtp,
  useResetPassword,
  useVerifyOtp,
} from "@/hooks/use-api";
import { ApiError } from "@/lib/api-client";
import { authStore } from "@/lib/auth-store";
import { parseGoogleJwt } from "@/lib/google-auth";
import { useShop } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

/** Status the Google login endpoint returns when no account exists yet for the Google email. */
const HTTP_STATUS_NOT_FOUND = 404;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type AuthMode =
  | "login"
  | "register"
  | "otp"
  | "google-profile"
  | "forgot-password"
  | "reset-password";

export interface CustomerAuthCardProps {
  /** Optional eyebrow label displayed above the auth heading. */
  eyebrow?: string;
  /** Whether to show the Makerman logo above the heading. */
  showLogo?: boolean;
  /** Default subtitle shown under the heading when in login or register mode. */
  subtitle?: string;
  /** Optional callback fired immediately after sign-in completes. */
  onAuthenticated?: () => void;
  /** Optional class name for the outer wrapper. */
  className?: string;
}

/**
 * Reusable customer authentication card supporting email/password login, registration with OTP,
 * Google Sign-In with profile completion, and password reset. Shared by /account and /checkout.
 */
export function CustomerAuthCard({
  eyebrow = "Client Portal",
  showLogo = false,
  subtitle = "Track orders, access saved favorites, and manage your wardrobe.",
  onAuthenticated,
  className,
}: CustomerAuthCardProps) {
  const { signIn } = useShop();

  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [googleCredential, setGoogleCredential] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authName, setAuthName] = useState("");
  const [authPhone, setAuthPhone] = useState("");
  const [authOtp, setAuthOtp] = useState("");
  const [resetOtp, setResetOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loginMutation = useLogin();
  const registerMutation = useRegister();
  const verifyOtpMutation = useVerifyOtp();
  const resendOtpMutation = useResendOtp();
  const forgotPasswordMutation = useForgotPassword();
  const resetPasswordMutation = useResetPassword();
  const googleLoginMutation = useGoogleLogin();
  const googleRegisterMutation = useGoogleRegister();

  /** Completes local session setup and notifies parent callers after successful authentication. */
  const completeAuthentication = (email: string, name: string) => {
    signIn(email, name);
    onAuthenticated?.();
  };

  /** Submits email and password credentials to sign in an existing customer. */
  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedEmail = authEmail.trim().toLowerCase();
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      toast.error("Please enter a valid email address");
      return;
    }
    if (!authPassword) {
      toast.error("Please enter your password");
      return;
    }
    setIsSubmitting(true);
    try {
      const authResponse = await loginMutation.mutateAsync({
        email: trimmedEmail,
        password: authPassword,
      });
      authStore.set(authResponse);
      completeAuthentication(authResponse.email, authResponse.name);
      toast.success("Welcome back", { description: authResponse.name });
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : "Invalid credentials";
      toast.error("Sign in failed", { description: errorMessage });
    } finally {
      setIsSubmitting(false);
    }
  };

  /** Registers a new customer account and advances to OTP verification if required. */
  const handleRegister = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!authName.trim()) {
      toast.error("Please enter your name");
      return;
    }
    const trimmedEmail = authEmail.trim().toLowerCase();
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      toast.error("Please enter a valid email address (e.g. name@domain.com)");
      return;
    }

    const cleanedPhone = authPhone.replace(/\D/g, "").slice(-10);
    if (!cleanedPhone || cleanedPhone.length !== 10) {
      toast.error("Please enter a valid 10-digit mobile number");
      return;
    }

    if (authPassword.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }

    setIsSubmitting(true);
    try {
      const registerResponse = await registerMutation.mutateAsync({
        name: authName.trim(),
        email: trimmedEmail,
        password: authPassword,
        phone: cleanedPhone,
      });
      if (registerResponse?.verificationRequired === false && registerResponse?.auth) {
        authStore.set(registerResponse.auth);
        completeAuthentication(registerResponse.auth.email, registerResponse.auth.name);
        toast.success("Account created successfully", {
          description: `Welcome ${registerResponse.auth.name}`,
        });
      } else {
        setAuthMode("otp");
        toast.success("Verification code sent", {
          description: `Check your inbox at ${trimmedEmail}`,
        });
      }
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : "Registration failed";
      toast.error("Registration failed", { description: errorMessage });
    } finally {
      setIsSubmitting(false);
    }
  };

  /** Verifies the email OTP code and signs the customer in. */
  const handleVerifyOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!authOtp.trim()) {
      toast.error("Please enter the verification OTP");
      return;
    }

    setIsSubmitting(true);
    try {
      const authResponse = await verifyOtpMutation.mutateAsync({
        email: authEmail.trim(),
        otp: authOtp.trim(),
      });
      authStore.set(authResponse);
      completeAuthentication(authResponse.email, authResponse.name);
      toast.success("Account verified", { description: `Welcome ${authResponse.name}` });
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : "Invalid OTP code";
      toast.error("Verification failed", { description: errorMessage });
    } finally {
      setIsSubmitting(false);
    }
  };

  /** Resends the email verification OTP for pending registration. */
  const handleResendOtp = async () => {
    if (!authEmail) return;
    setIsSubmitting(true);
    try {
      await resendOtpMutation.mutateAsync({ email: authEmail.trim() });
      toast.success("New verification code sent", {
        description: `Check your inbox at ${authEmail}`,
      });
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : "Failed to resend code";
      toast.error("Resend failed", { description: errorMessage });
    } finally {
      setIsSubmitting(false);
    }
  };

  /** Requests a password reset OTP for the entered email address. */
  const handleForgotPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedEmail = authEmail.trim().toLowerCase();
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      toast.error("Please enter a valid email address");
      return;
    }
    setIsSubmitting(true);
    try {
      const resetRequestResponse = await forgotPasswordMutation.mutateAsync({
        email: trimmedEmail,
      });
      toast.success("Reset code sent", {
        description:
          resetRequestResponse.message ||
          `If ${trimmedEmail} is registered, a reset code was sent.`,
      });
      setAuthMode("reset-password");
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : "Failed to send reset code";
      toast.error("Request failed", { description: errorMessage });
    } finally {
      setIsSubmitting(false);
    }
  };

  /** Submits the reset OTP and new password, then returns to sign-in mode. */
  const handleResetPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedEmail = authEmail.trim().toLowerCase();
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      toast.error("Please enter a valid email address");
      return;
    }
    if (!resetOtp.trim()) {
      toast.error("Please enter the 6-digit reset code");
      return;
    }
    if (newPassword.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }

    setIsSubmitting(true);
    try {
      const resetResponse = await resetPasswordMutation.mutateAsync({
        email: trimmedEmail,
        otp: resetOtp.trim(),
        newPassword,
      });
      toast.success("Password reset successful", {
        description: resetResponse.message || "You can now sign in with your new password.",
      });
      setAuthPassword(newPassword);
      setResetOtp("");
      setNewPassword("");
      setConfirmPassword("");
      setAuthMode("login");
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : "Failed to reset password";
      toast.error("Reset failed", { description: errorMessage });
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Handles a Google credential from either the Sign In or Create Account Google button.
   * Opens profile completion only when the backend returns 404 (no existing account).
   */
  const handleGoogleCredential = async (credential: string) => {
    setIsSubmitting(true);
    try {
      const googleAuthResponse = await googleLoginMutation.mutateAsync({ credential });
      authStore.set(googleAuthResponse);
      completeAuthentication(googleAuthResponse.email, googleAuthResponse.name);
      toast.success("Welcome back", { description: googleAuthResponse.name });
    } catch (googleLoginError: unknown) {
      const isAccountMissing =
        googleLoginError instanceof ApiError &&
        googleLoginError.httpStatus === HTTP_STATUS_NOT_FOUND;
      const googleTokenPayload = isAccountMissing ? parseGoogleJwt(credential) : null;
      if (googleTokenPayload?.email) {
        setGoogleCredential(credential);
        setAuthEmail(googleTokenPayload.email);
        setAuthName(googleTokenPayload.name || "");
        setAuthPassword("");
        setAuthMode("google-profile");
        toast.info("Complete your profile", {
          description: "Please enter your mobile phone and password to finish registration.",
        });
      } else {
        const googleLoginErrorMessage =
          googleLoginError instanceof Error ? googleLoginError.message : "";
        toast.error("Google sign-in failed", {
          description: googleLoginErrorMessage || "Please try again",
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  /** Completes registration for a new Google user by supplying phone number and password. */
  const handleGoogleCompleteProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!authName.trim()) {
      toast.error("Please enter your name");
      return;
    }
    const cleanedPhone = authPhone.replace(/\D/g, "").slice(-10);
    if (!cleanedPhone || cleanedPhone.length !== 10) {
      toast.error("Please enter a valid 10-digit mobile number");
      return;
    }
    if (authPassword.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    if (!googleCredential) {
      toast.error("Google session expired. Please sign in with Google again.");
      setAuthMode("register");
      return;
    }

    setIsSubmitting(true);
    try {
      const registerResponse = await googleRegisterMutation.mutateAsync({
        credential: googleCredential,
        name: authName.trim(),
        phone: cleanedPhone,
        password: authPassword,
      });
      authStore.set(registerResponse);
      completeAuthentication(registerResponse.email, registerResponse.name);
      toast.success("Registration complete", { description: `Welcome ${registerResponse.name}` });
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : "Failed to complete registration";
      toast.error("Registration failed", { description: errorMessage });
    } finally {
      setIsSubmitting(false);
    }
  };

  const headingText =
    authMode === "login"
      ? "Sign In to Makerman"
      : authMode === "register"
        ? "Create Your Account"
        : authMode === "google-profile"
          ? "Complete Your Profile"
          : authMode === "forgot-password"
            ? "Reset Password"
            : authMode === "reset-password"
              ? "Set New Password"
              : "Verify Your Email";

  const subtitleText =
    authMode === "otp"
      ? `Enter the 6-digit one-time code sent to ${authEmail}`
      : authMode === "google-profile"
        ? "Connected via Google. Enter your mobile phone and set a password to finish."
        : authMode === "forgot-password"
          ? "Enter your registered email address and we'll send a 6-digit reset code."
          : authMode === "reset-password"
            ? `Enter the 6-digit reset code sent to ${authEmail} and your new password.`
            : subtitle;

  return (
    <div className={className}>
      <div className={cn("mb-8 space-y-3", showLogo ? "text-center" : "text-left mb-6")}>
        {showLogo && <MakermanLogo size="sm" className="mx-auto" />}
        <p className={cn("eyebrow text-amber-600 font-semibold tracking-widest", showLogo && "pt-2")}>
          {eyebrow}
        </p>
        <h1 className="font-display text-2xl sm:text-3xl text-foreground font-normal">
          {headingText}
        </h1>
        <p className="text-xs text-muted-foreground leading-relaxed">{subtitleText}</p>
      </div>

      <div className="border border-border p-6 sm:p-8 bg-background rounded-sm shadow-soft space-y-4 overflow-hidden">
        {authMode !== "otp" &&
          authMode !== "google-profile" &&
          authMode !== "forgot-password" &&
          authMode !== "reset-password" && (
            <div className="flex border-b border-border/70 mb-4 pb-2">
              <button
                type="button"
                onClick={() => setAuthMode("login")}
                className={cn(
                  "flex-1 text-xs uppercase tracking-wider py-1 font-semibold text-center border-b-2 transition-colors",
                  authMode === "login"
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("register")}
                className={cn(
                  "flex-1 text-xs uppercase tracking-wider py-1 font-semibold text-center border-b-2 transition-colors",
                  authMode === "register"
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                Register
              </button>
            </div>
          )}

        {authMode === "login" && (
          <form onSubmit={handleLogin} noValidate className="space-y-4">
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Email Address
              </label>
              <input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full h-11 border border-border px-3 text-xs rounded-sm outline-none focus:border-foreground"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setAuthMode("forgot-password")}
                  className="text-[11px] text-amber-600 font-medium hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <input
                type="password"
                required
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-11 border border-border px-3 text-xs rounded-sm outline-none focus:border-foreground"
              />
            </div>

            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full h-12 text-xs font-semibold uppercase tracking-[0.14em] bg-ink text-ink-foreground hover:bg-ink/90 rounded-sm mt-2"
            >
              {isSubmitting ? "Signing In..." : "Sign In"}
            </Button>

            <GoogleAuthButton
              mode="login"
              onCredential={handleGoogleCredential}
              disabled={isSubmitting}
            />

            <p className="text-[11px] text-center text-muted-foreground pt-2">
              Don't have an account?{" "}
              <button
                type="button"
                onClick={() => setAuthMode("register")}
                className="text-amber-600 font-medium hover:underline"
              >
                Create Account
              </button>
            </p>
          </form>
        )}

        {authMode === "register" && (
          <form onSubmit={handleRegister} noValidate className="space-y-4">
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={authName}
                onChange={(e) => setAuthName(e.target.value)}
                placeholder="e.g. Siddharth Sen"
                className="w-full h-11 border border-border px-3 text-xs rounded-sm outline-none focus:border-foreground"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Email Address *
              </label>
              <input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full h-11 border border-border px-3 text-xs rounded-sm outline-none focus:border-foreground"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Mobile Phone *
              </label>
              <input
                type="tel"
                required
                value={authPhone}
                onChange={(e) => setAuthPhone(e.target.value)}
                placeholder="98204 41120"
                className="w-full h-11 border border-border px-3 text-xs rounded-sm outline-none focus:border-foreground font-mono"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Create Password *
              </label>
              <input
                type="password"
                required
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full h-11 border border-border px-3 text-xs rounded-sm outline-none focus:border-foreground"
              />
            </div>

            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full h-12 text-xs font-semibold uppercase tracking-[0.14em] bg-ink text-ink-foreground hover:bg-ink/90 rounded-sm mt-2"
            >
              {isSubmitting ? "Sending OTP..." : "Register & Get OTP"}
            </Button>

            <GoogleAuthButton
              mode="signup"
              onCredential={handleGoogleCredential}
              disabled={isSubmitting}
            />

            <p className="text-[11px] text-center text-muted-foreground pt-2">
              Already have an account?{" "}
              <button
                type="button"
                onClick={() => setAuthMode("login")}
                className="text-amber-600 font-medium hover:underline"
              >
                Sign In
              </button>
            </p>
          </form>
        )}

        {authMode === "google-profile" && (
          <form onSubmit={handleGoogleCompleteProfile} noValidate className="space-y-4">
            <div className="p-3 bg-muted/40 border border-border/70 rounded flex items-center gap-2.5 text-xs">
              <div className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
              <span className="text-muted-foreground">
                Google Account Verified:{" "}
                <strong className="text-foreground font-medium">{authEmail}</strong>
              </span>
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={authName}
                onChange={(e) => setAuthName(e.target.value)}
                placeholder="e.g. Siddharth Sen"
                className="w-full h-11 border border-border px-3 text-xs rounded-sm outline-none focus:border-foreground"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Email Address (Verified by Google)
              </label>
              <input
                type="email"
                disabled
                readOnly
                value={authEmail}
                className="w-full h-11 border border-border/60 bg-muted/40 px-3 text-xs rounded-sm outline-none text-muted-foreground cursor-not-allowed"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Mobile Phone *
              </label>
              <input
                type="tel"
                required
                value={authPhone}
                onChange={(e) => setAuthPhone(e.target.value)}
                placeholder="98204 41120"
                className="w-full h-11 border border-border px-3 text-xs rounded-sm outline-none focus:border-foreground font-mono"
              />
              <span className="text-[10px] text-muted-foreground block mt-1">
                Mandatory for delivery tracking and order notifications
              </span>
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Create Password *
              </label>
              <input
                type="password"
                required
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full h-11 border border-border px-3 text-xs rounded-sm outline-none focus:border-foreground"
              />
            </div>

            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full h-12 text-xs font-semibold uppercase tracking-[0.14em] bg-ink text-ink-foreground hover:bg-ink/90 rounded-sm mt-2"
            >
              {isSubmitting ? "Completing Profile..." : "Complete Registration & Sign In"}
            </Button>

            <p className="text-[11px] text-center text-muted-foreground pt-2">
              Want to use standard registration instead?{" "}
              <button
                type="button"
                onClick={() => {
                  setGoogleCredential("");
                  setAuthMode("register");
                }}
                className="text-amber-600 font-medium hover:underline"
              >
                Back to Register
              </button>
            </p>
          </form>
        )}

        {authMode === "otp" && (
          <form onSubmit={handleVerifyOtp} noValidate className="space-y-4">
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Verification Code (OTP)
              </label>
              <input
                type="text"
                required
                maxLength={8}
                value={authOtp}
                onChange={(e) => setAuthOtp(e.target.value)}
                placeholder="Enter 6-digit code"
                className="w-full h-12 border border-border px-3 text-center text-lg tracking-widest font-mono rounded-sm outline-none focus:border-foreground"
              />
            </div>

            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full h-12 text-xs font-semibold uppercase tracking-[0.14em] bg-ink text-ink-foreground hover:bg-ink/90 rounded-sm mt-2"
            >
              {isSubmitting ? "Verifying..." : "Verify & Sign In"}
            </Button>

            <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-2">
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={isSubmitting}
                className="text-foreground hover:underline font-semibold"
              >
                Resend Code
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("login")}
                className="text-amber-600 hover:underline font-medium"
              >
                Back to Sign In
              </button>
            </div>
          </form>
        )}

        {authMode === "forgot-password" && (
          <form onSubmit={handleForgotPassword} noValidate className="space-y-4">
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Registered Email Address *
              </label>
              <input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full h-11 border border-border px-3 text-xs rounded-sm outline-none focus:border-foreground"
              />
            </div>

            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full h-12 text-xs font-semibold uppercase tracking-[0.14em] bg-ink text-ink-foreground hover:bg-ink/90 rounded-sm mt-2"
            >
              {isSubmitting ? "Sending Reset Code..." : "Send Reset Code"}
            </Button>

            <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-2">
              <button
                type="button"
                onClick={() => setAuthMode("reset-password")}
                className="text-muted-foreground hover:underline"
              >
                Have a reset code?
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("login")}
                className="text-amber-600 hover:underline font-medium"
              >
                Back to Sign In
              </button>
            </div>
          </form>
        )}

        {authMode === "reset-password" && (
          <form onSubmit={handleResetPassword} noValidate className="space-y-4">
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Email Address *
              </label>
              <input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full h-11 border border-border px-3 text-xs rounded-sm outline-none focus:border-foreground"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                6-Digit Reset Code (OTP) *
              </label>
              <input
                type="text"
                required
                maxLength={8}
                value={resetOtp}
                onChange={(e) => setResetOtp(e.target.value)}
                placeholder="Enter 6-digit code"
                className="w-full h-12 border border-border px-3 text-center text-lg tracking-widest font-mono rounded-sm outline-none focus:border-foreground"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                New Password *
              </label>
              <input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full h-11 border border-border px-3 text-xs rounded-sm outline-none focus:border-foreground"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Confirm New Password *
              </label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full h-11 border border-border px-3 text-xs rounded-sm outline-none focus:border-foreground"
              />
            </div>

            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full h-12 text-xs font-semibold uppercase tracking-[0.14em] bg-ink text-ink-foreground hover:bg-ink/90 rounded-sm mt-2"
            >
              {isSubmitting ? "Resetting Password..." : "Reset Password & Sign In"}
            </Button>

            <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-2">
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={isSubmitting}
                className="text-foreground hover:underline font-semibold"
              >
                Resend Code
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("login")}
                className="text-amber-600 hover:underline font-medium"
              >
                Back to Sign In
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
