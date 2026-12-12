# DuQana first impression

DuQana introduces itself as a shop and business companion: sales, payments,
stock, customer debts, expenses, reporting and staff access. The first screen
states that purpose before asking anyone to register. Three manually selected
panels explain sales, stock and the daily business summary. Sample cards are
labelled; there is no automatic carousel or mandatory timed preview.

People can sign in, set up their shop, or try the existing local demo. The demo
explains its three steps and labels its simulated payments. It never collects
money. Preferences lead to an immediate, scrollable summary; no fake progress
bar claims to enable payment credentials, staff access, or alerts.

## Brand assets

The original launcher artwork is in assets/images/icon.png. The Play listing icon and feature graphic are in assets/brand. Live wordmarks use Comfortaa Bold under the license in assets/fonts/Comfortaa-OFL.txt. Run node scripts/generate-brand-assets.cjs to regenerate derived images.

The launch waits for the existing bounded session validation and persisted
onboarding state. It adds no decorative delay. Font loading errors fall back
instead of leaving the native splash visible indefinitely.

## Release checks

Build a new Android and iOS binary: launcher and native splash configuration
cannot be delivered by an OTA JavaScript update alone. Check the actual release
build (Expo Go does not accurately represent native splash rendering).

Check fresh install, returning signed-out user, owner/staff sessions, offline
launch and rejected sessions. Check round/squircle/themed Android launchers,
iOS home screen, browser favicon, small phones, tablets, enlarged text and
Reduce Motion. In the intro check each panel, pagination, setup, demo and sign-in.
Complete the demo through receipt, then follow personalization, review and
shop setup. The demo makes no network payment call.
