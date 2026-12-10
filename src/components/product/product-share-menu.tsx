import { Facebook, Link2, MessageCircle, Share2, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatINR } from "@/lib/format";
import { cn } from "@/lib/utils";

/** How the share trigger is drawn: a round icon over the product photo, or a labelled button. */
type ProductShareMenuAppearance = "overlay-icon" | "labeled";

interface ProductShareMenuProps {
  productName: string;
  productPrice: number;
  /** Absolute public URL of the product page; link-preview crawlers read this page's tags. */
  shareUrl: string;
  appearance: ProductShareMenuAppearance;
}

/**
 * Share menu for a product page: WhatsApp, Facebook, copy link and (where the browser supports it)
 * the device's own share sheet. The shared link shows the product photo, name and price in a chat.
 * Clicks and key presses are stopped here so the menu can sit inside the clickable photo area
 * without opening the full-screen viewer (React events also bubble out of the menu's portal).
 * Side effects: writes to the clipboard, opens the share sheet or a new tab, shows toasts.
 */
export function ProductShareMenu({
  productName,
  productPrice,
  shareUrl,
  appearance,
}: ProductShareMenuProps) {
  const [canUseDeviceShareSheet, setCanUseDeviceShareSheet] = useState(false);

  // Checked after mount so the server-rendered and first client render match.
  useEffect(() => {
    setCanUseDeviceShareSheet(typeof navigator.share === "function");
  }, []);

  const shareMessage = `${productName} — ${formatINR(productPrice)}`;
  const whatsAppHref = `https://wa.me/?text=${encodeURIComponent(`${shareMessage}\n${shareUrl}`)}`;
  const facebookHref = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;

  /** Copies the product link to the clipboard and tells the visitor whether it worked. */
  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success("Link copied to clipboard");
    } catch {
      toast.error("Could not copy the link. Please copy it from the address bar.");
    }
  };

  /** Opens the device share sheet; a cancelled share is not an error. */
  const handleDeviceShare = async () => {
    try {
      await navigator.share({ title: productName, text: shareMessage, url: shareUrl });
    } catch {
      /* the visitor closed the share sheet */
    }
  };

  return (
    <span
      className="inline-flex"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {appearance === "overlay-icon" ? (
            <button
              type="button"
              aria-label="Share this product"
              className="grid h-10 w-10 place-items-center bg-background/85 backdrop-blur-xs text-foreground/80 hover:text-foreground rounded-full transition-colors shadow-xs cursor-pointer"
            >
              <Share2 className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              aria-label="Share this product"
              className={cn(
                "inline-flex items-center gap-2 h-9 px-4 border border-border rounded-full bg-surface",
                "text-[0.6875rem] font-semibold uppercase tracking-wider text-foreground",
                "transition-colors hover:bg-secondary cursor-pointer",
              )}
            >
              <Share2 className="h-3.5 w-3.5" />
              Share
            </button>
          )}
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuItem asChild>
            <a href={whatsAppHref} target="_blank" rel="noopener noreferrer">
              <MessageCircle className="h-4 w-4 text-emerald-600" />
              WhatsApp
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href={facebookHref} target="_blank" rel="noopener noreferrer">
              <Facebook className="h-4 w-4 text-blue-600" />
              Facebook
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleCopyLink}>
            <Link2 className="h-4 w-4" />
            Copy link
          </DropdownMenuItem>
          {canUseDeviceShareSheet && (
            <DropdownMenuItem onSelect={handleDeviceShare}>
              <Smartphone className="h-4 w-4" />
              More options…
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}
