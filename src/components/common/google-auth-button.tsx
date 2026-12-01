import React, { useEffect, useRef, useState } from "react";
import { loadGoogleScript } from "@/lib/google-auth";
import { useGoogleAuthConfig } from "@/hooks/use-api";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { Loader2 } from "lucide-react";

interface GoogleAuthButtonProps {
  mode: "login" | "signup";
  onCredential: (credential: string) => void | Promise<void>;
  disabled?: boolean;
}

/**
 * Renders the official four-colour Google "G" mark at 16x16px.
 * Colours are fixed per Google branding guidelines and are never re-themed.
 */
function GoogleLogoIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

/**
 * Renders a theme-matched Google Sign-In / Sign-Up button backed by an invisible
 * Google Identity Services (GIS) iframe overlay so clicks still yield a verified ID token.
 * Hides completely when Google auth is disabled or unconfigured for the business.
 */
export function GoogleAuthButton({ mode, onCredential, disabled }: GoogleAuthButtonProps) {
  const { data: config, isLoading: isConfigLoading } = useGoogleAuthConfig();
  const [scriptLoaded, setScriptLoaded] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const buttonContainerRef = useRef<HTMLDivElement>(null);
  const onCredentialRef = useRef(onCredential);

  useEffect(() => {
    onCredentialRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    if (!config?.enabled || !config.clientId) return;

    let isMounted = true;
    loadGoogleScript().then((loaded) => {
      if (isMounted) setScriptLoaded(loaded);
    });

    return () => {
      isMounted = false;
    };
  }, [config?.enabled, config?.clientId]);

  // Initialize GIS once when script and client ID are available
  useEffect(() => {
    if (!scriptLoaded || !config?.clientId) return;
    if (typeof window === "undefined" || !window.google?.accounts?.id) return;

    try {
      window.google.accounts.id.initialize({
        client_id: config.clientId,
        callback: async (response) => {
          if (response?.credential) {
            setIsProcessing(true);
            try {
              await onCredentialRef.current(response.credential);
            } finally {
              setIsProcessing(false);
            }
          }
        },
        auto_select: false,
        cancel_on_tap_outside: true,
      });
    } catch (err) {
      console.error("Failed to initialize Google Auth", err);
    }
  }, [scriptLoaded, config?.clientId]);

  // Dynamically render Google button to fit container width exactly
  useEffect(() => {
    if (!scriptLoaded || !config?.clientId || !buttonContainerRef.current) return;
    if (typeof window === "undefined" || !window.google?.accounts?.id) return;

    const container = buttonContainerRef.current;

    const renderButton = () => {
      if (!container || !window.google?.accounts?.id) return;
      const availableWidth = container.clientWidth || container.parentElement?.clientWidth || 280;
      // Google GIS requires width between 200px and 400px
      const buttonWidth = Math.max(200, Math.min(400, Math.floor(availableWidth)));

      container.innerHTML = "";
      try {
        window.google.accounts.id.renderButton(container, {
          type: "standard",
          theme: "outline",
          size: "large",
          text: mode === "signup" ? "signup_with" : "continue_with",
          shape: "rectangular",
          logo_alignment: "left",
          width: buttonWidth,
        });
      } catch (err) {
        console.error("Failed to render Google button", err);
      }
    };

    renderButton();

    let resizeTimer: ReturnType<typeof setTimeout>;
    const observer = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(renderButton, 100);
    });
    observer.observe(container);

    return () => {
      clearTimeout(resizeTimer);
      observer.disconnect();
    };
  }, [scriptLoaded, config?.clientId, mode]);

  // If Google auth is not configured or disabled by Makerman admin, hide completely
  if (!isConfigLoading && (!config?.enabled || !config?.clientId)) {
    return null;
  }

  const buttonLabel = mode === "signup" ? "Sign up with Google" : "Continue with Google";
  const isButtonDisabled = Boolean(disabled || isProcessing);

  return (
    <div className="w-full space-y-3">
      <div className="relative my-2">
        <div className="absolute inset-0 flex items-center">
          <span className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center text-[10px] font-medium uppercase tracking-wider">
          <span className="bg-background px-3 text-muted-foreground">or</span>
        </div>
      </div>

      <div className="relative w-full">
        {isConfigLoading ? (
          <Skeleton className="h-11 w-full rounded-sm border border-border/50" />
        ) : (
          <div
            className={cn(
              "group relative h-11 w-full rounded-sm focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring",
              isButtonDisabled && "pointer-events-none opacity-50",
            )}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none flex h-11 w-full items-center justify-center gap-3 rounded-sm border border-border bg-background px-4 text-xs font-semibold uppercase tracking-[0.14em] text-foreground transition-colors group-hover:border-foreground"
            >
              <GoogleLogoIcon />
              <span>{buttonLabel}</span>
            </div>

            <div className="absolute inset-0 z-10 overflow-hidden rounded-sm">
              <div
                ref={buttonContainerRef}
                className={cn(
                  "flex h-10 w-full origin-top scale-y-110 justify-center opacity-0 [&>div]:!max-w-full [&_iframe]:!max-w-full",
                  (!scriptLoaded || isButtonDisabled) && "pointer-events-none",
                )}
              />
            </div>
          </div>
        )}

        {isProcessing && (
          <div className="absolute inset-0 z-20 flex items-center justify-center gap-2 rounded-sm border border-border bg-background/90 text-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-foreground" />
            <span className="text-xs font-semibold uppercase tracking-[0.12em]">
              Authenticating...
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
