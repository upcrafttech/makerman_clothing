# Makerman Clothing - Checkout Payment Method Selection Plan

## Task Level: T2 (payment flow, storefront only, no backend change planned)
## Status: Draft (waiting for the decision in section 7)

## 1. Confirmed Understanding
- Problem: On checkout step 3 the customer can pick UPI / Credit-Debit Card / Net Banking, but "Pay Online via Razorpay" always opens the same Razorpay window, whatever was picked.
- User requirement: Either each option leads to its own matching payment view, or only one option is shown.
- In scope: `src/routes/checkout.tsx`, `src/lib/razorpay.ts`.
- Out of scope: Backend order and verify logic, other gateways, COD, admin panel.

## 2. Root Cause (CONFIRMED by reading the code)
| # | Finding | Location |
|---|---|---|
| F1 | `paymentMethod` state (`upi` / `card` / `netbanking`) is only used to highlight the tile and show a hint box. It is never passed to the payment call. | `checkout.tsx` L66, L906-922, L925-964 |
| F2 | The order payload has a fixed `paymentMethod: "ONLINE"`. | `checkout.tsx` L401 |
| F3 | `openRazorpayCheckout` is called with `key`, `amount`, `order_id`, `prefill`, `theme`, `handler`, `modal`. There is no `method` option and no `config.display` option, so Razorpay shows its default window with every method. | `checkout.tsx` L471-516, `razorpay.ts` L1-26 |
| F4 | `RazorpayOptions` has no `method` or `config` fields, so TypeScript would not allow passing them today. | `razorpay.ts` L1-26 |
| F5 | The "Card Payment Integration Ready" box has disabled card number / MM-YY / CVV inputs. They do nothing and look like a real form. Card details can only be entered inside Razorpay's window. | `checkout.tsx` L934-964 |
| F6 | The toast in your screenshot ("Payment pending - order not placed") is the normal close-window handler (`ondismiss`), not a separate bug. | `checkout.tsx` L509-515 |

Razorpay Standard Checkout is one hosted window. Razorpay does not give separate pages per method. What it can do (ASSUMPTION, verify in Razorpay docs before coding) is limit that window to one method with the `method` option, and open on a given method with `prefill.method`.

## 3. Assumptions & Constraints
| Item | Class | Detail |
|---|---|---|
| Restricting the window with `options.method = { upi: true, card: false, netbanking: false, ... }` works for this account | ASSUMPTION | Needs a test-mode check. A method not enabled on the merchant's Razorpay account would show an error or an empty window. |
| Razorpay hosted window cannot be replaced by our own card form | CONFIRMED (design) | A custom card form would put card data in our page (PCI scope). Not recommended. |
| Order is created on the server before payment, amount is server-side | CONFIRMED | Unchanged by this plan. |
| "Different page per option" means "a window that shows only the chosen method" | ASSUMPTION | If you mean three truly separate gateways or pages, that needs more integrations and is a different task. |

## 4. Pre-Mortem & Risks
- Weakest link: hiding methods through client-side `method` options is only a display setting. A user can still change it in the browser. It is not a security control, and it must not be used for pricing or fraud rules.
- Likely failure modes:
  1. A method is disabled on the Razorpay account, so the customer picks it and sees an empty or error window. Mitigation: test all 3 methods in test mode, and fall back to showing all methods if the restriction fails.
  2. `ondismiss` and retry still reuse the pending order (existing logic at L418-429). Method change between retries must not create a mismatch. Mitigation: the method is not part of `checkoutSignature`, and the Razorpay order is the same for any method, so this is safe. Test it.
  3. The stored order says `"ONLINE"` while the customer used UPI, so support cannot see the method. Mitigation: optional, see section 8 step 4.

## 5. Acceptance Criteria
| ID | Given / When / Then | Verified by | Result |
|---|---|---|---|
| AC-1 | Given UPI selected, when Pay is clicked, then the Razorpay window shows only UPI. | Manual, Razorpay test mode | Not run |
| AC-2 | Given Card selected, then the window shows only Card. | Manual | Not run |
| AC-3 | Given Net Banking selected, then the window shows only Net Banking. | Manual | Not run |
| AC-4 | Given a method chosen, the window is closed, and another method is chosen, when Pay is clicked again, then the new method is shown and the same pending order is reused (no duplicate order). | Manual + check network calls | Not run |
| AC-5 | The disabled fake card inputs are gone. | Visual | Not run |
| AC-6 | Button text matches the chosen method, for example "Pay via UPI - Rs 1,208". | Visual | Not run |
| AC-7 | COD-only mode (online payment disabled) is unchanged. | Manual | Not run |
| AC-8 | Payment success, verify and the confirmation screen behave as before. | Manual full order in test mode | Not run |
| AC-9 | `npx --no-install tsc --noEmit`, `npm run lint` and `npm test` pass. | Commands | Not run |

## 6. Non-Functional Requirements
- No extra network calls. No backend change. No new dependency.
- No card data touches our code or logs.

## 7. Options (decision needed)
| Option | What the customer gets | Effort | Risk | Decision |
|---|---|---|---|---|
| A | Keep 3 tiles. The chosen tile limits the Razorpay window to that method (UPI only, Card only or Net Banking only). Remove the fake card box. Button text follows the choice. | Small (2 files) | Method must be enabled on the Razorpay account. Still the same Razorpay window style, just showing one method. | Recommended if "different page" means a method-specific view |
| B | Show one option: "Pay Online - UPI, Cards, Net Banking" (no tiles). Razorpay window shows all methods and the customer chooses there. Remove fake card box and hint boxes. | Smallest | Lowest. Nothing depends on the account setup. | Recommended if you prefer the simplest, most robust checkout |
| C | Build our own UPI / card / net banking forms with Razorpay custom checkout. | Large | PCI scope, more code, more failure modes | Rejected |

Recommendation: A, because it keeps the choice you already show and makes it real. If testing shows any method is not enabled on the account, fall back to B. Evidence that would change my mind: an account method that is disabled, or you wanting the simplest possible checkout.

## 8. Design (Option A)
1. `src/lib/razorpay.ts`: add optional `method?: { upi?: boolean; card?: boolean; netbanking?: boolean; wallet?: boolean; emi?: boolean; paylater?: boolean }` and `prefill.method` to `RazorpayOptions`. No other change.
2. `src/routes/checkout.tsx`:
   - Add a small constant map (no magic strings), for example `PAYMENT_METHOD_OPTIONS`: `upi` -> `{ upi: true, card: false, netbanking: false, wallet: false, emi: false, paylater: false }`, and the same for `card` and `netbanking`.
   - In the `openRazorpayCheckout` call add `method: PAYMENT_METHOD_OPTIONS[paymentMethod]` and `prefill.method`.
   - Remove the disabled card input box (L934-964). Replace the UPI and card hint boxes with one short line per method, saying what the Razorpay window will show.
   - Change the button text and the banner text (L890, L980) to match the chosen method.
3. Keep `checkoutSignature` unchanged (method is not included), so retry with another method reuses the pending order.
4. Optional, needs your yes: send the chosen method with the order (for example `paymentMethod: "ONLINE_UPI"`). This needs a check of the backend enum or validation first, so it is not part of the default plan.

For Option B: remove the 3 tiles and the hint boxes, keep a single info row and the button "Pay Online - Rs X". Keep `paymentMethod` state only if still used, otherwise delete it.

## 9. Affected Code
| # | File | Change |
|---|---|---|
| 1 | `makerman_clothing/src/lib/razorpay.ts` | Modified: new optional fields in `RazorpayOptions` |
| 2 | `makerman_clothing/src/routes/checkout.tsx` | Modified: pass method, remove fake card box, button and banner text |
| 3 | `makerman_clothing/src/lib/razorpay.test.ts` (new, optional) | Test that options are passed through to the Razorpay constructor |
| 4 | `makerman_clothing/src/routes/checkout.tsx` text in footer / FAQ (`footer.tsx` L151, `content.ts` L533) | No change needed, they only describe accepted methods |

## 10. Regression Matrix
| Changed item | Dependent | Failure | Risk | Check |
|---|---|---|---|---|
| `RazorpayOptions` | Only `checkout.tsx` uses it | Type error | Low | `tsc` |
| Method restriction | Razorpay window | Method not enabled on account, empty window | Medium | AC-1..3 in test mode |
| Retry flow | `pendingOnlineOrderRef`, `abandonOrderPayment` | Duplicate order | Medium | AC-4 |
| COD-only mode | Payment config hook | None expected | Low | AC-7 |

## 11. Rollout & Rollback
- Storefront-only deploy, no backend ordering needed.
- Rollback: revert the two files. No data change.
- Test in Razorpay test mode first, with all three methods, before using live keys.

## 12. Implementation Checklist
- [ ] Decision: Option A or B (and optional step 8.4)
- [ ] Check Razorpay docs for exact `method` and `prefill.method` option names
- [ ] Baseline: `npx --no-install tsc --noEmit`, `npm run lint`, `npm test` in `makerman_clothing`
- [ ] Update `razorpay.ts` and `checkout.tsx`
- [ ] Unit test for option pass-through
- [ ] Manual test of AC-1 to AC-8 in Razorpay test mode
- [ ] Definition of Done report

## 13. Not Verified Yet
Nothing in this plan has been run. The Razorpay option names and behavior are from general knowledge and have not been checked against current Razorpay documentation or this merchant account. The `task-brief`, `contract-lens` and `verify-lens` servers were not connected, so only manual code reading was used. The backend payment controller was not read.
