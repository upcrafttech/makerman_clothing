import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Check,
  CreditCard,
  Heart,
  LogOut,
  MapPin,
  Package,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
  ExternalLink,
  User,
  Clock,
  ChevronDown,
  ChevronUp,
  Copy,
  CheckCircle2,
  FileText,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { MakermanLogo } from "@/components/layout/makerman-logo";
import { ProductCard } from "@/components/product/product-card";
import { Button } from "@/components/ui/button";
import { formatINR, formatOrderId } from "@/lib/format";
import { useShop } from "@/lib/shop-store";
import { cn } from "@/lib/utils";
import { productService } from "@/services";
import { authStore } from "@/lib/auth-store";
import { getRegisteredProduct } from "@/lib/adapters";
import { optimizeImageUrl, PRODUCT_IMAGE_WIDTH } from "@/lib/cloudinary";
import { StorefrontLocationSelector } from "@/components/common/storefront-location-selector";
import { GoogleAuthButton } from "@/components/common/google-auth-button";
import { parseGoogleJwt } from "@/lib/google-auth";
import { ApiError } from "@/lib/api-client";
import {
  useLogin,
  useRegister,
  useVerifyOtp,
  useResendOtp,
  useForgotPassword,
  useResetPassword,
  useGoogleLogin,
  useGoogleRegister,
  useOrders,
  useApiWishlist,
  useCustomerAddresses,
  useCreateCustomerAddress,
  useDeleteCustomerAddress,
  useSetDefaultCustomerAddress,
  useDeliveryConfig,
} from "@/hooks/use-api";
import type { Address, Order } from "@/types";

/** Status the Google login endpoint returns when no account exists yet for the Google email. */
const HTTP_STATUS_NOT_FOUND = 404;

export const Route = createFileRoute("/account")({
  head: () => ({
    meta: [
      { title: "Account & Orders — MAKERMAN | Feeling Happiness" },
      { name: "description", content: "Manage your Makerman orders, saved addresses, and profile." },
      { property: "og:title", content: "My Account — Makerman Clothing" },
    ],
  }),
  component: AccountPage,
});

export function AccountPage() {
  const {
    session,
    signIn,
    signOut,
    orders,
    addresses,
    wishlist,
    saveAddress,
    deleteAddress,
    setDefaultAddress,
  } = useShop();

  const [activeTab, setActiveTab] = useState<"overview" | "orders" | "addresses" | "profile" | "favorites">("overview");
  const [authMode, setAuthMode] = useState<
    "login" | "register" | "otp" | "google-profile" | "forgot-password" | "reset-password"
  >("login");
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
  const { data: apiOrdersData } = useOrders();
  const { data: apiWishlistData } = useApiWishlist();
  const { data: apiAddresses, isLoading: isAddressesLoading } = useCustomerAddresses();
  const createAddressMutation = useCreateCustomerAddress();
  const deleteAddressMutation = useDeleteCustomerAddress();
  const setDefaultAddressMutation = useSetDefaultCustomerAddress();
  const { data: deliveryConfig } = useDeliveryConfig();

  const currentAddresses = (session && apiAddresses ? apiAddresses : addresses).filter(
    (a) => a.id !== "addr-1" && a.id !== "addr-2" && a.fullName !== "Aarav Deshpande",
  );

  const [isAddingAddress, setIsAddingAddress] = useState(false);
  const [newAddr, setNewAddr] = useState<Partial<Address>>({
    fullName: "",
    phone: "",
    line1: "",
    line2: "",
    city: "",
    state: "",
    pincode: "",
  });

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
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
      const res = await loginMutation.mutateAsync({
        email: trimmedEmail,
        password: authPassword,
      });
      authStore.set(res);
      signIn(res.email, res.name);
      toast.success("Welcome back", { description: res.name });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Invalid credentials";
      toast.error("Sign in failed", { description: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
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
      const res = await registerMutation.mutateAsync({
        name: authName.trim(),
        email: trimmedEmail,
        password: authPassword,
        phone: cleanedPhone,
      });
      if (res?.verificationRequired === false && res?.auth) {
        authStore.set(res.auth);
        signIn(res.auth.email, res.auth.name);
        toast.success("Account created successfully", { description: `Welcome ${res.auth.name}` });
      } else {
        setAuthMode("otp");
        toast.success("Verification code sent", {
          description: `Check your inbox at ${trimmedEmail}`,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Registration failed";
      toast.error("Registration failed", { description: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authOtp.trim()) {
      toast.error("Please enter the verification OTP");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await verifyOtpMutation.mutateAsync({
        email: authEmail.trim(),
        otp: authOtp.trim(),
      });
      authStore.set(res);
      signIn(res.email, res.name);
      toast.success("Account verified", { description: `Welcome ${res.name}` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Invalid OTP code";
      toast.error("Verification failed", { description: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (!authEmail) return;
    setIsSubmitting(true);
    try {
      await resendOtpMutation.mutateAsync({ email: authEmail.trim() });
      toast.success("New verification code sent", {
        description: `Check your inbox at ${authEmail}`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to resend code";
      toast.error("Resend failed", { description: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = authEmail.trim().toLowerCase();
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      toast.error("Please enter a valid email address");
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await forgotPasswordMutation.mutateAsync({ email: trimmedEmail });
      toast.success("Reset code sent", {
        description: res.message || `If ${trimmedEmail} is registered, a reset code was sent.`,
      });
      setAuthMode("reset-password");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to send reset code";
      toast.error("Request failed", { description: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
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
      const res = await resetPasswordMutation.mutateAsync({
        email: trimmedEmail,
        otp: resetOtp.trim(),
        newPassword,
      });
      toast.success("Password reset successful", {
        description: res.message || "You can now sign in with your new password.",
      });
      setAuthPassword(newPassword);
      setResetOtp("");
      setNewPassword("");
      setConfirmPassword("");
      setAuthMode("login");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to reset password";
      toast.error("Reset failed", { description: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Handles a Google credential from either the Sign In or the Create Account Google button.
   * Always tries to sign in first, so an existing account is signed in directly.
   * Only when the backend answers 404 (no account for this Google email) does it open the
   * "complete your profile" form. Any other failure (e.g. 403 email linked to another Google
   * account or a staff account, 409 Google sign-in disabled, invalid token) shows the backend's
   * message instead of wrongly asking an existing customer to register again.
   */
  const handleGoogleCredential = async (credential: string) => {
    setIsSubmitting(true);
    try {
      const googleAuthResponse = await googleLoginMutation.mutateAsync({ credential });
      authStore.set(googleAuthResponse);
      signIn(googleAuthResponse.email, googleAuthResponse.name);
      toast.success("Welcome back", { description: googleAuthResponse.name });
    } catch (googleLoginError: unknown) {
      const isAccountMissing =
        googleLoginError instanceof ApiError && googleLoginError.httpStatus === HTTP_STATUS_NOT_FOUND;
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
        const googleLoginErrorMessage = googleLoginError instanceof Error ? googleLoginError.message : "";
        toast.error("Google sign-in failed", { description: googleLoginErrorMessage || "Please try again" });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleCompleteProfile = async (e: React.FormEvent) => {
    e.preventDefault();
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
      const res = await googleRegisterMutation.mutateAsync({
        credential: googleCredential,
        name: authName.trim(),
        phone: cleanedPhone,
        password: authPassword,
      });
      authStore.set(res);
      signIn(res.email, res.name);
      toast.success("Registration complete", { description: `Welcome ${res.name}` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to complete registration";
      toast.error("Registration failed", { description: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !newAddr.fullName?.trim() ||
      !newAddr.line1?.trim() ||
      !newAddr.city?.trim() ||
      !newAddr.state?.trim() ||
      !newAddr.pincode?.trim()
    ) {
      toast.error("Please fill in all required address fields.");
      return;
    }

    const cleanPhone = (newAddr.phone ?? "").replace(/\D/g, "").slice(-10);
    if (!cleanPhone || cleanPhone.length !== 10) {
      toast.error("Please enter a valid 10-digit mobile number");
      return;
    }

    const cleanPincode = (newAddr.pincode ?? "").replace(/\D/g, "").slice(0, 6);
    if (!cleanPincode || cleanPincode.length !== 6) {
      toast.error("Please enter a valid 6-digit PIN code");
      return;
    }

    setIsSubmitting(true);
    try {
      if (session && authStore.getToken()) {
        await createAddressMutation.mutateAsync({
          recipientName: newAddr.fullName.trim(),
          phone: cleanPhone,
          addressLine1: newAddr.line1.trim(),
          addressLine2: newAddr.line2 ? newAddr.line2.trim() : null,
          city: newAddr.city.trim(),
          state: newAddr.state.trim(),
          country: "India",
          pincode: cleanPincode,
          addressType: "HOME",
          isDefault: currentAddresses.length === 0,
        });
      } else {
        const addr: Address = {
          id: `addr-${Date.now()}`,
          fullName: newAddr.fullName.trim(),
          phone: cleanPhone,
          line1: newAddr.line1.trim(),
          line2: newAddr.line2 ? newAddr.line2.trim() : undefined,
          city: newAddr.city.trim(),
          state: newAddr.state.trim(),
          pincode: cleanPincode,
          isDefault: currentAddresses.length === 0,
        };
        saveAddress(addr);
      }

      setIsAddingAddress(false);
      setNewAddr({ fullName: "", phone: "", line1: "", line2: "", city: "", state: "", pincode: "" });
      toast.success("New delivery address saved.");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to save address";
      toast.error("Could not save address", { description: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSetDefaultAddress = async (id: string) => {
    try {
      if (session && authStore.getToken() && !id.startsWith("addr-")) {
        await setDefaultAddressMutation.mutateAsync(id);
      }
      setDefaultAddress(id);
      toast.success("Default address updated");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to update default address";
      toast.error("Error", { description: msg });
    }
  };

  const handleDeleteAddress = async (id: string) => {
    try {
      if (session && authStore.getToken() && !id.startsWith("addr-")) {
        await deleteAddressMutation.mutateAsync(id);
      }
      deleteAddress(id);
      toast.success("Address removed");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to delete address";
      toast.error("Error", { description: msg });
    }
  };

  // If not logged in, show elegant auth card (Login, Register, OTP verification)
  if (!session) {
    return (
      <div className="min-h-[75vh] bg-background py-16 md:py-24">
        <div className="container-page max-w-md mx-auto">
          <div className="text-center mb-8 space-y-3">
            <MakermanLogo size="sm" className="mx-auto" />
            <p className="eyebrow text-amber-600 font-semibold tracking-widest pt-2">
              Client Portal
            </p>
            <h1 className="font-display text-3xl sm:text-4xl text-foreground font-normal">
              {authMode === "login"
                ? "Sign In to Makerman"
                : authMode === "register"
                  ? "Create Your Account"
                  : authMode === "google-profile"
                    ? "Complete Your Profile"
                    : authMode === "forgot-password"
                      ? "Reset Password"
                      : authMode === "reset-password"
                        ? "Set New Password"
                        : "Verify Your Email"}
            </h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {authMode === "otp"
                ? `Enter the 6-digit one-time code sent to ${authEmail}`
                : authMode === "google-profile"
                  ? "Connected via Google. Enter your mobile phone and set a password to finish."
                  : authMode === "forgot-password"
                    ? "Enter your registered email address and we'll send a 6-digit reset code."
                    : authMode === "reset-password"
                      ? `Enter the 6-digit reset code sent to ${authEmail} and your new password.`
                      : "Track orders, access saved favorites, and manage your wardrobe."}
            </p>
          </div>

          <div className="border border-border p-6 sm:p-8 bg-background rounded-sm shadow-soft space-y-4 overflow-hidden">
            {/* Mode Tabs */}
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

            {/* Form: LOGIN */}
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

            {/* Form: REGISTER */}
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

            {/* Form: GOOGLE PROFILE COMPLETION */}
            {authMode === "google-profile" && (
              <form onSubmit={handleGoogleCompleteProfile} noValidate className="space-y-4">
                <div className="p-3 bg-muted/40 border border-border/70 rounded flex items-center gap-2.5 text-xs">
                  <div className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                  <span className="text-muted-foreground">
                    Google Account Verified: <strong className="text-foreground font-medium">{authEmail}</strong>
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

            {/* Form: VERIFY OTP */}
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

            {/* Form: FORGOT PASSWORD */}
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

            {/* Form: RESET PASSWORD */}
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
      </div>
    );
  }

  const liveUser = authStore.get();
  const liveOrders = apiOrdersData?.content;
  const effectiveOrders: Order[] = (session && authStore.getToken()) || liveOrders
    ? (liveOrders ?? []).map((o) => {
        const orderDate = new Date(o.createdAt || Date.now());
        const expectedDate = new Date(orderDate.getTime() + 4 * 24 * 60 * 60 * 1000);
        const formattedExpected = expectedDate.toLocaleDateString("en-IN", {
          weekday: "short",
          month: "short",
          day: "numeric",
          year: "numeric",
        });

        const configuredEstimate = deliveryConfig?.standardEstimate || "3–5 business days";

        return {
          id: o.id,
          orderNumber: o.orderNumber,
          date: orderDate.toLocaleDateString("en-IN", {
            month: "short",
            day: "numeric",
            year: "numeric",
          }),
          status: (o.status || "Order Placed") as Order["status"],
          deliveryDate: `Estimated ${configuredEstimate}`,
          expectedArrivalDate: formattedExpected,
          paymentMethod: o.paymentMethod || "Online Payment",
          address: {
            id: `addr-${o.id}`,
            fullName: o.customerName || liveUser?.name || "Customer",
            phone: o.customerPhone || liveUser?.phone || "+91 98204 41120",
            line1: o.shippingAddress || "Kamala Mills, Mumbai (400013)",
            city: "Mumbai",
            state: "Maharashtra",
            pincode: "400013",
            isDefault: true,
          },
          items: (o.items || []).map((it) => {
            const registered = getRegisteredProduct(it.productId) ?? productService.bySlug(it.productId);
            const resolvedImg =
              optimizeImageUrl(it.imageUrl, PRODUCT_IMAGE_WIDTH) ||
              registered?.images?.[0] ||
              "/images/p-shirt-1.jpg";
            const targetId = registered?.id || registered?.slug || it.productId;
            return {
              productSlug: targetId,
              productId: targetId,
              name: it.productName || registered?.name || "Makerman Garment",
              size: it.sizeLabel || "Regular",
              color: it.colorName || "Standard",
              quantity: it.quantity,
              price: it.price,
              imageUrl: resolvedImg,
            };
          }),
          subtotal: o.totalAmount,
          shipping: 0,
          tax: 0,
          total: o.totalAmount,
          shipmentStatus: o.shipmentStatus,
          awbCode: o.awbCode,
          courierName: o.courierName,
          trackingUrl: o.trackingUrl,
          currentLocation: o.currentLocation,
        };
      })
    : orders.filter((o) => !o.id.startsWith("AVL2026"));

  const favoriteProducts = wishlist
    .map((slug) => getRegisteredProduct(slug) ?? productService.bySlug(slug))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  const handleSignOut = () => {
    authStore.clear();
    signOut();
    toast("Signed out of Makerman account");
  };

  return (
    <div className="min-h-screen bg-background py-10 md:py-16">
      <div className="container-page max-w-5xl">
        {/* User Greeting & Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between border-b border-border/80 pb-6 mb-8 gap-4">
          <div>
            <p className="eyebrow text-amber-600 font-semibold tracking-widest">
              Makerman Client Concierge
            </p>
            <h1 className="font-display text-3xl sm:text-4xl text-foreground font-normal mt-1">
              Welcome, {liveUser?.name ? liveUser.name.split(" ")[0] : session.firstName}
            </h1>
            <p className="text-xs text-muted-foreground mt-1">
              Signed in as <span className="font-mono text-foreground">{session.email}</span>
            </p>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors self-start sm:self-auto"
          >
            <LogOut className="h-4 w-4" /> Sign Out
          </button>
        </div>

        {/* Tab Navigation (Overview, Orders, Addresses, Profile, Favorites) */}
        <div className="flex border-b border-border/70 overflow-x-auto no-scrollbar gap-1 sm:gap-2 mb-8">
          {[
            { id: "overview", label: "Overview" },
            { id: "orders", label: `Orders (${effectiveOrders.length})` },
            { id: "addresses", label: "Addresses" },
            { id: "profile", label: "Profile" },
            { id: "favorites", label: `Favorites (${wishlist.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={cn(
                "h-11 px-4 text-xs font-semibold uppercase tracking-wider whitespace-nowrap transition-all border-b-2",
                activeTab === tab.id
                  ? "border-foreground text-foreground font-bold"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab 1: Overview */}
        {activeTab === "overview" && (
          <div className="space-y-8 animate-in fade-in-50">
            {/* Quick Stat Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-5 border border-border rounded-sm bg-[#FAF8F5]">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Orders</p>
                <p className="font-display text-2xl font-semibold text-foreground mt-2">{effectiveOrders.length}</p>
                <button
                  type="button"
                  onClick={() => setActiveTab("orders")}
                  className="mt-3 text-xs text-amber-600 font-medium hover:underline inline-flex items-center gap-1"
                >
                  View order history →
                </button>
              </div>

              <div className="p-5 border border-border rounded-sm bg-[#FAF8F5]">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Saved Favorites</p>
                <p className="font-display text-2xl font-semibold text-foreground mt-2">{wishlist.length}</p>
                <button
                  type="button"
                  onClick={() => setActiveTab("favorites")}
                  className="mt-3 text-xs text-amber-600 font-medium hover:underline inline-flex items-center gap-1"
                >
                  View saved garments →
                </button>
              </div>

              <div className="p-5 border border-border rounded-sm bg-[#FAF8F5]">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Saved Addresses</p>
                <p className="font-display text-2xl font-semibold text-foreground mt-2">{currentAddresses.length}</p>
                <button
                  type="button"
                  onClick={() => setActiveTab("addresses")}
                  className="mt-3 text-xs text-amber-600 font-medium hover:underline inline-flex items-center gap-1"
                >
                  Manage addresses →
                </button>
              </div>
            </div>

            {/* Recent Order Preview */}
            {effectiveOrders.length > 0 && (
              <div className="border border-border p-6 rounded-sm bg-background">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-display text-lg font-normal">Recent Order</h3>
                  <span className="text-xs px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded-xs font-semibold">
                    {effectiveOrders[0]?.status}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground space-y-1">
                  <p>Order ID: <strong className="text-foreground font-mono font-semibold">{formatOrderId(effectiveOrders[0]?.id, effectiveOrders[0]?.orderNumber)}</strong> · Placed on {effectiveOrders[0]?.date}</p>
                  <p>Total: <strong className="text-foreground font-semibold">{formatINR(effectiveOrders[0]?.total ?? 0)}</strong></p>
                </div>
                <div className="mt-4 pt-4 border-t border-border/60">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setActiveTab("orders")}
                    className="text-xs uppercase tracking-wider"
                  >
                    View All Orders
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Orders */}
        {activeTab === "orders" && (
          <div className="space-y-6 animate-in fade-in-50">
            {effectiveOrders.length === 0 ? (
              <div className="py-16 text-center border border-dashed border-border rounded-sm p-6">
                <Package className="h-8 w-8 text-muted-foreground mx-auto mb-3" />
                <p className="font-display text-xl">No orders yet</p>
                <p className="text-xs text-muted-foreground mt-1">Your placed garments will appear here.</p>
                <Button asChild className="mt-6 text-xs uppercase tracking-wider bg-ink text-ink-foreground">
                  <Link to="/store">Explore Store</Link>
                </Button>
              </div>
            ) : (
              <div className="space-y-6">
                {effectiveOrders.map((order) => {
                  const trackingUrl = order.trackingUrl || (order.awbCode ? `https://shiprocket.co/tracking/${order.awbCode}` : null);
                  const isDelivered = order.status.toUpperCase() === "DELIVERED" || order.shipmentStatus?.toUpperCase() === "DELIVERED";
                  const isShipped = ["SHIPPED", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED"].includes(order.shipmentStatus?.toUpperCase() || "") || ["SHIPPED", "DELIVERED"].includes(order.status.toUpperCase());
                  const isPacked = ["PACKED", "PICKED_UP", "SHIPPED", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED"].includes(order.shipmentStatus?.toUpperCase() || "") || ["CONFIRMED", "SHIPPED", "DELIVERED"].includes(order.status.toUpperCase());

                  return (
                    <div key={order.id} className="border border-border rounded-sm bg-background overflow-hidden shadow-xs">
                      {/* Order Header */}
                      <div className="p-4 sm:p-5 bg-[#FAF8F5] border-b border-border flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="text-muted-foreground">Order:</span>
                          <strong className="text-foreground font-mono font-bold tracking-wider text-sm">
                            {formatOrderId(order.id, order.orderNumber)}
                          </strong>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(formatOrderId(order.id, order.orderNumber));
                              toast.success("Order ID copied to clipboard");
                            }}
                            className="p-1 text-muted-foreground hover:text-foreground transition-colors"
                            title="Copy Order ID"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <span className="text-muted-foreground ml-2 hidden sm:inline">·</span>
                          <span className="text-muted-foreground hidden sm:inline">Placed on {order.date}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="px-2.5 py-0.5 rounded-xs bg-emerald-100 text-emerald-800 font-semibold text-[11px] uppercase tracking-wider">
                            {order.status}
                          </span>
                          <span className="font-display text-sm font-semibold text-foreground">
                            {formatINR(order.total)}
                          </span>
                        </div>
                      </div>

                      {/* Prominent Estimated Delivery Time & Tracking Bar */}
                      <div className="p-4 bg-muted/30 border-b border-border flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2.5">
                          <span className="p-2 rounded-full bg-amber-500/15 text-amber-700">
                            <Clock className="h-4 w-4" />
                          </span>
                          <div>
                            <p className="font-semibold text-foreground flex items-center gap-1.5">
                              <span>Estimated Delivery:</span>
                              <span className="text-emerald-700 font-bold">{order.deliveryDate}</span>
                            </p>
                            {order.expectedArrivalDate && (
                              <p className="text-[11px] text-muted-foreground">
                                Expected to arrive by <strong className="text-foreground">{order.expectedArrivalDate}</strong>
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Live Tracking Link */}
                        <div>
                          {trackingUrl ? (
                            <a
                              href={trackingUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm bg-ink text-ink-foreground font-semibold text-xs hover:bg-ink/90 transition-colors shadow-xs"
                            >
                              <Truck className="h-3.5 w-3.5" />
                              <span>Track Package {order.awbCode ? `(AWB: ${order.awbCode})` : ""}</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-secondary/50 text-muted-foreground text-[11px]">
                              <Package className="h-3.5 w-3.5 text-amber-600" />
                              <span>Tracking link generated once dispatched</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Order Lifecycle Progress Stepper */}
                      <div className="px-5 py-4 border-b border-border bg-background">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                          Order Progress
                        </p>
                        <div className="grid grid-cols-4 gap-2 text-center">
                          {[
                            { label: "Order Placed", done: true, sub: order.date },
                            { label: "Confirmed & Packed", done: isPacked, sub: isPacked ? "Ready" : "In Progress" },
                            { label: "Shipped", done: isShipped, sub: order.courierName || "Courier Dispatch" },
                            { label: "Delivered", done: isDelivered, sub: isDelivered ? "Delivered" : "Pending" },
                          ].map((step, sIdx) => (
                            <div key={sIdx} className="space-y-1.5">
                              <div
                                className={cn(
                                  "h-2 rounded-full transition-all duration-300",
                                  step.done ? "bg-emerald-600" : "bg-muted"
                                )}
                              />
                              <div>
                                <span className={cn(
                                  "text-[11px] tracking-tight block leading-tight",
                                  step.done ? "font-semibold text-foreground" : "text-muted-foreground"
                                )}>
                                  {step.label}
                                </span>
                                <span className="text-[10px] text-muted-foreground block font-mono">
                                  {step.sub}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Order Items with Clickable Garment Cards */}
                      <div className="p-5">
                        <div className="flex items-center justify-between pb-3 border-b border-border/60">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                            Garments Ordered ({order.items.length})
                          </p>
                          <span className="text-[10px] text-muted-foreground hidden sm:inline">
                            Click any garment to view details
                          </span>
                        </div>
                        <div className="divide-y divide-border/60">
                          {order.items.map((item, idx) => {
                            const productRouteId = item.productId || item.productSlug;
                            return (
                              <div key={idx} className="py-3.5 flex items-center justify-between gap-4 group">
                                <div className="flex items-center gap-3.5 min-w-0">
                                  <Link
                                    to="/product/$id"
                                    params={{ id: productRouteId }}
                                    className="h-14 w-12 shrink-0 rounded-xs overflow-hidden bg-secondary border border-border/80 block hover:opacity-90 transition-opacity"
                                  >
                                    <img
                                      src={item.imageUrl || "/images/p-shirt-1.jpg"}
                                      alt={item.name}
                                      className="h-full w-full object-cover"
                                      onError={(e) => {
                                        (e.target as HTMLImageElement).src = "/images/p-shirt-1.jpg";
                                      }}
                                    />
                                  </Link>
                                  <div className="min-w-0">
                                    <Link
                                      to="/product/$id"
                                      params={{ id: productRouteId }}
                                      className="font-semibold text-xs sm:text-sm text-foreground hover:text-amber-800 hover:underline flex items-center gap-1.5 transition-colors truncate"
                                    >
                                      <span className="truncate">{item.name}</span>
                                      <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground opacity-50 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                                    </Link>
                                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                      <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-medium bg-secondary text-foreground rounded-xs border border-border/60">
                                        Size: {item.size}
                                      </span>
                                      <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-medium bg-secondary text-foreground rounded-xs border border-border/60">
                                        Color: {item.color}
                                      </span>
                                      <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-medium bg-secondary text-foreground rounded-xs border border-border/60">
                                        Qty: {item.quantity}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                                <div className="text-right shrink-0">
                                  <span className="font-semibold text-xs sm:text-sm text-foreground block font-mono">
                                    {formatINR(item.price * item.quantity)}
                                  </span>
                                  {item.quantity > 1 && (
                                    <span className="text-[10px] text-muted-foreground block font-mono">
                                      ({formatINR(item.price)} each)
                                    </span>
                                  )}
                                  <Link
                                    to="/product/$id"
                                    params={{ id: productRouteId }}
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 hover:text-amber-900 hover:underline mt-1"
                                  >
                                    <span>View Piece</span>
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </Link>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Delivery Address & Payment Breakdown Details */}
                      <div className="p-5 border-t border-border bg-[#FAF8F5]/60 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                        {/* Delivery Address */}
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <MapPin className="h-3.5 w-3.5 text-primary" /> Delivery Address
                          </p>
                          <p className="font-semibold text-foreground">{order.address?.fullName || liveUser?.name || "Customer"}</p>
                          <p className="text-muted-foreground text-[11px] leading-relaxed">
                            {order.address?.line1 || "Kamala Mills, Mumbai (400013)"}
                          </p>
                          {order.address?.phone && (
                            <p className="text-[11px] text-muted-foreground font-mono">
                              Phone: <strong className="text-foreground">{order.address.phone}</strong>
                            </p>
                          )}
                        </div>

                        {/* Payment & Financial Summary */}
                        <div className="space-y-1.5 sm:border-l sm:border-border sm:pl-4">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <CreditCard className="h-3.5 w-3.5 text-primary" /> Payment Summary
                          </p>
                          <div className="space-y-1 text-[11px]">
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">Payment Method:</span>
                              <strong className="text-foreground">{order.paymentMethod}</strong>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">Delivery Charges:</span>
                              <strong className="text-emerald-700">Complimentary</strong>
                            </div>
                            <div className="flex justify-between pt-1 border-t border-border/60 text-xs">
                              <span className="font-semibold text-foreground">Total Paid / Payable:</span>
                              <strong className="font-display font-semibold text-foreground">{formatINR(order.total)}</strong>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Addresses */}
        {activeTab === "addresses" && (
          <div className="space-y-6 animate-in fade-in-50">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xl font-normal">Delivery Addresses</h3>
              {!isAddingAddress && (
                <Button
                  onClick={() => setIsAddingAddress(true)}
                  size="sm"
                  className="text-xs uppercase tracking-wider bg-ink text-ink-foreground"
                >
                  <Plus className="h-3.5 w-3.5 mr-1" /> Add Address
                </Button>
              )}
            </div>

            {isAddingAddress && (
              <form onSubmit={handleCreateAddress} className="border border-border p-6 rounded-sm bg-[#FAF8F5] space-y-4 text-xs">
                <p className="font-semibold text-foreground uppercase tracking-wider text-xs">New Delivery Address</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] font-semibold text-muted-foreground block mb-1">Full Name *</label>
                    <input
                      type="text"
                      required
                      value={newAddr.fullName}
                      onChange={(e) => setNewAddr({ ...newAddr, fullName: e.target.value })}
                      className="w-full h-10 border border-border px-3 rounded-sm bg-background"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-muted-foreground block mb-1">Contact Phone *</label>
                    <input
                      type="tel"
                      required
                      value={newAddr.phone}
                      onChange={(e) => setNewAddr({ ...newAddr, phone: e.target.value })}
                      placeholder="+91 98204 00000"
                      className="w-full h-10 border border-border px-3 rounded-sm bg-background font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-semibold text-muted-foreground block mb-1">Street Address *</label>
                    <input
                      type="text"
                      required
                      value={newAddr.line1}
                      onChange={(e) => setNewAddr({ ...newAddr, line1: e.target.value })}
                      className="w-full h-10 border border-border px-3 rounded-sm bg-background"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-semibold text-muted-foreground block mb-1">Area / Locality</label>
                    <input
                      type="text"
                      value={newAddr.line2}
                      onChange={(e) => setNewAddr({ ...newAddr, line2: e.target.value })}
                      className="w-full h-10 border border-border px-3 rounded-sm bg-background"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <StorefrontLocationSelector
                      country={newAddr.country || "India"}
                      state={newAddr.state || ""}
                      city={newAddr.city || ""}
                      pincode={newAddr.pincode || ""}
                      onCountryChange={(country) => setNewAddr((prev) => ({ ...prev, country }))}
                      onStateChange={(state) => setNewAddr((prev) => ({ ...prev, state }))}
                      onCityChange={(city) => setNewAddr((prev) => ({ ...prev, city }))}
                      onPincodeChange={(pincode) => setNewAddr((prev) => ({ ...prev, pincode }))}
                      showCountry={false}
                      showPincode={true}
                    />
                  </div>
                </div>

                <div className="flex gap-3 pt-2">
                  <Button type="submit" size="sm" className="bg-ink text-ink-foreground text-xs uppercase tracking-wider">
                    Save Address
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => setIsAddingAddress(false)} className="text-xs uppercase tracking-wider">
                    Cancel
                  </Button>
                </div>
              </form>
            )}

            {isAddressesLoading && (
              <div className="py-8 text-center text-xs text-muted-foreground animate-pulse">
                Loading saved delivery addresses...
              </div>
            )}

            {!isAddressesLoading && currentAddresses.length === 0 && !isAddingAddress && (
              <div className="border border-dashed border-border p-8 rounded-sm text-center bg-[#FAF8F5]/60 space-y-2">
                <MapPin className="h-6 w-6 text-muted-foreground/60 mx-auto" />
                <p className="text-sm font-semibold text-foreground">No saved addresses yet</p>
                <p className="text-xs text-muted-foreground">Add your delivery address for faster checkout.</p>
                <Button
                  onClick={() => setIsAddingAddress(true)}
                  size="sm"
                  className="text-xs uppercase tracking-wider bg-ink text-ink-foreground mt-2"
                >
                  <Plus className="h-3.5 w-3.5 mr-1" /> Add Address
                </Button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {currentAddresses.map((addr) => (
                <div key={addr.id} className="border border-border p-5 rounded-sm bg-background relative flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between">
                      <p className="font-semibold text-foreground text-sm">{addr.fullName}</p>
                      {addr.isDefault && (
                        <span className="text-[10px] bg-secondary px-2 py-0.5 rounded-xs font-semibold">
                          Default Address
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-2">{addr.line1}</p>
                    {addr.line2 && <p className="text-xs text-muted-foreground">{addr.line2}</p>}
                    <p className="text-xs text-muted-foreground">{addr.city}, {addr.state} — {addr.pincode}</p>
                    <p className="text-xs text-muted-foreground mt-1 font-mono">Mobile: {addr.phone}</p>
                  </div>

                  <div className="flex items-center gap-3 pt-4 mt-4 border-t border-border/60 text-xs">
                    {!addr.isDefault && (
                      <button
                        type="button"
                        onClick={() => handleSetDefaultAddress(addr.id)}
                        className="text-amber-600 hover:underline font-medium"
                      >
                        Set as Default
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteAddress(addr.id)}
                      className="text-muted-foreground hover:text-destructive transition-colors ml-auto"
                      aria-label="Delete address"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 4: Profile */}
        {activeTab === "profile" && (
          <div className="max-w-xl border border-border p-6 rounded-sm bg-background space-y-5 animate-in fade-in-50">
            <h3 className="font-display text-xl font-normal">Personal Profile</h3>
            <div className="space-y-4 text-xs">
              <div>
                <label className="text-[11px] font-semibold text-muted-foreground block mb-1 uppercase tracking-wider">
                  Full Name
                </label>
                <input
                  type="text"
                  defaultValue={`${session.firstName} ${session.lastName}`}
                  className="w-full h-11 border border-border px-3 rounded-sm bg-background font-medium"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-muted-foreground block mb-1 uppercase tracking-wider">
                  Email Address
                </label>
                <input
                  type="email"
                  defaultValue={session.email}
                  disabled
                  className="w-full h-11 border border-border px-3 rounded-sm bg-secondary/50 font-mono text-muted-foreground"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-muted-foreground block mb-1 uppercase tracking-wider">
                  Primary Mobile (+91)
                </label>
                <input
                  type="tel"
                  defaultValue="+91 98204 41120"
                  className="w-full h-11 border border-border px-3 rounded-sm bg-background font-mono"
                />
              </div>

              <Button
                type="button"
                onClick={() => toast.success("Profile preferences updated")}
                className="h-11 px-6 text-xs font-semibold uppercase tracking-wider bg-ink text-ink-foreground"
              >
                Save Changes
              </Button>
            </div>
          </div>
        )}

        {/* Tab 5: Favorites */}
        {activeTab === "favorites" && (
          <div className="space-y-6 animate-in fade-in-50">
            {favoriteProducts.length === 0 ? (
              <div className="py-16 text-center border border-dashed border-border rounded-sm p-6">
                <Heart className="h-8 w-8 text-amber-500/40 mx-auto mb-3" />
                <p className="font-display text-xl">Your favourites are waiting.</p>
                <p className="text-xs text-muted-foreground mt-1">Explore our garments to curate your wardrobe.</p>
                <Button asChild className="mt-6 text-xs uppercase tracking-wider bg-ink text-ink-foreground">
                  <Link to="/store">Explore Store</Link>
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
                {favoriteProducts.map((p) => (
                  <ProductCard key={p.slug} product={p} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
