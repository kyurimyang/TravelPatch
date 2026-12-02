// Switches for finished features that are deliberately not shown yet.

/** The way between two places ("대중교통 약 20분") on the patch cards.
 *  ON (2026-12-02). Each chip says where its minutes come from: Google's real time when the
 *  server has the Routes API on (ROUTES_TRAVEL_ENABLED=1 + GOOGLE_ROUTES_API_KEY, and a billing
 *  account on the Google project), otherwise our distance estimate, shown with "· 추정"
 *  (components/LegChip). A guess is never shown as the time it takes. */
export const SHOW_LEG_CHIPS = true
